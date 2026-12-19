/**
 * Pure client-side, XSS-safe parser for in-app preview of documents and images.
 * Converts PDF, Word (.docx/.odt), Excel (.xlsx/.ods/.csv), PowerPoint (.pptx/.odp),
 * RTF, TXT, and legacy Office files into structured React-renderable data
 * without raw HTML injection or requiring file downloads.
 */

export interface DocTextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

export type WordPreviewBlock =
  | { type: 'heading'; level: 1 | 2 | 3; runs: DocTextRun[] }
  | {
      type: 'paragraph';
      runs: DocTextRun[];
      isListItem?: boolean;
      listDepth?: number;
      align?: 'left' | 'center' | 'right' | 'justify';
    }
  | { type: 'table'; rows: { cells: string[]; isHeader?: boolean }[] }
  | { type: 'image'; url: string; alt: string };

export interface SpreadsheetSheetPreview {
  name: string;
  rows: string[][];
  colCount: number;
  truncated?: boolean;
}

export interface PresentationSlidePreview {
  index: number;
  title: string;
  paragraphs: string[];
  tables: string[][][];
  images: string[];
}

export type ParsedPreviewContent =
  | { kind: 'image'; imageUrl: string; ownedUrls: string[] }
  | { kind: 'pdf'; pdfUrl: string; ownedUrls: string[] }
  | {
      kind: 'word';
      blocks: WordPreviewBlock[];
      formatLabel: string;
      ownedUrls: string[];
      note?: string;
    }
  | {
      kind: 'spreadsheet';
      sheets: SpreadsheetSheetPreview[];
      formatLabel: string;
      ownedUrls: string[];
      note?: string;
    }
  | {
      kind: 'presentation';
      slides: PresentationSlidePreview[];
      formatLabel: string;
      ownedUrls: string[];
      note?: string;
    }
  | {
      kind: 'text';
      text: string;
      formatLabel: string;
      truncated?: boolean;
      ownedUrls: string[];
      note?: string;
    }
  | {
      kind: 'unsupported';
      reason: string;
      ownedUrls: string[];
    };

const SAFE_RASTER_MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
};

const MAX_SPREADSHEET_ROWS = 400;
const MAX_SPREADSHEET_COLS = 40;
const MAX_TEXT_CHARS = 250_000;
const MAX_EMBEDDED_IMAGES = 24;

function getFileExtension(fileName: string): string {
  const match = /\.([a-zA-Z0-9]+)$/.exec((fileName || '').trim());
  return match ? match[1].toLowerCase() : '';
}

function isImageFile(mimeType: string, ext: string): boolean {
  const m = (mimeType || '').toLowerCase();
  if (m.startsWith('image/') && m !== 'image/svg+xml') return true;
  return ext in SAFE_RASTER_MIME_BY_EXT;
}

function getElementsByLocalName(root: Document | Element, localName: string): Element[] {
  const all = root.getElementsByTagName('*');
  const out: Element[] = [];
  for (let i = 0; i < all.length; i += 1) {
    const el = all[i];
    if (el.localName === localName) {
      out.push(el);
    }
  }
  return out;
}

function getDirectChildrenByLocalName(parent: Element, localName: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i += 1) {
    const child = parent.children[i];
    if (child.localName === localName) out.push(child);
  }
  return out;
}

function getFirstDirectChild(parent: Element, localName: string): Element | null {
  for (let i = 0; i < parent.children.length; i += 1) {
    const child = parent.children[i];
    if (child.localName === localName) return child;
  }
  return null;
}

function getAttrByLocalName(el: Element | null, localName: string): string {
  if (!el) return '';
  for (let i = 0; i < el.attributes.length; i += 1) {
    const attr = el.attributes[i];
    if (attr.localName === localName) return attr.value || '';
  }
  return '';
}

function normalizeZipPath(baseDir: string, target: string): string {
  const cleaned = target.replace(/^\/+/, '');
  const combined = target.startsWith('/') ? cleaned : `${baseDir}${cleaned}`;
  const parts = combined.split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      resolved.pop();
    } else {
      resolved.push(part);
    }
  }
  return resolved.join('/');
}

