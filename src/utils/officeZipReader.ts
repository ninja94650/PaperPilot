const MAX_ARCHIVE_BYTES = 25 * 1024 * 1024;
const MAX_ENTRY_BYTES = 20 * 1024 * 1024;
const MAX_ENTRIES = 4096;

function read16(view: DataView, offset: number): number { return view.getUint16(offset, true); }
function read32(view: DataView, offset: number): number { return view.getUint32(offset, true); }

async function inflateRaw(data: Uint8Array, limit: number, label: string): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot decompress this Office file. Try a recent version of Chrome, Edge, or Firefox.');
  }
  try {
    const stream = new Blob([data.slice().buffer as ArrayBuffer]).stream().pipeThrough(new DecompressionStream('deflate-raw' as CompressionFormat));
    const reader = stream.getReader();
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
  }
}

/** Reads one named ZIP package part with bounded decompression and directory validation. */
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
  if (entryCount > MAX_ENTRIES || centralOffset + centralSize > eocd) throw new Error('The Office package directory is invalid.');
  let cursor = centralOffset;
  let entry: { method: number; compressedSize: number; expandedSize: number; localOffset: number } | undefined;
  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > centralOffset + centralSize || read32(view, cursor) !== 0x02014b50) throw new Error('The Office package directory is corrupted.');
    const nameLength = read16(view, cursor + 28), extraLength = read16(view, cursor + 30), commentLength = read16(view, cursor + 32);
    const end = cursor + 46 + nameLength + extraLength + commentLength;
    if (end > centralOffset + centralSize) throw new Error('The Office package directory is truncated.');
    const name = new TextDecoder().decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    if (name === targetPath) {
      entry = { method: read16(view, cursor + 10), compressedSize: read32(view, cursor + 20), expandedSize: read32(view, cursor + 24), localOffset: read32(view, cursor + 42) };
      break;
    }
    cursor = end;
  }
  if (!entry) throw new Error('The presentation is missing required package content: ' + targetPath);
  if (entry.expandedSize > MAX_ENTRY_BYTES || entry.compressedSize > MAX_ARCHIVE_BYTES || entry.localOffset + 30 > bytes.length) throw new Error('The Office package part exceeds safe import limits.');
  const local = entry.localOffset;
  if (read32(view, local) !== 0x04034b50) throw new Error('The Office package entry is corrupted.');
  const dataOffset = local + 30 + read16(view, local + 26) + read16(view, local + 28);
  if (dataOffset + entry.compressedSize > bytes.length) throw new Error('The Office package entry is truncated.');
  const compressed = bytes.subarray(dataOffset, dataOffset + entry.compressedSize);
  let content: Uint8Array;
  if (entry.method === 0) content = compressed.slice();
  else if (entry.method === 8) content = await inflateRaw(compressed, MAX_ENTRY_BYTES, 'Office package part');
  else throw new Error('This Office package uses an unsupported ZIP compression method.');
  if (content.byteLength !== entry.expandedSize) throw new Error('The Office package part failed its size integrity check.');
  return new TextDecoder('utf-8', { fatal: true }).decode(content);
}
