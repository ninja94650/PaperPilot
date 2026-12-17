import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { extractPagesFromPdf, mergePdfs, parsePageRange, splitPdfIntoPages } from '../src/utils/pdfOperations.ts';

async function fixture(name, pageCount) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let index = 0; index < pageCount; index += 1) {
    const page = pdf.addPage([300, 400]);
    page.drawText(`${name} page ${index + 1}`, { x: 24, y: 350, size: 14, font });
  }
  return new File([await pdf.save()], name, { type: 'application/pdf' });
}

async function countPages(bytes) {
  const pdf = await PDFDocument.load(bytes);
  return pdf.getPageCount();
}

test('merges multiple source PDFs and retains every page', async () => {
  const first = await fixture('first.pdf', 2);
  const second = await fixture('second.pdf', 3);
  const result = await mergePdfs([first, second]);
  assert.equal(result.pageCount, 5);
  assert.equal(await countPages(result.bytes), 5);
  assert.equal(result.filename, 'paperpilot-merged.pdf');
});

test('prepares a one-file merged preview without requiring a second PDF', async () => {
  const source = await fixture('single-source.pdf', 2);
  const result = await mergePdfs([source]);
  assert.equal(result.pageCount, 2);
  assert.equal(await countPages(result.bytes), 2);
  assert.equal(result.filename, 'paperpilot-merged.pdf');
});

test('split creates one source-preserving PDF for every page', async () => {
  const source = await fixture('split-me.pdf', 3);
  const results = await splitPdfIntoPages(source);
  assert.equal(results.length, 3);
  for (const [index, result] of results.entries()) {
    assert.equal(result.pageCount, 1);
    assert.equal(await countPages(result.bytes), 1);
    assert.match(result.filename, new RegExp(`page-${index + 1}\\.pdf$`));
  }
});

test('extract selects requested pages and keeps their order', async () => {
  const source = await fixture('extract-me.pdf', 4);
  const result = await extractPagesFromPdf(source, '2, 4');
  assert.equal(result.pageCount, 2);
  assert.equal(await countPages(result.bytes), 2);
});

test('page range parser validates and de-duplicates ranges', () => {
  assert.deepEqual(parsePageRange('1, 3-4, 3', 5), [0, 2, 3]);
  assert.throws(() => parsePageRange('0, 2', 5), /between 1 and 5/);
  assert.throws(() => parsePageRange('2-x', 5), /Invalid page range/);
});

test('split rejects a one-page PDF rather than producing a misleading result', async () => {
  const source = await fixture('single.pdf', 1);
  await assert.rejects(splitPdfIntoPages(source), /only one page/);
});