async function extractZipImageUrl(
  zip: { file: (name: string) => { async: (type: 'arraybuffer') => Promise<ArrayBuffer> } | null },
  zipPath: string,
  ownedUrls: string[],
): Promise<string | null> {
  if (ownedUrls.length >= MAX_EMBEDDED_IMAGES) return null;
  const ext = getFileExtension(zipPath);
  const mime = SAFE_RASTER_MIME_BY_EXT[ext];
  if (!mime) return null;
  const entry = zip.file(zipPath);
  if (!entry) return null;
  try {
    const buf = await entry.async('arraybuffer');
    if (buf.byteLength <= 0 || buf.byteLength > 4 * 1024 * 1024) return null;
    const url = URL.createObjectURL(new Blob([buf], { type: mime }));
    ownedUrls.push(url);
    return url;
  } catch {
    return null;
  }
}

// ==================== DOCX PARSER ====================

async function parseDocxBlob(blob: Blob): Promise<ParsedPreviewContent> {
  const ownedUrls: string[] = [];
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const docXmlEntry = zip.file('word/document.xml');
  if (!docXmlEntry) {
    return {
      kind: 'unsupported',
      reason: 'Struktur file DOCX tidak memiliki konten dokumen utama.',
      ownedUrls,
    };
  }

  // Load relationships for inline images
  const relsMap = new Map<string, string>();
  const relsEntry = zip.file('word/_rels/document.xml.rels');
  if (relsEntry) {
    try {
      const relsText = await relsEntry.async('text');
      const relsDoc = new DOMParser().parseFromString(relsText, 'application/xml');
      for (const rel of getElementsByLocalName(relsDoc, 'Relationship')) {
        const id = rel.getAttribute('Id') || '';
        const target = rel.getAttribute('Target') || '';
        const type = rel.getAttribute('Type') || '';
        if (id && target && type.includes('/image')) {
          relsMap.set(id, normalizeZipPath('word/', target));
        }
      }
    } catch {
      // Non-fatal: continue without embedded images
    }
  }

  const xmlText = await docXmlEntry.async('text');
  const xmlDoc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const body = getElementsByLocalName(xmlDoc, 'body')[0];
  if (!body) {
    return {
      kind: 'unsupported',
      reason: 'Isi dokumen Word tidak dapat dibaca.',
      ownedUrls,
    };
  }

  const blocks: WordPreviewBlock[] = [];
  const imageCache = new Map<string, string>();

  const extractParagraphRuns = (pEl: Element): { runs: DocTextRun[]; embedIds: string[] } => {
    const runs: DocTextRun[] = [];
    const embedIds: string[] = [];

    const walkInline = (node: Element, style: { bold?: boolean; italic?: boolean; underline?: boolean }) => {
      for (let i = 0; i < node.children.length; i += 1) {
        const child = node.children[i];
        const tag = child.localName;
        if (tag === 'r') {
          const rPr = getFirstDirectChild(child, 'rPr');
          const nextStyle = { ...style };
          if (rPr) {
            const bEl = getFirstDirectChild(rPr, 'b');
            if (bEl && getAttrByLocalName(bEl, 'val') !== '0' && getAttrByLocalName(bEl, 'val') !== 'false') {
              nextStyle.bold = true;
            }
            const iEl = getFirstDirectChild(rPr, 'i');
            if (iEl && getAttrByLocalName(iEl, 'val') !== '0' && getAttrByLocalName(iEl, 'val') !== 'false') {
              nextStyle.italic = true;
            }
            const uEl = getFirstDirectChild(rPr, 'u');
            if (uEl && getAttrByLocalName(uEl, 'val') !== 'none') {
              nextStyle.underline = true;
            }
          }

          for (let j = 0; j < child.children.length; j += 1) {
            const part = child.children[j];
            if (part.localName === 't') {
              const txt = part.textContent || '';
              if (txt) runs.push({ text: txt, ...nextStyle });
            } else if (part.localName === 'tab') {
              runs.push({ text: '    ', ...nextStyle });
            } else if (part.localName === 'br') {
              runs.push({ text: '\n', ...nextStyle });
            } else if (part.localName === 'drawing' || part.localName === 'pict') {
              for (const blip of getElementsByLocalName(part, 'blip')) {
                const embed = getAttrByLocalName(blip, 'embed');
                if (embed) embedIds.push(embed);
              }
              for (const imgData of getElementsByLocalName(part, 'imagedata')) {
                const rid = getAttrByLocalName(imgData, 'id');
                if (rid) embedIds.push(rid);
              }
            }
          }
        } else if (tag === 'hyperlink' || tag === 'ins' || tag === 'smartTag' || tag === 'sdt') {
          walkInline(child, style);
        } else if (tag === 'sdtContent') {
          walkInline(child, style);
        }
      }
    };

    walkInline(pEl, {});
    return { runs, embedIds };
  };

  for (let i = 0; i < body.children.length; i += 1) {
    const child = body.children[i];
    if (child.localName === 'p') {
      const pPr = getFirstDirectChild(child, 'pPr');
      const pStyle = pPr ? getFirstDirectChild(pPr, 'pStyle') : null;
      const styleVal = getAttrByLocalName(pStyle, 'val').toLowerCase();
      const numPr = pPr ? getFirstDirectChild(pPr, 'numPr') : null;
      const ilvlEl = numPr ? getFirstDirectChild(numPr, 'ilvl') : null;
      const listDepth = ilvlEl ? Math.min(4, Math.max(0, Number(getAttrByLocalName(ilvlEl, 'val')) || 0)) : 0;
      const jcEl = pPr ? getFirstDirectChild(pPr, 'jc') : null;
      const jcVal = getAttrByLocalName(jcEl, 'val').toLowerCase();
      const align =
        jcVal === 'center'
          ? 'center'
          : jcVal === 'right' || jcVal === 'end'
            ? 'right'
            : jcVal === 'both' || jcVal === 'distribute'
              ? 'justify'
              : 'left';

      const { runs, embedIds } = extractParagraphRuns(child);
      const plain = runs.map((r) => r.text).join('').trim();

      if (plain) {
        if (styleVal === 'title' || styleVal === 'heading1' || styleVal === 'heading 1') {
          blocks.push({ type: 'heading', level: 1, runs });
        } else if (styleVal === 'subtitle' || styleVal === 'heading2' || styleVal === 'heading 2') {
          blocks.push({ type: 'heading', level: 2, runs });
        } else if (styleVal.startsWith('heading') || styleVal.startsWith('judul')) {
          blocks.push({ type: 'heading', level: 3, runs });
        } else {
          blocks.push({
            type: 'paragraph',
            runs,
            isListItem: Boolean(numPr),
            listDepth,
            align,
          });
        }
      }

      for (const rId of embedIds) {
        const zipPath = relsMap.get(rId);
        if (!zipPath) continue;
        let url = imageCache.get(zipPath) || null;
        if (!url) {
          url = await extractZipImageUrl(zip, zipPath, ownedUrls);
          if (url) imageCache.set(zipPath, url);
        }
        if (url) {
          blocks.push({ type: 'image', url, alt: 'Gambar dokumen' });
        }
      }
    } else if (child.localName === 'tbl') {
      const trList = getDirectChildrenByLocalName(child, 'tr');
      const rows: { cells: string[]; isHeader?: boolean }[] = [];
      trList.forEach((tr, rowIdx) => {
        const tcList = getDirectChildrenByLocalName(tr, 'tc');
        const cells = tcList.map((tc) => {
          const pNodes = getElementsByLocalName(tc, 'p');
          return pNodes
            .map((p) => getElementsByLocalName(p, 't').map((t) => t.textContent || '').join(''))
            .filter((line) => line.length > 0)
            .join('\n')
            .trim();
        });
        if (cells.some((c) => c.length > 0)) {
          rows.push({ cells, isHeader: rowIdx === 0 && trList.length > 1 });
        }
      });
      if (rows.length > 0) {
        blocks.push({ type: 'table', rows });
      }
    }
  }

  return {
    kind: 'word',
    blocks,
    formatLabel: 'Dokumen Word (.docx)',
    ownedUrls,
    note:
      blocks.length === 0
        ? 'Dokumen Word tidak memiliki teks atau tabel yang terbaca.'
        : undefined,
  };
}

