import { readOfficeZipText } from './officeZipReader';

const PRESENTATION_NS = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const DRAWING_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const MAX_SLIDES = 200;

export interface ImportedSlide { title: string; body: string; }

function parseXml(xml: string, label: string): Document {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('The PPTX ' + label + ' XML contains unsupported document declarations.');
  const parsed = new DOMParser().parseFromString(xml, 'application/xml');
  if (parsed.querySelector('parsererror')) throw new Error('The PPTX ' + label + ' XML could not be read.');
  return parsed;
}

function normalizeTarget(target: string): string {
  const parts: string[] = [];
  for (const part of target.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

export async function importPptxAsText(file: File): Promise<{ title: string; slides: ImportedSlide[] }> {
  if (!/\.pptx$/i.test(file.name)) throw new Error('Choose a .pptx PowerPoint presentation.');
  const presentationXml = parseXml(await readOfficeZipText(file, 'ppt/presentation.xml'), 'presentation');
  const relsXml = parseXml(await readOfficeZipText(file, 'ppt/_rels/presentation.xml.rels'), 'relationships');
  const relationships = new Map<string, string>();
  for (const rel of Array.from(relsXml.getElementsByTagNameNS(REL_NS, 'Relationship'))) {
    const id = rel.getAttribute('Id'), target = rel.getAttribute('Target'), type = rel.getAttribute('Type') ?? '';
    if (id && target && type.endsWith('/slide')) relationships.set(id, normalizeTarget(target.startsWith('/') ? target.slice(1) : 'ppt/' + target));
  }
  const slideIds = Array.from(presentationXml.getElementsByTagNameNS(PRESENTATION_NS, 'sldId'));
  if (!slideIds.length) throw new Error('No slides were found in this PowerPoint file.');
  if (slideIds.length > MAX_SLIDES) throw new Error('This import supports up to ' + MAX_SLIDES + ' slides at a time.');
  const relAttr = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const slides: ImportedSlide[] = [];
  let extractedTextCount = 0;
  for (const [index, slideId] of slideIds.entries()) {
    const relId = slideId.getAttributeNS(relAttr, 'id');
    const target = relId ? relationships.get(relId) : undefined;
    if (!target || !target.startsWith('ppt/slides/')) throw new Error('Slide ' + (index + 1) + ' has an invalid relationship.');
    const slideXml = parseXml(await readOfficeZipText(file, target), 'slide ' + (index + 1));
    const shapes = Array.from(slideXml.getElementsByTagNameNS(PRESENTATION_NS, 'sp'));
    const textBlocks: { text: string; title: boolean }[] = [];
    for (const shape of shapes) {
      const paragraphs = Array.from(shape.getElementsByTagNameNS(DRAWING_NS, 'p'));
      for (const paragraph of paragraphs) {
        const text = Array.from(paragraph.getElementsByTagNameNS(DRAWING_NS, 't')).map((node) => node.textContent ?? '').join('').trim();
        if (!text) continue;
        extractedTextCount += 1;
        const placeholder = shape.getElementsByTagNameNS(PRESENTATION_NS, 'ph')[0];
        const isTitle = placeholder?.getAttribute('type') === 'title' || placeholder?.getAttribute('type') === 'ctrTitle';
        textBlocks.push({ text, title: Boolean(isTitle) });
      }
    }
    const titleIndex = textBlocks.findIndex((block) => block.title);
    const fallbackTitle = textBlocks.length ? textBlocks[0].text : 'Slide ' + (index + 1);
    const title = titleIndex >= 0 ? textBlocks[titleIndex].text : fallbackTitle;
    const body = textBlocks.filter((_, blockIndex) => blockIndex !== (titleIndex >= 0 ? titleIndex : 0)).map((block) => block.text).join('\n');
    slides.push({ title, body });
  }
  if (extractedTextCount === 0) throw new Error('No editable slide text was found in this PPTX.');
  return { title: file.name.replace(/\.pptx$/i, '') || 'Imported presentation', slides };
}
