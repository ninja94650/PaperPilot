const MAX_ARCHIVE_BYTES = 25 * 1024 * 1024;
const MAX_ENTRY_BYTES = 20 * 1024 * 1024;
const MAX_ENTRIES = 4096;

function read16(view: DataView, offset: number): number { return view.getUint16(offset, true); }
function read32(view: DataView, offset: number): number { return view.getUint32(offset, true); }

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function inflateRaw(data: Uint8Array, limit: number, label: string): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot decompress this Office file. Try a recent version of Chrome, Edge, or Firefox.');
  }
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const stream = new Blob([data.slice().buffer as ArrayBuffer]).stream().pipeThrough(new DecompressionStream('deflate-raw' as CompressionFormat));
    reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw new Error('The expanded ' + label + ' exceeds the safe import limit.');
      }
      chunks.push(value);
    }
    const result = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
    return result;
  } catch (error) {
    if (error instanceof Error && error.message.includes('safe import limit')) throw error;
    throw new Error('This Office file uses a compression format that this browser cannot read.');
  } finally {
    reader?.releaseLock();
  }
}

/** Reads one named ZIP package part with bounded decompression, CRC and directory validation. */
export async function readOfficeZipText(file: File, targetPath: string): Promise<string> {
  if (file.size > MAX_ARCHIVE_BYTES) throw new Error('Office files must be 25 MB or smaller.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minEocd = Math.max(0, bytes.length - 22 - 0xffff);
  let eocd = -1;
  for (let offset = bytes.length - 22; offset >= minEocd; offset -= 1) {
    if (read32(view, offset) === 0x06054b50 && offset + 22 + read16(view, offset + 20) === bytes.length) { eocd = offset; break; }
  }
  if (eocd < 0) throw new Error('This file is not a valid Office ZIP package.');
  if (read16(view, eocd + 4) !== 0 || read16(view, eocd + 6) !== 0 || read16(view, eocd + 8) !== read16(view, eocd + 10)) throw new Error('Multi-disk Office packages are not supported.');
  const entryCount = read16(view, eocd + 10);
  const centralSize = read32(view, eocd + 12);
  const centralOffset = read32(view, eocd + 16);
  const centralEnd = centralOffset + centralSize;
  if (entryCount > MAX_ENTRIES || centralEnd > eocd || centralEnd < centralOffset || centralOffset > bytes.length) throw new Error('The Office package directory is invalid.');
  let cursor = centralOffset;
  let entry: { method: number; flags: number; crc: number; compressedSize: number; expandedSize: number; localOffset: number } | undefined;
  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > centralEnd || read32(view, cursor) !== 0x02014b50) throw new Error('The Office package directory is corrupted.');
    const flags = read16(view, cursor + 8);
    const method = read16(view, cursor + 10);
    const nameLength = read16(view, cursor + 28), extraLength = read16(view, cursor + 30), commentLength = read16(view, cursor + 32);
    const end = cursor + 46 + nameLength + extraLength + commentLength;
    if (end > centralEnd) throw new Error('The Office package directory is truncated.');
    const name = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    if (name === targetPath) {
      entry = { method, flags, crc: read32(view, cursor + 16), compressedSize: read32(view, cursor + 20), expandedSize: read32(view, cursor + 24), localOffset: read32(view, cursor + 42) };
    }
    cursor = end;
  }
  if (cursor !== centralEnd) throw new Error('The Office package directory has an invalid size.');
  if (!entry) throw new Error('The Office package is missing required content: ' + targetPath);
  if (entry.flags & 0x0001) throw new Error('Encrypted Office packages are not supported.');
  if (entry.method !== 0 && entry.method !== 8) throw new Error('This Office package uses an unsupported ZIP compression method.');
  if (entry.expandedSize > MAX_ENTRY_BYTES || entry.compressedSize > MAX_ARCHIVE_BYTES || entry.localOffset + 30 > centralOffset) throw new Error('The Office package part exceeds safe import limits.');
  const local = entry.localOffset;
  if (read32(view, local) !== 0x04034b50) throw new Error('The Office package entry is corrupted.');
  if (read16(view, local + 6) & 0x0001 || read16(view, local + 8) !== entry.method) throw new Error('The Office package local header is inconsistent.');
  const localNameLength = read16(view, local + 26), localExtraLength = read16(view, local + 28);
  const dataOffset = local + 30 + localNameLength + localExtraLength;
  const localName = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(local + 30, local + 30 + localNameLength));
  if (localName !== targetPath || dataOffset + entry.compressedSize > centralOffset) throw new Error('The Office package entry is truncated or mismatched.');
  const compressed = bytes.subarray(dataOffset, dataOffset + entry.compressedSize);
  const content = entry.method === 0 ? compressed.slice() : await inflateRaw(compressed, MAX_ENTRY_BYTES, 'Office package part');
  if (content.byteLength !== entry.expandedSize) throw new Error('The Office package part failed its size integrity check.');
  if (crc32(content) !== entry.crc) throw new Error('The Office package part failed its CRC integrity check.');
  return new TextDecoder('utf-8', { fatal: true }).decode(content);
}