// ==================== XLSX PARSER ====================

function formatExcelCellValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(4)));
  }
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return '';
    return val.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if ('result' in obj && obj.result !== undefined) {
      return formatExcelCellValue(obj.result);
    }
    if ('richText' in obj && Array.isArray(obj.richText)) {
      return obj.richText
        .map((part) => (part && typeof part === 'object' ? String((part as { text?: unknown }).text ?? '') : ''))
        .join('');
    }
    if ('text' in obj && typeof obj.text === 'string') {
      return obj.text;
    }
    if ('hyperlink' in obj && typeof obj.hyperlink === 'string') {
      return typeof obj.text === 'string' && obj.text ? obj.text : obj.hyperlink;
    }
    if ('error' in obj && typeof obj.error === 'string') {
      return obj.error;
    }
  }
  return String(val);
}

async function parseXlsxBlob(blob: Blob): Promise<ParsedPreviewContent> {
  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());

  const sheets: SpreadsheetSheetPreview[] = [];
  for (const ws of workbook.worksheets) {
    const rows: string[][] = [];
    let maxCol = 0;
    let truncated = false;

    const totalRows = ws.rowCount;
    const limitRows = Math.min(totalRows, MAX_SPREADSHEET_ROWS);
    if (totalRows > MAX_SPREADSHEET_ROWS) truncated = true;

    for (let r = 1; r <= limitRows; r += 1) {
      const row = ws.getRow(r);
      const cellCount = Math.min(row.cellCount || ws.columnCount || 0, MAX_SPREADSHEET_COLS);
      if ((row.cellCount || 0) > MAX_SPREADSHEET_COLS) truncated = true;
      const values: string[] = [];
      let lastNonEmpty = -1;
      for (let c = 1; c <= cellCount; c += 1) {
        const text = formatExcelCellValue(row.getCell(c).value).trim();
        values.push(text);
        if (text) lastNonEmpty = c - 1;
      }
      if (lastNonEmpty >= 0) {
        maxCol = Math.max(maxCol, lastNonEmpty + 1);
      }
      rows.push(values);
    }

    // Trim trailing completely empty rows
    while (rows.length > 0 && rows[rows.length - 1].every((c) => !c)) {
      rows.pop();
    }

    const colCount = Math.max(1, maxCol);
    const normalizedRows = rows.map((r) => {
      const copy = r.slice(0, colCount);
      while (copy.length < colCount) copy.push('');
      return copy;
    });

    sheets.push({
      name: ws.name || `Sheet ${sheets.length + 1}`,
      rows: normalizedRows,
      colCount,
      truncated,
    });
  }

  return {
    kind: 'spreadsheet',
    sheets,
    formatLabel: 'Spreadsheet Excel (.xlsx)',
    ownedUrls: [],
  };
}

