const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_XML_BYTES = 20 * 1024 * 1024;

function read16(view: DataView, offset: number): number { return view.getUint16(offset, true); }
function read32(view: DataView, offset: number): number { return view.getUint32(offset, true); }

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot decompress DOCX files. Try a recent version of Chrome, Edge, or Firefox.');
  }
  try {
    const copy = data.slice();
    const stream = new Blob([copy.buffer as ArrayBuffer]).stream().pipeThrough(new DecompressionStream('deflate-raw' as CompressionFormat));
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_XML_BYTES) {
        await reader.cancel();
        throw new Error('The expanded DOCX document body is too large.');
      }
      chunks.push(value);
    }
    const result = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
    return result;
  } catch (error) {
    if (error instanceof Error && error.message.includes('expanded DOCX')) throw error;
    throw new Error('The DOCX compression format is not supported by this browser.');
  }
}

async function readDocumentXml(file: File): Promise<string> {
  if (file.size > MAX_FILE_BYTES) throw new Error('DOCX files must be 25 MB or smaller.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minEocd = Math.max(0, bytes.length - 22 - 0xffff);
  let eocd = -1;
  for (let offset = bytes.length - 22; offset >= minEocd; offset -= 1) {
    if (read32(view, offset) === 0x06054b50 && offset + 22 + read16(view, offset + 20) === bytes.length) { eocd = offset; break; }
  }
  if (eocd < 0) throw new Error('This file is not a valid DOCX/ZIP package.');
  if (read16(view, eocd + 4) !== 0 || read16(view, eocd + 6) !== 0 || read16(view, eocd + 8) !== read16(view, eocd + 10)) throw new Error('Multi-disk DOCX packages are not supported.');
  const entryCount = read16(view, eocd + 10);
  const centralOffset = read32(view, eocd + 16);
  if (entryCount > 4096 || centralOffset >= bytes.length) throw new Error('The DOCX package directory is invalid.');
  let cursor = centralOffset;
  let localOffset = -1, compressedSize = 0, expandedSize = 0, method = -1;
  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > bytes.length || read32(view, cursor) !== 0x02014b50) throw new Error('The DOCX package directory is corrupted.');
    const nameLength = read16(view, cursor + 28);
    const extraLength = read16(view, cursor + 30);
    const commentLength = read16(view, cursor + 32);
    const end = cursor + 46 + nameLength + extraLength + commentLength;
    if (end > bytes.length) throw new Error('The DOCX package directory is truncated.');
    const name = new TextDecoder().decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    if (name === 'word/document.xml') {
      method = read16(view, cursor + 10);
      compressedSize = read32(view, cursor + 20);
      expandedSize = read32(view, cursor + 24);
      localOffset = read32(view, cursor + 42);
      break;
    }
    cursor = end;
  }
  if (localOffset < 0) throw new Error('No Word document body was found in this file.');
  if (expandedSize > MAX_XML_BYTES || compressedSize > MAX_FILE_BYTES || localOffset + 30 > bytes.length) {
    throw new Error('The DOCX document body exceeds the safe import limits.');
  }
  if (read32(view, localOffset) !== 0x04034b50) throw new Error('The DOCX document entry is corrupted.');
  const nameLength = read16(view, localOffset + 26);
  const extraLength = read16(view, localOffset + 28);
  const dataOffset = localOffset + 30 + nameLength + extraLength;
  if (dataOffset + compressedSize > bytes.length) throw new Error('The DOCX document body is truncated.');
  const compressed = bytes.subarray(dataOffset, dataOffset + compressedSize);
  let xmlBytes: Uint8Array;
  if (method === 0) xmlBytes = compressed.slice();
  else if (method === 8) xmlBytes = await inflateRaw(compressed);
  else throw new Error('This DOCX uses an unsupported ZIP compression method.');
  if (xmlBytes.byteLength > MAX_XML_BYTES) throw new Error('The expanded DOCX document body is too large.');
  if (xmlBytes.byteLength !== expandedSize) throw new Error('The DOCX document body failed its size integrity check.');
  return new TextDecoder('utf-8', { fatal: true }).decode(xmlBytes);
}

function textFromParagraph(paragraph: Element): string {
  const parts: string[] = [];
  const collectRunText = (node: Node, output: string[]): void => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as Element;
    if (element.namespaceURI !== WORD_NS) return;
    if (element.localName === 't') output.push(element.textContent ?? '');
    else if (element.localName === 'tab') output.push('\\t');
    else if (element.localName === 'br' || element.localName === 'cr') output.push('\\n');
    else if (element.localName !== 'rPr') {
      for (const child of Array.from(element.childNodes)) collectRunText(child, output);
    }
  };
  const visit = (node: Node): void => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as Element;
    if (element.namespaceURI !== WORD_NS || element.localName === 'pPr') return;
    if (element.localName === 'r') {
      const text: string[] = [];
      collectRunText(element, text);
      const value = text.join('');
      const properties = element.getElementsByTagNameNS(WORD_NS, 'rPr')[0];
      const bold = Boolean(properties?.getElementsByTagNameNS(WORD_NS, 'b').length)
        && properties.getElementsByTagNameNS(WORD_NS, 'b')[0].getAttributeNS(WORD_NS, 'val') !== '0';
      const italic = Boolean(properties?.getElementsByTagNameNS(WORD_NS, 'i').length)
        && properties.getElementsByTagNameNS(WORD_NS, 'i')[0].getAttributeNS(WORD_NS, 'val') !== '0';
      parts.push(bold ? '**' + value + '**' : italic ? '*' + value + '*' : value);
      return;
    }
    for (const child of Array.from(element.childNodes)) visit(child);
  };
  for (const child of Array.from(paragraph.childNodes)) visit(child);
  return parts.join('').replace(/\\u00a0/g, ' ');
}

export interface ImportedWordDraft { title: string; body: string; }

export async function importDocxAsText(file: File): Promise<ImportedWordDraft> {
  if (!/\.docx$/i.test(file.name)) throw new Error('Choose a .docx Word document.');
  const xml = await readDocumentXml(file);
  const parsed = new DOMParser().parseFromString(xml, 'application/xml');
  if (parsed.querySelector('parsererror')) throw new Error('The DOCX document XML could not be read.');
  const body = parsed.getElementsByTagNameNS(WORD_NS, 'body')[0];
  if (!body) throw new Error('The DOCX document has no readable body.');
  const paragraphs = Array.from(body.getElementsByTagNameNS(WORD_NS, 'p'));
  const lines = paragraphs.map((paragraph) => {
    const text = textFromParagraph(paragraph);
    const style = paragraph.getElementsByTagNameNS(WORD_NS, 'pStyle')[0]?.getAttributeNS(WORD_NS, 'val') ?? '';
    if (/^Heading1$/i.test(style)) return '# ' + text;
    if (/^Heading2$/i.test(style)) return '## ' + text;
    if (/^Heading3$/i.test(style)) return '### ' + text;
    return text;
  });
  const titleIndex = paragraphs.findIndex((paragraph) => {
    const style = paragraph.getElementsByTagNameNS(WORD_NS, 'pStyle')[0]?.getAttributeNS(WORD_NS, 'val') ?? '';
    return /^Title$/i.test(style);
  });
  const title = titleIndex >= 0 ? textFromParagraph(paragraphs[titleIndex]).trim() : file.name.replace(/\.docx$/i, '');
  if (titleIndex >= 0) lines.splice(titleIndex, 1);
  const content = lines.join('\n').trim();
  if (!content) throw new Error('No editable text was found in this DOCX.');
  return { title: title || 'Imported document', body: content };
}
