import { expect, test, type Page } from '@playwright/test';
import { Buffer } from 'node:buffer';

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function storedZip(parts: Record<string, string>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const [path, value] of Object.entries(parts)) {
    const name = Buffer.from(path, 'utf8');
    const data = Buffer.from(value, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30 + name.length + data.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    data.copy(local, 30 + name.length);
    localParts.push(local);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centralParts.push(central);
    offset += local.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(localParts.length, 8);
  end.writeUInt16LE(localParts.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, ...centralParts, end]);
}

async function openStudioFromNavigation(page: Page, studio: 'Word Studio' | 'Presentation Studio' | 'PDF Studio') {
  // Use the global navigation search: its result labels are stable even when
  // the responsive sidebar is translated off-canvas in the test viewport.
  const search = page.getByPlaceholder('Search files, PDF tools, or studios...');
  await expect(search).toBeVisible();
  await search.fill(studio);
  const resultName = studio === 'PDF Studio'
    ? 'PDF Studio — Active Document Editor'
    : studio;
  const result = page.getByRole('button', { name: resultName, exact: true });
  await expect(result).toBeVisible();
  await result.click();
}

function docxFixture(): Buffer {
  return storedZip({
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    'word/document.xml': '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>Browser Fixture Memo</w:t></w:r></w:p><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>DOCX import works</w:t></w:r></w:p></w:body></w:document>',
  });
}

function pptxFixture(): Buffer {
  const p = 'http://schemas.openxmlformats.org/presentationml/2006/main';
  const a = 'http://schemas.openxmlformats.org/drawingml/2006/main';
  return storedZip({
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    'ppt/presentation.xml': `<?xml version="1.0"?><p:presentation xmlns:p="${p}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>',
    'ppt/slides/slide1.xml': `<?xml version="1.0"?><p:sld xmlns:p="${p}" xmlns:a="${a}"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Browser Fixture Deck</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>PPTX import works</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
  });
}

test('imports a real OOXML DOCX package into Word Studio', async ({ page }) => {
  await page.goto('/');
  await openStudioFromNavigation(page, 'Word Studio');
  await expect(page.getByRole('heading', { name: 'Word Studio' })).toBeVisible();

  await page.locator('input[type="file"][accept*=".docx"]').setInputFiles({
    name: 'browser-fixture.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: docxFixture(),
  });

  await expect(page.getByPlaceholder('Document title')).toHaveValue('Browser Fixture Memo');
  await expect(page.locator('textarea').first()).toHaveValue('**DOCX import works**');
  await expect(page.getByRole('status')).toContainText('Imported text from browser-fixture.docx');
});

test('imports a real OOXML PPTX package into Presentation Studio', async ({ page }) => {
  await page.goto('/');
  await openStudioFromNavigation(page, 'Presentation Studio');
  await expect(page.getByRole('heading', { name: 'Presentation Studio' })).toBeVisible();

  await page.locator('input[type="file"][accept*=".pptx"]').setInputFiles({
    name: 'browser-fixture.pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    buffer: pptxFixture(),
  });

  await expect(page.getByText('Imported 1 slide(s) from browser-fixture.pptx. Text only:', { exact: false })).toBeVisible();
  await expect(page.getByPlaceholder('Slide title')).toHaveValue('Browser Fixture Deck');
  await expect(page.locator('textarea')).toHaveValue('PPTX import works');
});

test('keeps PDF password protection unavailable instead of presenting a fake lock', async ({ page }) => {
  await page.goto('/');
  await openStudioFromNavigation(page, 'PDF Studio');
  await expect(page.getByRole('heading', { name: 'PDF Studio' })).toBeVisible();

  const passwordControl = page.getByRole('button', { name: 'Password protection unavailable' });
  await expect(passwordControl).toBeDisabled();
  await expect(page.getByRole('heading', { name: 'Password Lock' })).toHaveCount(0);
});