// ==================== CSV PARSER ====================

function parseCsvText(rawText: string): SpreadsheetSheetPreview {
  const cleaned = rawText.replace(/^\uFEFF/, '');
  // Auto-detect delimiter from first non-empty line (comma vs semicolon)
  const firstLine = cleaned.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const delimiter = semiCount > commaCount ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let truncated = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && cleaned[i + 1] === '\n') i += 1;
      row.push(field.trim());
      field = '';
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row.slice(0, MAX_SPREADSHEET_COLS));
      }
      row = [];
      if (rows.length >= MAX_SPREADSHEET_ROWS) {
        truncated = true;
        break;
      }
    } else {
      field += ch;
    }
  }

  if (!truncated && (field.length > 0 || row.length > 0)) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) {
      rows.push(row.slice(0, MAX_SPREADSHEET_COLS));
    }
  }

  const colCount = Math.max(1, rows.reduce((m, r) => Math.max(m, r.length), 0));
  const normalized = rows.map((r) => {
    const copy = [...r];
    while (copy.length < colCount) copy.push('');
    return copy;
  });

  return {
    name: 'Data CSV',
    rows: normalized,
    colCount,
    truncated,
  };
}

// ==================== PPTX PARSER ====================

async function parsePptxBlob(blob: Blob): Promise<ParsedPreviewContent> {
  const ownedUrls: string[] = [];
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());

  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = Number(/slide(\d+)\.xml$/i.exec(a)?.[1] || 0);
      const nb = Number(/slide(\d+)\.xml$/i.exec(b)?.[1] || 0);
      return na - nb;
    });

  const slides: PresentationSlidePreview[] = [];
  const imageCache = new Map<string, string>();

  for (let idx = 0; idx < slideNames.length; idx += 1) {
    const slidePath = slideNames[idx];
    const slideEntry = zip.file(slidePath);
    if (!slideEntry) continue;

    // Parse slide relationships for embedded images
    const relsMap = new Map<string, string>();
    const slideFileName = slidePath.split('/').pop() || '';
    const relsPath = `ppt/slides/_rels/${slideFileName}.rels`;
    const relsEntry = zip.file(relsPath);
    if (relsEntry) {
      try {
        const relsText = await relsEntry.async('text');
        const relsDoc = new DOMParser().parseFromString(relsText, 'application/xml');
        for (const rel of getElementsByLocalName(relsDoc, 'Relationship')) {
          const id = rel.getAttribute('Id') || '';
          const target = rel.getAttribute('Target') || '';
          const type = rel.getAttribute('Type') || '';
          if (id && target && type.includes('/image')) {
            relsMap.set(id, normalizeZipPath('ppt/slides/', target));
          }
        }
      } catch {
        // Non-fatal
      }
    }

    const xmlText = await slideEntry.async('text');
    const xmlDoc = new DOMParser().parseFromString(xmlText, 'application/xml');

    let title = '';
    const paragraphs: string[] = [];
    const tables: string[][][] = [];
    const images: string[] = [];

    // Extract shapes
    for (const sp of getElementsByLocalName(xmlDoc, 'sp')) {
      const ph = getElementsByLocalName(sp, 'ph')[0];
      const phType = ph ? (ph.getAttribute('type') || '').toLowerCase() : '';
      const isTitleShape = phType === 'title' || phType === 'ctrtitle';

      const txBody = getElementsByLocalName(sp, 'txBody')[0];
      if (!txBody) continue;
      const lines: string[] = [];
      for (const p of getDirectChildrenByLocalName(txBody, 'p')) {
        const line = getElementsByLocalName(p, 't')
          .map((t) => t.textContent || '')
          .join('')
          .trim();
        if (line) lines.push(line);
      }

      if (lines.length === 0) continue;
      if (isTitleShape && !title) {
        title = lines.join(' ');
      } else {
        paragraphs.push(...lines);
      }
    }

    // Extract tables
    for (const tbl of getElementsByLocalName(xmlDoc, 'tbl')) {
      const rows: string[][] = [];
      for (const tr of getDirectChildrenByLocalName(tbl, 'tr')) {
        const cells = getDirectChildrenByLocalName(tr, 'tc').map((tc) =>
          getElementsByLocalName(tc, 't')
            .map((t) => t.textContent || '')
            .join('')
            .trim(),
        );
        if (cells.some((c) => c.length > 0)) rows.push(cells);
      }
      if (rows.length > 0) tables.push(rows);
    }

    // Extract images
    for (const blip of getElementsByLocalName(xmlDoc, 'blip')) {
      const embed = getAttrByLocalName(blip, 'embed');
      if (!embed) continue;
      const zipPath = relsMap.get(embed);
      if (!zipPath) continue;
      let url = imageCache.get(zipPath) || null;
      if (!url) {
        url = await extractZipImageUrl(zip, zipPath, ownedUrls);
        if (url) imageCache.set(zipPath, url);
      }
      if (url && !images.includes(url)) {
        images.push(url);
      }
    }

    if (!title && paragraphs.length > 0) {
      title = paragraphs.shift() || '';
    }

    slides.push({
      index: idx + 1,
      title: title || `Slide ${idx + 1}`,
      paragraphs,
      tables,
      images,
    });
  }

  return {
    kind: 'presentation',
    slides,
    formatLabel: 'Presentasi PowerPoint (.pptx)',
    ownedUrls,
  };
}

