import { readOfficeZipText } from './officeZipReader';

const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

function textFromParagraph(paragraph: Element): string {
  const parts: string[] = [];
  const collectRunText = (node: Node, output: string[]): void => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as Element;
    if (element.namespaceURI !== WORD_NS) return;
    if (element.localName === 't') output.push(element.textContent ?? '');
    else if (element.localName === 'tab') output.push('\t');
    else if (element.localName === 'br' || element.localName === 'cr') output.push('\n');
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
      parts.push(bold && italic ? '**_' + value + '_**' : bold ? '**' + value + '**' : italic ? '*' + value + '*' : value);
      return;
    }
    for (const child of Array.from(element.childNodes)) visit(child);
  };
  for (const child of Array.from(paragraph.childNodes)) visit(child);
  return parts.join('').replace(/\u00a0/g, ' ');
}

export interface ImportedWordDraft { title: string; body: string; }

export async function importDocxAsText(file: File): Promise<ImportedWordDraft> {
  if (!/\.docx$/i.test(file.name)) throw new Error('Choose a .docx Word document.');
  const xml = await readOfficeZipText(file, 'word/document.xml');
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('The DOCX document contains unsupported document declarations.');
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
