import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { extractPagesFromPdf, mergePdfs, parsePageRange, resolveSourcePageOrder, splitPdfIntoPages, validatePageOrder, reorderPagesInPdf, rotatePagesInPdf, deletePagesFromPdf } from '../src/utils/pdfOperations.ts';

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

test('merge rejects mixed selections containing a non-PDF instead of silently skipping it', async () => {
  const source = await fixture('valid.pdf', 1);
  const invalid = new File(['not a PDF'], 'notes.txt', { type: 'text/plain' });
  await assert.rejects(mergePdfs([source, invalid]), /notes\.txt.*not a PDF/);
  await assert.rejects(mergePdfs([new File(['not a PDF'], 'renamed.pdf', { type: 'text/plain' })]), /renamed\.pdf.*not a PDF/);
  await assert.rejects(mergePdfs([new File(['not a PDF'], 'notes.txt', { type: 'application/pdf' })]), /notes\.txt.*not a PDF/);
  await assert.rejects(mergePdfs([]), /Select at least one PDF/);
});

test('split creates one source-preserving PDF for every page', async () => {
  const source = await fixture('split-me.pdf', 3);
  const results = await splitPdfIntoPages(source);
  assert.equal(results.length, 3);
  for (const [index, result] of results.entries()) {
    assert.equal(result.pageCount, 1);
    assert.equal(await countPages(result.bytes), 1);
    assert.equal(result.filename.endsWith(`page-${index + 1}-source-${index + 1}.pdf`), true);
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

test('resolves the current reordered preview to its original source page indexes', () => {
  assert.deepEqual(resolveSourcePageOrder(['upload-123-3', 'upload-123-1', 'upload-123-2'], 3), [2, 0, 1]);
  assert.throws(() => resolveSourcePageOrder(['upload-123-1', 'upload-123-1', 'upload-123-3'], 3), /inserted, duplicated, or unmapped/);
  assert.throws(() => resolveSourcePageOrder(['upload-123-1'], 3), /no longer matches/);
});

test('extract follows the selected page after the preview has been reordered', async () => {
  const sourcePdf = await PDFDocument.create();
  sourcePdf.addPage([300, 400]);
  sourcePdf.addPage([320, 420]);
  sourcePdf.addPage([340, 440]);
  const source = new File([await sourcePdf.save()], 'extract-reordered.pdf', { type: 'application/pdf' });
  const sourceOrder = resolveSourcePageOrder(['upload-77-3', 'upload-77-1', 'upload-77-2'], 3);
  const selectedSourceIndex = sourceOrder[0];
  const result = await extractPagesFromPdf(source, String(selectedSourceIndex + 1));
  const extracted = await PDFDocument.load(result.bytes);
  assert.equal(extracted.getPageCount(), 1);
  assert.deepEqual(extracted.getPage(0).getSize(), { width: 340, height: 440 });
});

test('split accepts a validated page order for page reallocation', async () => {
  const sourcePdf = await PDFDocument.create();
  sourcePdf.addPage([300, 400]);
  sourcePdf.addPage([320, 420]);
  sourcePdf.addPage([340, 440]);
  const source = new File([await sourcePdf.save()], 'ordered.pdf', { type: 'application/pdf' });
  const results = await splitPdfIntoPages(source, [2, 0, 1]);
  assert.deepEqual(results.map((result) => result.filename.match(/source-(\d+)\.pdf$/)?.[1]), ['3', '1', '2']);
  const dimensions = [];
  for (const result of results) {
    const output = await PDFDocument.load(result.bytes);
    dimensions.push(output.getPage(0).getSize());
  }
  assert.deepEqual(dimensions.map((size) => size.width), [340, 300, 320]);
  await assert.rejects(splitPdfIntoPages(source, [0, 0, 2]), /every source page exactly once/);
});

test('page order validation rejects duplicate, missing and out-of-range indexes', () => {
  assert.deepEqual(validatePageOrder([2, 0, 1], 3), [2, 0, 1]);
  assert.throws(() => validatePageOrder([0, 0, 2], 3), /every source page exactly once/);
  assert.throws(() => validatePageOrder([0, 1], 3), /every source page exactly once/);
  assert.throws(() => validatePageOrder([0, 1, 3], 3), /every source page exactly once/);
});

test('reorder operation preserves requested source-page dimensions', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([300, 400]); doc.addPage([320, 420]); doc.addPage([340, 440]);
  const file = new File([await doc.save()], 'reorder.pdf', { type: 'application/pdf' });
  const result = await reorderPagesInPdf(file, [2, 0, 1]);
  const reordered = await PDFDocument.load(result.bytes);
  assert.deepEqual(reordered.getPages().map((page) => page.getSize().width), [340, 300, 320]);
  await assert.rejects(reorderPagesInPdf(file, [0, 0, 2]), /every source page exactly once/);
});

test('rotation and deletion reject invalid page indexes instead of silently ignoring them', async () => {
  const file = await fixture('validate-indexes.pdf', 3);
  await assert.rejects(rotatePagesInPdf(file, [3]), /invalid source page index/);
  await assert.rejects(deletePagesFromPdf(file, [-1]), /invalid source page index/);
  const rotated = await rotatePagesInPdf(file, [1], 90);
  const rotatedPdf = await PDFDocument.load(rotated.bytes);
  assert.equal(rotatedPdf.getPage(1).getRotation().angle, 90);
  const deleted = await deletePagesFromPdf(file, [1]);
  const deletedPdf = await PDFDocument.load(deleted.bytes);
  assert.equal(deletedPdf.getPageCount(), 2);
});

test('deletion cannot remove every page and rotation accepts only right-angle increments', async () => {
  const file = await fixture('retain-page.pdf', 2);
  await assert.rejects(deletePagesFromPdf(file, [0, 1]), /retain at least one page/);
  await assert.rejects(rotatePagesInPdf(file, [0], 45), /multiple of 90 degrees/);
  const negativeRotation = await rotatePagesInPdf(file, [0], -450);
  const negativeRotationPdf = await PDFDocument.load(negativeRotation.bytes);
  assert.equal(negativeRotationPdf.getPage(0).getRotation().angle, 270);
  const mergedNegativeRotation = await mergePdfs([{ file, rotation: -450 }]);
  const mergedNegativeRotationPdf = await PDFDocument.load(mergedNegativeRotation.bytes);
  assert.equal(mergedNegativeRotationPdf.getPage(0).getRotation().angle, 270);
  const result = await deletePagesFromPdf(file, [0]);
  const output = await PDFDocument.load(result.bytes);
  assert.equal(output.getPageCount(), 1);
});