// ==================== ODF (.odt / .ods / .odp) PARSERS ====================

async function parseOdtBlob(blob: Blob): Promise<ParsedPreviewContent> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const contentEntry = zip.file('content.xml');
  if (!contentEntry) {
    return { kind: 'unsupported', reason: 'Konten ODT tidak ditemukan.', ownedUrls: [] };
  }
  const xmlDoc = new DOMParser().parseFromString(await contentEntry.async('text'), 'application/xml');
  const textBody = getElementsByLocalName(xmlDoc, 'text')[0];
  const blocks: WordPreviewBlock[] = [];
  if (textBody) {
    for (let i = 0; i < textBody.children.length; i += 1) {
      const child = textBody.children[i];
      if (child.localName === 'h') {
        const txt = (child.textContent || '').trim();
        if (txt) {
          const levelNum = Math.min(3, Math.max(1, Number(getAttrByLocalName(child, 'outline-level')) || 1)) as 1 | 2 | 3;
          blocks.push({ type: 'heading', level: levelNum, runs: [{ text: txt, bold: true }] });
        }
      } else if (child.localName === 'p') {
        const txt = (child.textContent || '').trim();
        if (txt) blocks.push({ type: 'paragraph', runs: [{ text: txt }] });
      } else if (child.localName === 'list') {
        for (const item of getElementsByLocalName(child, 'list-item')) {
          const txt = (item.textContent || '').trim();
          if (txt) blocks.push({ type: 'paragraph', runs: [{ text: txt }], isListItem: true });
        }
      } else if (child.localName === 'table') {
        const rows: { cells: string[]; isHeader?: boolean }[] = [];
        const trs = getElementsByLocalName(child, 'table-row');
        trs.forEach((tr, idx) => {
          const cells = getDirectChildrenByLocalName(tr, 'table-cell').map((tc) => (tc.textContent || '').trim());
          if (cells.some((c) => c.length > 0)) {
            rows.push({ cells, isHeader: idx === 0 && trs.length > 1 });
          }
        });
        if (rows.length > 0) blocks.push({ type: 'table', rows });
      }
    }
  }
  return { kind: 'word', blocks, formatLabel: 'Dokumen OpenDocument (.odt)', ownedUrls: [] };
}

