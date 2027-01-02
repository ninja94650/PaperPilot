import test from 'node:test';
import assert from 'node:assert/strict';
import { readOfficeZipText } from '../src/utils/officeZipReader.ts';

const encoder = new TextEncoder();

function makeStoredZip(path, value) {
  const name = encoder.encode(path);
  const content = encoder.encode(value);
  const crc = crc32(content);
  const local = new Uint8Array(30 + name.length + content.length);
  const localView = new DataView(local.buffer);
  localView.setUint32(0, 0x04034b50, true);
  localView.setUint16(4, 20, true);
  localView.setUint16(8, 0, true);
  localView.setUint32(14, crc, true);
  localView.setUint32(18, content.length, true);
  localView.setUint32(22, content.length, true);
  localView.setUint16(26, name.length, true);
  local.set(name, 30);
  local.set(content, 30 + name.length);

  const centralOffset = local.length;
  const central = new Uint8Array(46 + name.length);
  const centralView = new DataView(central.buffer);
  centralView.setUint32(0, 0x02014b50, true);
  centralView.setUint16(4, 20, true);
  centralView.setUint16(6, 20, true);
  centralView.setUint16(10, 0, true);
  centralView.setUint32(16, crc, true);
  centralView.setUint32(20, content.length, true);
  centralView.setUint32(24, content.length, true);
  centralView.setUint16(28, name.length, true);
  centralView.setUint32(42, 0, true);
  central.set(name, 46);

  const eocd = new Uint8Array(22);
  const endView = new DataView(eocd.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, 1, true);
  endView.setUint16(10, 1, true);
  endView.setUint32(12, central.length, true);
  endView.setUint32(16, centralOffset, true);

  const bytes = new Uint8Array(local.length + central.length + eocd.length);
  bytes.set(local, 0);
  bytes.set(central, local.length);
  bytes.set(eocd, local.length + central.length);
  return { bytes, centralOffset };
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function asFile(bytes, name = 'fixture.docx') {
  return new File([bytes], name);
}

test('reads a valid stored Office XML part', async () => {
  const { bytes } = makeStoredZip('word/document.xml', '<w:document/>');
  assert.equal(await readOfficeZipText(asFile(bytes), 'word/document.xml'), '<w:document/>');
});

test('rejects a missing package part', async () => {
  const { bytes } = makeStoredZip('word/other.xml', '<w:document/>');
  await assert.rejects(readOfficeZipText(asFile(bytes), 'word/document.xml'), /missing required content/);
});

test('rejects encrypted package entries', async () => {
  const { bytes, centralOffset } = makeStoredZip('word/document.xml', '<w:document/>');
  new DataView(bytes.buffer).setUint16(centralOffset + 8, 1, true);
  await assert.rejects(readOfficeZipText(asFile(bytes), 'word/document.xml'), /Encrypted Office packages/);
});

test('rejects content that fails CRC integrity', async () => {
  const { bytes, centralOffset } = makeStoredZip('word/document.xml', '<w:document/>');
  new DataView(bytes.buffer).setUint32(centralOffset + 16, 0, true);
  await assert.rejects(readOfficeZipText(asFile(bytes), 'word/document.xml'), /CRC integrity check/);
});

test('rejects mismatched local and central entry names', async () => {
  const { bytes, centralOffset } = makeStoredZip('word/document.xml', '<w:document/>');
  bytes[30] = 'x'.charCodeAt(0);
  await assert.rejects(readOfficeZipText(asFile(bytes), 'word/document.xml'), /truncated or mismatched/);
});

test('rejects archives above the configured size limit before reading bytes', async () => {
  const oversized = {
    name: 'large.docx',
    size: 25 * 1024 * 1024 + 1,
    arrayBuffer: async () => { throw new Error('Should not read an oversized file'); },
  };
  await assert.rejects(readOfficeZipText(oversized, 'word/document.xml'), /25 MB or smaller/);
});
