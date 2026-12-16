import { createOfficeZip, downloadOfficeFile, escapeXml } from './officePackage';

function inlineRuns(value: string): string {
  const pattern = /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_|\`[^\`]+\`)/g;
  const runs: string[] = [];
  let cursor = 0;
  for (const match of value.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > cursor) runs.push(run(value.slice(cursor, index)));
    const token = match[0];
    if (token.startsWith('***')) {
      runs.push(run(token.slice(3, -3), 'boldItalic'));
    } else if (token.startsWith('**') || token.startsWith('__')) {
      runs.push(run(token.slice(2, -2), 'bold'));
    } else if (token.startsWith('`')) {
      runs.push(run(token.slice(1, -1), 'code'));
    } else {
      runs.push(run(token.slice(1, -1), 'italic'));
    }
    cursor = index + token.length;
  }
  if (cursor < value.length) runs.push(run(value.slice(cursor)));
  return runs.join('');
}

function run(value: string, format: 'bold' | 'italic' | 'boldItalic' | 'code' | 'plain' = 'plain'): string {
  const properties = format === 'bold' ? '<w:rPr><w:b/></w:rPr>'
    : format === 'italic' ? '<w:rPr><w:i/></w:rPr>'
      : format === 'boldItalic' ? '<w:rPr><w:b/><w:i/></w:rPr>'
      : format === 'code' ? '<w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:shd w:fill="F2F4F7"/></w:rPr>'
        : '';
  return `<w:r>${properties}<w:t xml:space="preserve">${escapeXml(value)}</w:t></w:r>`;
}

function paragraph(line: string): string {
  const trimmed = line.trim();
  if (!trimmed) return '<w:p/>';
  const heading = /^(#{1,3})\s+(.+)$/.exec(trimmed);
  const bullet = /^[-*+]\s+(.+)$/.exec(trimmed);
  const numbered = /^\d+[.)]\s+(.+)$/.exec(trimmed);
  const text = heading?.[2] ?? bullet?.[1] ?? numbered?.[1] ?? trimmed;
  const style = heading ? `<w:pPr><w:pStyle w:val="Heading${heading[1].length}"/></w:pPr>` : '';
  const prefix = bullet ? '• ' : numbered ? '‣ ' : '';
  return `<w:p>${style}${prefix ? run(prefix) : ''}${inlineRuns(text)}</w:p>`;
}

export function exportWordDraftAsDocx(title: string, body: string): void {
  const safeTitle = title.trim() || 'Untitled document';
  const paragraphs = [`<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr>${run(safeTitle, 'bold')}</w:p>`, ...body.split(/\r?\n/).map(paragraph)].join('');
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style>
</w:styles>`;
  const blob = createOfficeZip([
    { path: '[Content_Types].xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>` },
    { path: '_rels/.rels', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>` },
    { path: 'word/document.xml', content: documentXml },
    { path: 'word/styles.xml', content: stylesXml },
    { path: 'word/_rels/document.xml.rels', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
  ]);
  const filename = (safeTitle.replace(/[^a-z0-9_-]+/gi, '_') || 'PaperPilot_Document') + '.docx';
  downloadOfficeFile(blob, filename);
}