async function parseOdsBlob(blob: Blob): Promise<ParsedPreviewContent> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const contentEntry = zip.file('content.xml');
  if (!contentEntry) {
    return { kind: 'unsupported', reason: 'Konten ODS tidak ditemukan.', ownedUrls: [] };
  }
  const xmlDoc = new DOMParser().parseFromString(await contentEntry.async('text'), 'application/xml');
  const tables = getElementsByLocalName(xmlDoc, 'table');
  const sheets: SpreadsheetSheetPreview[] = [];

  tables.forEach((tbl, idx) => {
    const name = getAttrByLocalName(tbl, 'name') || `Sheet ${idx + 1}`;
    const rows: string[][] = [];
    let maxCol = 0;
    let truncated = false;
    const trs = getDirectChildrenByLocalName(tbl, 'table-row');
    for (const tr of trs) {
      if (rows.length >= MAX_SPREADSHEET_ROWS) {
        truncated = true;
        break;
      }
      const values: string[] = [];
      for (const tc of getDirectChildrenByLocalName(tr, 'table-cell')) {
        const repeat = Math.min(20, Math.max(1, Number(getAttrByLocalName(tc, 'number-columns-repeated')) || 1));
        const txt = (tc.textContent || '').trim();
        for (let r = 0; r < repeat && values.length < MAX_SPREADSHEET_COLS; r += 1) {
          values.push(txt);
        }
      }
      if (values.some((v) => v.length > 0)) {
        let lastNonEmpty = values.length - 1;
        while (lastNonEmpty >= 0 && !values[lastNonEmpty]) lastNonEmpty -= 1;
        maxCol = Math.max(maxCol, lastNonEmpty + 1);
        rows.push(values);
      }
    }
    const colCount = Math.max(1, maxCol);
    sheets.push({
      name,
      colCount,
      truncated,
      rows: rows.map((r) => {
        const copy = r.slice(0, colCount);
        while (copy.length < colCount) copy.push('');
        return copy;
      }),
    });
  });

  return { kind: 'spreadsheet', sheets, formatLabel: 'Spreadsheet OpenDocument (.ods)', ownedUrls: [] };
}

async function parseOdpBlob(blob: Blob): Promise<ParsedPreviewContent> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const contentEntry = zip.file('content.xml');
  if (!contentEntry) {
    return { kind: 'unsupported', reason: 'Konten ODP tidak ditemukan.', ownedUrls: [] };
  }
  const xmlDoc = new DOMParser().parseFromString(await contentEntry.async('text'), 'application/xml');
  const pages = getElementsByLocalName(xmlDoc, 'page');
  const slides: PresentationSlidePreview[] = pages.map((page, idx) => {
    const paragraphs = getElementsByLocalName(page, 'p')
      .map((p) => (p.textContent || '').trim())
      .filter((t) => t.length > 0);
    const title = paragraphs.shift() || getAttrByLocalName(page, 'name') || `Slide ${idx + 1}`;
    return {
      index: idx + 1,
      title,
      paragraphs,
      tables: [],
      images: [],
    };
  });
  return { kind: 'presentation', slides, formatLabel: 'Presentasi OpenDocument (.odp)', ownedUrls: [] };
}

// ==================== RTF & LEGACY BINARY TEXT EXTRACTORS ====================

function parseRtfText(raw: string): string {
  // Strip common RTF header groups (fonttbl, colortbl, stylesheet, info, pict)
  let cleaned = raw.replace(/\{\\\*(?:[^{}]|\{[^{}]*\})*\}/g, '');
  cleaned = cleaned.replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict)(?:[^{}]|\{[^{}]*\})*\}/g, '');
  cleaned = cleaned.replace(/\\par[d]?/g, '\n');
  cleaned = cleaned.replace(/\\line\b/g, '\n');
  cleaned = cleaned.replace(/\\tab\b/g, '    ');
  cleaned = cleaned.replace(/\\'([0-9a-fA-F]{2})/g, (_, hex: string) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
  cleaned = cleaned.replace(/\\u(-?\d+)\??/g, (_, code: string) => {
    const n = Number(code);
    return String.fromCharCode(n < 0 ? n + 65536 : n);
  });
  cleaned = cleaned.replace(/\\[a-zA-Z]+-?\d*\s?/g, '');
  cleaned = cleaned.replace(/[{}]/g, '');
  cleaned = cleaned.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return cleaned.trim();
}

function extractReadableBinaryText(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const runs: string[] = [];

  // Pass 1: ASCII / Latin-1 readable runs (>= 6 chars)
  let current = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if ((b >= 32 && b <= 126) || b === 9 || b === 10 || b === 13) {
      current += String.fromCharCode(b);
    } else {
      const trimmed = current.trim();
      if (trimmed.length >= 6 && /[a-zA-Z0-9]{3}/.test(trimmed)) {
        runs.push(trimmed);
      }
      current = '';
    }
  }
  if (current.trim().length >= 6) runs.push(current.trim());

  // Pass 2: UTF-16LE readable runs (common in MS Office 97-2003 OLE2 binary docs)
  const utf16Runs: string[] = [];
  let uCurrent = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const lo = bytes[i];
    const hi = bytes[i + 1];
    if (hi === 0 && ((lo >= 32 && lo <= 126) || lo === 9 || lo === 10 || lo === 13)) {
      uCurrent += String.fromCharCode(lo);
    } else {
      const trimmed = uCurrent.trim();
      if (trimmed.length >= 6 && /[a-zA-Z0-9]{3}/.test(trimmed)) {
        utf16Runs.push(trimmed);
      }
      uCurrent = '';
    }
  }
  if (uCurrent.trim().length >= 6) utf16Runs.push(uCurrent.trim());

  const best = utf16Runs.join('\n').length > runs.join('\n').length ? utf16Runs : runs;
  const filtered = best.filter(
    (line) =>
      !/^(Root Entry|WordDocument|SummaryInformation|DocumentSummaryInformation|CompObj|Workbook|PowerPoint Document|Current User|Microsoft)/i.test(
        line,
      ),
  );
  return filtered.join('\n\n').slice(0, MAX_TEXT_CHARS).trim();
}

// ==================== MAIN ENTRYPOINT ====================

export async function parseFileForInAppPreview(params: {
  fileName: string;
  mimeType: string;
  blob?: Blob;
  imageUrl?: string;
}): Promise<ParsedPreviewContent> {
  const ext = getFileExtension(params.fileName);

  // Direct image URL (already loaded in-app)
  if (params.imageUrl && !params.blob) {
    return { kind: 'image', imageUrl: params.imageUrl, ownedUrls: [] };
  }

  if (!params.blob) {
    return {
      kind: 'unsupported',
      reason: 'Data file tidak tersedia untuk ditampilkan.',
      ownedUrls: [],
    };
  }

  // Image Blob
  if (isImageFile(params.mimeType, ext)) {
    const safeMime =
      (params.mimeType && params.mimeType.startsWith('image/') && params.mimeType !== 'image/svg+xml'
        ? params.mimeType
        : SAFE_RASTER_MIME_BY_EXT[ext]) || 'image/webp';
    const normalized =
      params.blob.type === safeMime ? params.blob : new Blob([params.blob], { type: safeMime });
    const url = URL.createObjectURL(normalized);
    return { kind: 'image', imageUrl: url, ownedUrls: [url] };
  }

  // PDF Blob (always enforce application/pdf MIME so browsers render inline instead of downloading)
  if (ext === 'pdf' || (params.mimeType || '').toLowerCase().includes('pdf')) {
    const pdfBlob =
      params.blob.type === 'application/pdf'
        ? params.blob
        : new Blob([params.blob], { type: 'application/pdf' });
    const pdfUrl = URL.createObjectURL(pdfBlob);
    return { kind: 'pdf', pdfUrl, ownedUrls: [pdfUrl] };
  }

  try {
    if (ext === 'docx') {
      return await parseDocxBlob(params.blob);
    }
    if (ext === 'xlsx') {
      return await parseXlsxBlob(params.blob);
    }
    if (ext === 'pptx') {
      return await parsePptxBlob(params.blob);
    }
    if (ext === 'csv' || (params.mimeType || '').toLowerCase().startsWith('text/csv')) {
      const txt = await params.blob.text();
      return {
        kind: 'spreadsheet',
        sheets: [parseCsvText(txt)],
        formatLabel: 'Tabel CSV (.csv)',
        ownedUrls: [],
      };
    }
    if (ext === 'txt' || (params.mimeType || '').toLowerCase().startsWith('text/plain')) {
      const raw = await params.blob.text();
      return {
        kind: 'text',
        text: raw.slice(0, MAX_TEXT_CHARS),
        formatLabel: 'Dokumen Teks (.txt)',
        truncated: raw.length > MAX_TEXT_CHARS,
        ownedUrls: [],
      };
    }
    if (ext === 'rtf' || (params.mimeType || '').toLowerCase().includes('rtf')) {
      const raw = await params.blob.text();
      return {
        kind: 'text',
        text: parseRtfText(raw).slice(0, MAX_TEXT_CHARS),
        formatLabel: 'Rich Text Format (.rtf)',
        ownedUrls: [],
      };
    }
    if (ext === 'odt') {
      return await parseOdtBlob(params.blob);
    }
    if (ext === 'ods') {
      return await parseOdsBlob(params.blob);
    }
    if (ext === 'odp') {
      return await parseOdpBlob(params.blob);
    }
    if (ext === 'doc' || ext === 'xls' || ext === 'ppt') {
      const extracted = extractReadableBinaryText(await params.blob.arrayBuffer());
      if (extracted) {
        return {
          kind: 'text',
          text: extracted,
          formatLabel: `Dokumen Office Lama (.${ext})`,
          ownedUrls: [],
          note: `Pratinjau teks diekstrak langsung dari format biner .${ext}. Untuk tata letak visual penuh, Anda dapat mengonversinya ke .${ext}x atau mengunduh salinan.`,
        };
      }
      return {
        kind: 'unsupported',
        reason: `Format biner lama (.${ext}) tidak memiliki teks terbaca untuk pratinjau langsung.`,
        ownedUrls: [],
      };
    }
  } catch {
    return {
      kind: 'unsupported',
      reason: 'Struktur dokumen tidak dapat diparsing untuk pratinjau langsung. File mungkin terenkripsi kata sandi atau rusak.',
      ownedUrls: [],
    };
  }

  return {
    kind: 'unsupported',
    reason: 'Format file ini belum mendukung pratinjau langsung di aplikasi.',
    ownedUrls: [],
  };
}
