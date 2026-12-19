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

export type ListMarkerType = 'ordered' | 'bullet' | 'none';

export type WordPreviewBlock =
  | {
      type: 'heading';
      level: 1 | 2 | 3;
      runs: DocTextRun[];
      listMarker?: string;
      listMarkerType?: ListMarkerType;
      listDepth?: number;
      align?: 'left' | 'center' | 'right' | 'justify';
    }
  | {
      type: 'paragraph';
      runs: DocTextRun[];
      isListItem?: boolean;
      listMarker?: string;
      listMarkerType?: ListMarkerType;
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

export interface PresentationSlideItem {
  runs: DocTextRun[];
  listMarker?: string;
  listMarkerType?: ListMarkerType;
  listDepth?: number;
  align?: 'left' | 'center' | 'right' | 'justify';
}

export interface PresentationSlidePreview {
  index: number;
  title: string;
  items: PresentationSlideItem[];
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

// ==================== LIST NUMBERING & BULLET/ICON HELPERS ====================

const SYMBOL_FONT_MAP: Record<number, string> = {
  0x2d: '–',
  0xa7: '♣',
  0xa8: '♦',
  0xa9: '♥',
  0xaa: '♠',
  0xab: '↔',
  0xac: '←',
  0xad: '↑',
  0xae: '→',
  0xaf: '↓',
  0xb0: '°',
  0xb1: '±',
  0xb4: '×',
  0xb7: '•',
  0xbe: '–',
  0xd7: '•',
  0xde: '⇒',
  0xe0: '◊',
};

const WINGDINGS_FONT_MAP: Record<number, string> = {
  0x21: '✏',
  0x28: '☎',
  0x2a: '✉',
  0x46: '☞',
  0x4a: '☺',
  0x6c: '●',
  0x6d: '○',
  0x6e: '■',
  0x6f: '□',
  0x70: '□',
  0x71: '❑',
  0x72: '❒',
  0x73: '◆',
  0x74: '❖',
  0x75: '❖',
  0x76: '❖',
  0x77: '◆',
  0x78: '⌧',
  0x9f: '•',
  0xa1: '○',
  0xa4: '◉',
  0xa7: '▪',
  0xa8: '☐',
  0xab: '★',
  0xb2: '◆',
  0xd8: '➢',
  0xdc: '➢',
  0xdf: '←',
  0xe0: '→',
  0xe1: '↑',
  0xe2: '↓',
  0xe8: '➔',
  0xf0: '⇨',
  0xfb: '✗',
  0xfc: '✓',
  0xfd: '☒',
  0xfe: '☑',
};

const WINGDINGS2_FONT_MAP: Record<number, string> = {
  0x50: '✓',
  0x51: '✔',
  0x52: '☑',
  0x53: '☒',
  0x54: '✗',
  0x97: '▪',
  0x98: '■',
  0x99: '●',
  0xa2: '▪',
  0xa3: '□',
  0xa4: '•',
  0xe0: '➔',
};

const WINGDINGS3_FONT_MAP: Record<number, string> = {
  0x70: '▸',
  0x71: '▸',
  0x75: '→',
  0x80: '➔',
  0xa2: '▸',
  0xb4: '➔',
  0xc0: '→',
};

const WEBDINGS_FONT_MAP: Record<number, string> = {
  0x34: '▸',
  0x3d: '●',
  0x61: '✓',
  0x63: '☐',
  0x67: '■',
  0x6e: '●',
};

const GENERIC_PUA_BULLET_MAP: Record<number, string> = {
  0x6c: '●',
  0x6d: '○',
  0x6e: '■',
  0x6f: '○',
  0x71: '❑',
  0x75: '❖',
  0x76: '❖',
  0x77: '◆',
  0x9f: '•',
  0xa1: '○',
  0xa4: '◉',
  0xa7: '▪',
  0xa8: '☐',
  0xab: '★',
  0xb2: '◆',
  0xb7: '•',
  0xd8: '➢',
  0xdc: '➢',
  0xe0: '→',
  0xe8: '➔',
  0xf0: '⇨',
  0xfb: '✗',
  0xfc: '✓',
  0xfd: '☒',
  0xfe: '☑',
};

const DEFAULT_BULLETS_BY_DEPTH = ['•', '○', '▪', '•', '○', '▪'];

function getDefaultBulletForDepth(depth: number): string {
  return DEFAULT_BULLETS_BY_DEPTH[Math.max(0, depth) % DEFAULT_BULLETS_BY_DEPTH.length];
}

function normalizeBulletChar(rawText: string, fontName?: string, depth = 0): string {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return getDefaultBulletForDepth(depth);

  const font = (fontName || '').trim().toLowerCase();

  // Word's classic level-2 bullet uses lowercase "o" rendered in Courier New
  if (trimmed === 'o' && (font.includes('courier') || font.includes('consolas'))) {
    return '○';
  }

  // Only inspect single-character / symbol-encoded bullets via font tables
  const chars = Array.from(trimmed);
  if (chars.length === 1) {
    const code = chars[0].charCodeAt(0);
    const lowByte = code >= 0xf000 && code <= 0xf0ff ? code - 0xf000 : code;

    if (font === 'symbol') {
      if (SYMBOL_FONT_MAP[lowByte]) return SYMBOL_FONT_MAP[lowByte];
    } else if (font === 'wingdings') {
      if (WINGDINGS_FONT_MAP[lowByte]) return WINGDINGS_FONT_MAP[lowByte];
    } else if (font === 'wingdings 2') {
      if (WINGDINGS2_FONT_MAP[lowByte]) return WINGDINGS2_FONT_MAP[lowByte];
    } else if (font === 'wingdings 3') {
      if (WINGDINGS3_FONT_MAP[lowByte]) return WINGDINGS3_FONT_MAP[lowByte];
    } else if (font === 'webdings') {
      if (WEBDINGS_FONT_MAP[lowByte]) return WEBDINGS_FONT_MAP[lowByte];
    }

    // Any Private Use Area glyph (0xE000-0xF8FF) would render as tofu without its Windows font
    if (code >= 0xf000 && code <= 0xf0ff) {
      return GENERIC_PUA_BULLET_MAP[lowByte] || getDefaultBulletForDepth(depth);
    }
    if (code >= 0xe000 && code <= 0xf8ff) {
      return getDefaultBulletForDepth(depth);
    }
    // Control chars or invisible glyphs
    if (code < 0x20 || code === 0x7f) {
      return getDefaultBulletForDepth(depth);
    }
  }

  // Strip stray PUA characters if mixed inside a multi-char string
  const cleaned = trimmed.replace(/[\uE000-\uF8FF]/g, (ch) => {
    const c = ch.charCodeAt(0);
    if (c >= 0xf000 && c <= 0xf0ff) {
      return GENERIC_PUA_BULLET_MAP[c - 0xf000] || '•';
    }
    return '•';
  });

  return cleaned || getDefaultBulletForDepth(depth);
}

function toRomanNumeral(num: number): string {
  if (!Number.isFinite(num) || num <= 0) return String(num);
  if (num >= 4000) return String(num);
  const table: [number, string][] = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let rem = Math.floor(num);
  let out = '';
  for (const [val, sym] of table) {
    while (rem >= val) {
      out += sym;
      rem -= val;
    }
  }
  return out;
}

function toWordAlpha(num: number, upper: boolean): string {
  if (!Number.isFinite(num) || num <= 0) return String(num);
  // Word / OOXML repeats letters after z: a..z, aa, bb, cc, ...
  const idx = (Math.floor(num) - 1) % 26;
  const repeat = Math.floor((Math.floor(num) - 1) / 26) + 1;
  const ch = String.fromCharCode((upper ? 65 : 97) + idx);
  return ch.repeat(Math.min(repeat, 4));
}

function toCircledNumber(num: number, filled = false): string {
  const n = Math.floor(num);
  if (filled && n >= 1 && n <= 10) {
    return String.fromCharCode(0x2775 + n); // ❶..❿
  }
  if (n >= 1 && n <= 20) {
    return String.fromCharCode(0x245f + n); // ①..⑳
  }
  return `(${n})`;
}

function toEnglishOrdinal(num: number): string {
  const n = Math.floor(num);
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function formatCounterValue(value: number, numFmt: string): string {
  const n = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 1;
  const fmt = (numFmt || 'decimal').trim();
  switch (fmt) {
    case 'none':
      return '';
    case 'decimal':
    case '1':
    case 'decimalFullWidth':
    case 'decimalHalfWidth':
      return String(n);
    case 'decimalZero':
      return n < 10 ? `0${n}` : String(n);
    case 'lowerLetter':
    case 'a':
      return toWordAlpha(n, false);
    case 'upperLetter':
    case 'A':
      return toWordAlpha(n, true);
    case 'lowerRoman':
    case 'i':
      return toRomanNumeral(n).toLowerCase();
    case 'upperRoman':
    case 'I':
      return toRomanNumeral(n);
    case 'ordinal':
      return toEnglishOrdinal(n);
    case 'decimalEnclosedCircle':
    case 'decimalEnclosedCircleChinese':
      return toCircledNumber(n, false);
    case 'decimalEnclosedParen':
      return n >= 1 && n <= 20 ? String.fromCharCode(0x2473 + n) : `(${n})`;
    case 'decimalEnclosedFullstop':
      return n >= 1 && n <= 20 ? String.fromCharCode(0x2487 + n) : `${n}.`;
    case 'chicago': {
      const syms = ['*', '†', '‡', '§'];
      const idx = (Math.max(1, n) - 1) % syms.length;
      const rep = Math.floor((Math.max(1, n) - 1) / syms.length) + 1;
      return syms[idx].repeat(Math.min(rep, 4));
    }
    default:
      return String(n);
  }
}

function formatPptxAutoNum(type: string, value: number): string {
  const t = (type || 'arabicPeriod').trim();
  switch (t) {
    case 'arabicPeriod':
    case 'arabicDbPeriod':
      return `${value}.`;
    case 'arabicParenR':
      return `${value})`;
    case 'arabicParenBoth':
      return `(${value})`;
    case 'arabicPlain':
    case 'arabicDbPlain':
      return `${value}`;
    case 'arabic1Minus':
    case 'arabic2Minus':
      return `${value}-`;
    case 'alphaLcPeriod':
      return `${toWordAlpha(value, false)}.`;
    case 'alphaLcParenR':
      return `${toWordAlpha(value, false)})`;
    case 'alphaLcParenBoth':
      return `(${toWordAlpha(value, false)})`;
    case 'alphaUcPeriod':
      return `${toWordAlpha(value, true)}.`;
    case 'alphaUcParenR':
      return `${toWordAlpha(value, true)})`;
    case 'alphaUcParenBoth':
      return `(${toWordAlpha(value, true)})`;
    case 'romanLcPeriod':
      return `${toRomanNumeral(value).toLowerCase()}.`;
    case 'romanLcParenR':
      return `${toRomanNumeral(value).toLowerCase()})`;
    case 'romanLcParenBoth':
      return `(${toRomanNumeral(value).toLowerCase()})`;
    case 'romanUcPeriod':
      return `${toRomanNumeral(value)}.`;
    case 'romanUcParenR':
      return `${toRomanNumeral(value)})`;
    case 'romanUcParenBoth':
      return `(${toRomanNumeral(value)})`;
    case 'circleNumWdBlackPlain':
      return toCircledNumber(value, true);
    case 'circleNumDbPlain':
    case 'circleNumWdWhitePlain':
      return toCircledNumber(value, false);
    default:
      return `${value}.`;
  }
}

// ==================== DOCX PARSER ====================

interface DocxLevelDef {
  ilvl: number;
  start: number;
  numFmt: string;
  lvlText: string;
  lvlRestart: number | null; // null = default (restarts on any parent level), 0 = never restart, 1..9 = 1-based level
  isLgl: boolean;
  font: string;
  pStyle?: string;
}

interface DocxNumOverride {
  startOverride?: number;
  lvl?: DocxLevelDef;
}

interface DocxNumDef {
  numId: string;
  abstractNumId: string;
  overrides: Map<number, DocxNumOverride>;
}

interface DocxStyleInfo {
  styleId: string;
  name: string;
  basedOn?: string;
  numId?: string;
  ilvl?: number;
}

function parseDocxLevelElement(lvlEl: Element): DocxLevelDef {
  const ilvl = Math.min(8, Math.max(0, Number(getAttrByLocalName(lvlEl, 'ilvl')) || 0));
  const startEl = getFirstDirectChild(lvlEl, 'start');
  const startRaw = startEl ? getAttrByLocalName(startEl, 'val') : '';
  const start = startRaw !== '' && Number.isFinite(Number(startRaw)) ? Number(startRaw) : 1;

  const numFmtEl = getFirstDirectChild(lvlEl, 'numFmt');
  const numFmt = getAttrByLocalName(numFmtEl, 'val') || 'decimal';

  const lvlTextEl = getFirstDirectChild(lvlEl, 'lvlText');
  const lvlText = lvlTextEl ? getAttrByLocalName(lvlTextEl, 'val') : '';

  const lvlRestartEl = getFirstDirectChild(lvlEl, 'lvlRestart');
  const lvlRestartRaw = lvlRestartEl ? getAttrByLocalName(lvlRestartEl, 'val') : '';
  const lvlRestart =
    lvlRestartRaw !== '' && Number.isFinite(Number(lvlRestartRaw)) ? Number(lvlRestartRaw) : null;

  const isLglEl = getFirstDirectChild(lvlEl, 'isLgl');
  const isLgl = Boolean(
    isLglEl &&
      getAttrByLocalName(isLglEl, 'val') !== '0' &&
      getAttrByLocalName(isLglEl, 'val') !== 'false',
  );

  const pStyleEl = getFirstDirectChild(lvlEl, 'pStyle');
  const pStyle = getAttrByLocalName(pStyleEl, 'val') || undefined;

  let font = '';
  const rPr = getFirstDirectChild(lvlEl, 'rPr');
  if (rPr) {
    const rFonts = getFirstDirectChild(rPr, 'rFonts');
    if (rFonts) {
      font =
        getAttrByLocalName(rFonts, 'hAnsi') ||
        getAttrByLocalName(rFonts, 'ascii') ||
        getAttrByLocalName(rFonts, 'cs') ||
        getAttrByLocalName(rFonts, 'eastAsia') ||
        '';
    }
  }

  return { ilvl, start, numFmt, lvlText, lvlRestart, isLgl, font, pStyle };
}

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

  // 1. Load relationships for inline images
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

  // 2. Load styles.xml for paragraph style inheritance & style-bound numbering
  const rawStylesMap = new Map<string, DocxStyleInfo>();
  const numberingStyleToNumId = new Map<string, string>();
  const stylesEntry = zip.file('word/styles.xml');
  if (stylesEntry) {
    try {
      const stylesText = await stylesEntry.async('text');
      const stylesDoc = new DOMParser().parseFromString(stylesText, 'application/xml');
      for (const styleEl of getElementsByLocalName(stylesDoc, 'style')) {
        const styleId = getAttrByLocalName(styleEl, 'styleId');
        if (!styleId) continue;
        const styleType = getAttrByLocalName(styleEl, 'type').toLowerCase();
        const nameEl = getFirstDirectChild(styleEl, 'name');
        const name = getAttrByLocalName(nameEl, 'val') || styleId;
        const basedOnEl = getFirstDirectChild(styleEl, 'basedOn');
        const basedOn = getAttrByLocalName(basedOnEl, 'val') || undefined;
        const pPr = getFirstDirectChild(styleEl, 'pPr');
        const numPr = pPr ? getFirstDirectChild(pPr, 'numPr') : null;
        const numIdEl = numPr ? getFirstDirectChild(numPr, 'numId') : null;
        const ilvlEl = numPr ? getFirstDirectChild(numPr, 'ilvl') : null;
        const numId = numIdEl ? getAttrByLocalName(numIdEl, 'val') : undefined;
        const ilvlRaw = ilvlEl ? getAttrByLocalName(ilvlEl, 'val') : '';
        const ilvl =
          ilvlRaw !== '' && Number.isFinite(Number(ilvlRaw))
            ? Math.min(8, Math.max(0, Number(ilvlRaw)))
            : undefined;

        if (styleType === 'numbering' && numId) {
          numberingStyleToNumId.set(styleId, numId);
        }
        rawStylesMap.set(styleId, { styleId, name, basedOn, numId, ilvl });
      }
    } catch {
      // Non-fatal
    }
  }

  // 3. Load numbering.xml for exact list definitions (numbers, letters, roman, bullets, custom icons)
  const abstractNums = new Map<string, Map<number, DocxLevelDef>>();
  const abstractNumStyleLinks = new Map<string, string>();
  const nums = new Map<string, DocxNumDef>();
  const styleLinkedNumbering = new Map<string, { numId: string; ilvl: number }>();

  const numberingEntry = zip.file('word/numbering.xml');
  if (numberingEntry) {
    try {
      const numText = await numberingEntry.async('text');
      const numDoc = new DOMParser().parseFromString(numText, 'application/xml');
      const rootEl = numDoc.documentElement;
      if (rootEl) {
        for (const absEl of getDirectChildrenByLocalName(rootEl, 'abstractNum')) {
          const absId = getAttrByLocalName(absEl, 'abstractNumId');
          if (!absId) continue;
          const styleLinkEl = getFirstDirectChild(absEl, 'numStyleLink');
          if (styleLinkEl) {
            const linkedStyle = getAttrByLocalName(styleLinkEl, 'val');
            if (linkedStyle) abstractNumStyleLinks.set(absId, linkedStyle);
          }
          const levels = new Map<number, DocxLevelDef>();
          for (const lvlEl of getDirectChildrenByLocalName(absEl, 'lvl')) {
            const parsedLvl = parseDocxLevelElement(lvlEl);
            levels.set(parsedLvl.ilvl, parsedLvl);
          }
          abstractNums.set(absId, levels);
        }

        for (const numEl of getDirectChildrenByLocalName(rootEl, 'num')) {
          const numId = getAttrByLocalName(numEl, 'numId');
          const absIdEl = getFirstDirectChild(numEl, 'abstractNumId');
          const abstractNumId = getAttrByLocalName(absIdEl, 'val');
          if (!numId || !abstractNumId) continue;

          const overrides = new Map<number, DocxNumOverride>();
          for (const ovEl of getDirectChildrenByLocalName(numEl, 'lvlOverride')) {
            const ilvl = Math.min(8, Math.max(0, Number(getAttrByLocalName(ovEl, 'ilvl')) || 0));
            const startOvEl = getFirstDirectChild(ovEl, 'startOverride');
            const startOvRaw = startOvEl ? getAttrByLocalName(startOvEl, 'val') : '';
            const startOverride =
              startOvRaw !== '' && Number.isFinite(Number(startOvRaw))
                ? Number(startOvRaw)
                : undefined;
            const nestedLvlEl = getFirstDirectChild(ovEl, 'lvl');
            const lvl = nestedLvlEl ? parseDocxLevelElement(nestedLvlEl) : undefined;
            overrides.set(ilvl, { startOverride, lvl });
          }

          nums.set(numId, { numId, abstractNumId, overrides });

          // Map any <w:pStyle> inside this abstractNum's levels back to (numId, ilvl)
          const absLevels = abstractNums.get(abstractNumId);
          if (absLevels) {
            absLevels.forEach((lvlDef) => {
              if (lvlDef.pStyle && !styleLinkedNumbering.has(lvlDef.pStyle)) {
                styleLinkedNumbering.set(lvlDef.pStyle, { numId, ilvl: lvlDef.ilvl });
              }
            });
          }
        }
      }
    } catch {
      // Non-fatal: fallback to heuristic bullets
    }
  }

  // Helper to resolve inherited style properties (name + numbering)
  const resolveStyleInfo = (
    styleId: string,
  ): { name: string; numId?: string; ilvl?: number } => {
    let curId: string | undefined = styleId;
    let resolvedNumId: string | undefined;
    let resolvedIlvl: number | undefined;
    const primaryName = rawStylesMap.get(styleId)?.name || styleId;
    const visited = new Set<string>();

    while (curId && !visited.has(curId)) {
      visited.add(curId);
      const info = rawStylesMap.get(curId);
      if (info) {
        if (resolvedNumId === undefined && info.numId !== undefined) {
          resolvedNumId = info.numId;
        }
        if (resolvedIlvl === undefined && info.ilvl !== undefined) {
          resolvedIlvl = info.ilvl;
        }
      }
      const linked = styleLinkedNumbering.get(curId);
      if (linked) {
        if (resolvedNumId === undefined) resolvedNumId = linked.numId;
        if (resolvedIlvl === undefined) resolvedIlvl = linked.ilvl;
      }
      curId = info?.basedOn;
    }

    return { name: primaryName, numId: resolvedNumId, ilvl: resolvedIlvl };
  };

  // Resolve effective DocxLevelDef for a given (numId, ilvl)
  const getDocxLevelDef = (numId: string, ilvl: number): DocxLevelDef | null => {
    const numDef = nums.get(numId);
    if (!numDef) return null;
    const override = numDef.overrides.get(ilvl);
    if (override?.lvl) return override.lvl;

    let absLevels = abstractNums.get(numDef.abstractNumId);
    if ((!absLevels || absLevels.size === 0) && abstractNumStyleLinks.has(numDef.abstractNumId)) {
      const linkedStyle = abstractNumStyleLinks.get(numDef.abstractNumId)!;
      const linkedNumId = numberingStyleToNumId.get(linkedStyle);
      const linkedNumDef = linkedNumId ? nums.get(linkedNumId) : undefined;
      if (linkedNumDef) {
        absLevels = abstractNums.get(linkedNumDef.abstractNumId);
      }
    }

    const base = absLevels?.get(ilvl) || null;
    if (!base) return null;
    if (override?.startOverride !== undefined) {
      return { ...base, start: override.startOverride };
    }
    return base;
  };

  // Running list counter state per numId (levels 0..8; NaN = not started yet)
  const countersByNumId = new Map<string, number[]>();

  const resolveParagraphListMarker = (
    pPr: Element | null,
    styleId: string,
  ): { isListItem: boolean; listMarker?: string; listMarkerType?: ListMarkerType; listDepth: number } => {
    const numPr = pPr ? getFirstDirectChild(pPr, 'numPr') : null;
    const directNumIdEl = numPr ? getFirstDirectChild(numPr, 'numId') : null;
    const directIlvlEl = numPr ? getFirstDirectChild(numPr, 'ilvl') : null;
    const directNumId = directNumIdEl ? getAttrByLocalName(directNumIdEl, 'val') : undefined;
    const directIlvlRaw = directIlvlEl ? getAttrByLocalName(directIlvlEl, 'val') : '';
    const directIlvl =
      directIlvlRaw !== '' && Number.isFinite(Number(directIlvlRaw))
        ? Math.min(8, Math.max(0, Number(directIlvlRaw)))
        : undefined;

    // numId="0" explicitly disables inherited numbering in Word
    if (directNumId === '0') {
      return { isListItem: false, listDepth: 0 };
    }

    const styleInfo = styleId ? resolveStyleInfo(styleId) : { name: '' };
    const effectiveNumId = directNumId ?? styleInfo.numId;
    if (!effectiveNumId || effectiveNumId === '0') {
      if (numPr) {
        const depth = directIlvl ?? 0;
        return {
          isListItem: true,
          listMarker: getDefaultBulletForDepth(depth),
          listMarkerType: 'bullet',
          listDepth: depth,
        };
      }
      return { isListItem: false, listDepth: 0 };
    }

    const ilvl = directIlvl ?? styleInfo.ilvl ?? 0;
    const levelDef = getDocxLevelDef(effectiveNumId, ilvl);

    if (!levelDef) {
      return {
        isListItem: true,
        listMarker: getDefaultBulletForDepth(ilvl),
        listMarkerType: 'bullet',
        listDepth: ilvl,
      };
    }

    if (levelDef.numFmt === 'none') {
      return {
        isListItem: true,
        listMarker: '',
        listMarkerType: 'none',
        listDepth: ilvl,
      };
    }

    if (levelDef.numFmt === 'bullet') {
      const marker = normalizeBulletChar(levelDef.lvlText, levelDef.font, ilvl);
      return {
        isListItem: true,
        listMarker: marker,
        listMarkerType: 'bullet',
        listDepth: ilvl,
      };
    }

    // Ordered list: update counter state for this numId
    let counters = countersByNumId.get(effectiveNumId);
    if (!counters) {
      counters = Array.from({ length: 9 }, () => Number.NaN);
      countersByNumId.set(effectiveNumId, counters);
    }

    if (Number.isNaN(counters[ilvl])) {
      counters[ilvl] = levelDef.start;
    } else {
      counters[ilvl] += 1;
    }

    // Reset deeper levels according to each deeper level's lvlRestart rule
    for (let d = ilvl + 1; d < 9; d += 1) {
      const deeperDef = getDocxLevelDef(effectiveNumId, d);
      const restartRule = deeperDef?.lvlRestart;
      if (restartRule === 0) continue; // never restart
      const threshold = restartRule !== null && restartRule !== undefined ? restartRule - 1 : d - 1;
      if (ilvl <= threshold) {
        counters[d] = Number.NaN;
      }
    }

    // Ensure ancestor levels referenced by lvlText are initialized to their start value
    const template = levelDef.lvlText || `%${ilvl + 1}.`;
    const marker = template.replace(/%([1-9])/g, (_, digitStr: string) => {
      const refIdx = Number(digitStr) - 1;
      const refDef = getDocxLevelDef(effectiveNumId, refIdx);
      if (Number.isNaN(counters![refIdx])) {
        counters![refIdx] = refDef?.start ?? 1;
      }
      const refFmt = levelDef.isLgl ? 'decimal' : refDef?.numFmt || 'decimal';
      return formatCounterValue(counters![refIdx], refFmt);
    });

    return {
      isListItem: true,
      listMarker: marker.trim() || `${counters[ilvl]}.`,
      listMarkerType: 'ordered',
      listDepth: ilvl,
    };
  };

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
            } else if (part.localName === 'sym') {
              const symFont = getAttrByLocalName(part, 'font');
              const symCharHex = getAttrByLocalName(part, 'char');
              if (symCharHex) {
                const code = parseInt(symCharHex, 16);
                if (Number.isFinite(code)) {
                  const mapped = normalizeBulletChar(String.fromCharCode(code), symFont);
                  runs.push({ text: mapped, ...nextStyle });
                }
              }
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
        } else if (tag === 'hyperlink' || tag === 'ins' || tag === 'smartTag' || tag === 'sdt' || tag === 'sdtContent') {
          walkInline(child, style);
        }
      }
    };

    walkInline(pEl, {});
    return { runs, embedIds };
  };

  const processBlockContainer = async (container: Element) => {
    for (let i = 0; i < container.children.length; i += 1) {
      const child = container.children[i];
      if (child.localName === 'sdt') {
        const sdtContent = getFirstDirectChild(child, 'sdtContent');
        if (sdtContent) await processBlockContainer(sdtContent);
        continue;
      }

      if (child.localName === 'p') {
        const pPr = getFirstDirectChild(child, 'pPr');
        const pStyleEl = pPr ? getFirstDirectChild(pPr, 'pStyle') : null;
        const styleId = getAttrByLocalName(pStyleEl, 'val');
        const resolvedStyleName = styleId ? resolveStyleInfo(styleId).name : '';
        const styleVal = (resolvedStyleName || styleId).toLowerCase();

        const jcEl = pPr ? getFirstDirectChild(pPr, 'jc') : null;
        const jcVal = getAttrByLocalName(jcEl, 'val').toLowerCase();
        const align: 'left' | 'center' | 'right' | 'justify' =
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
          const listInfo = resolveParagraphListMarker(pPr, styleId);
          if (styleVal === 'title' || styleVal === 'heading1' || styleVal === 'heading 1') {
            blocks.push({
              type: 'heading',
              level: 1,
              runs,
              listMarker: listInfo.listMarker,
              listMarkerType: listInfo.listMarkerType,
              listDepth: listInfo.listDepth,
              align,
            });
          } else if (styleVal === 'subtitle' || styleVal === 'heading2' || styleVal === 'heading 2') {
            blocks.push({
              type: 'heading',
              level: 2,
              runs,
              listMarker: listInfo.listMarker,
              listMarkerType: listInfo.listMarkerType,
              listDepth: listInfo.listDepth,
              align,
            });
          } else if (styleVal.startsWith('heading') || styleVal.startsWith('judul')) {
            blocks.push({
              type: 'heading',
              level: 3,
              runs,
              listMarker: listInfo.listMarker,
              listMarkerType: listInfo.listMarkerType,
              listDepth: listInfo.listDepth,
              align,
            });
          } else {
            blocks.push({
              type: 'paragraph',
              runs,
              isListItem: listInfo.isListItem,
              listMarker: listInfo.listMarker,
              listMarkerType: listInfo.listMarkerType,
              listDepth: listInfo.listDepth,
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
              .map((p) => {
                const lineText = getElementsByLocalName(p, 't')
                  .map((t) => t.textContent || '')
                  .join('')
                  .trim();
                if (!lineText) return '';
                const pPr = getFirstDirectChild(p, 'pPr');
                const pStyleEl = pPr ? getFirstDirectChild(pPr, 'pStyle') : null;
                const styleId = getAttrByLocalName(pStyleEl, 'val');
                const listInfo = resolveParagraphListMarker(pPr, styleId);
                if (listInfo.isListItem) {
                  const indent = '  '.repeat(Math.min(4, listInfo.listDepth));
                  return listInfo.listMarker
                    ? `${indent}${listInfo.listMarker} ${lineText}`
                    : `${indent}${lineText}`;
                }
                return lineText;
              })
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
  };

  await processBlockContainer(body);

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

interface PptxBulletSpec {
  mode: 'none' | 'bullet' | 'autoNum';
  char?: string;
  font?: string;
  autoNumType?: string;
  startAt?: number;
}

function parsePptxBulletSpecFromPPr(pPr: Element | null): PptxBulletSpec | null {
  if (!pPr) return null;
  if (getFirstDirectChild(pPr, 'buNone')) {
    return { mode: 'none' };
  }
  const buAutoNum = getFirstDirectChild(pPr, 'buAutoNum');
  if (buAutoNum) {
    const type = buAutoNum.getAttribute('type') || 'arabicPeriod';
    const startAtRaw = buAutoNum.getAttribute('startAt');
    const startAt =
      startAtRaw !== null && startAtRaw !== '' && Number.isFinite(Number(startAtRaw))
        ? Number(startAtRaw)
        : 1;
    return { mode: 'autoNum', autoNumType: type, startAt };
  }
  const buChar = getFirstDirectChild(pPr, 'buChar');
  if (buChar) {
    const ch = buChar.getAttribute('char') || '•';
    const buFont = getFirstDirectChild(pPr, 'buFont');
    const typeface = buFont?.getAttribute('typeface') || '';
    return { mode: 'bullet', char: ch, font: typeface };
  }
  if (getFirstDirectChild(pPr, 'buBlip')) {
    return { mode: 'bullet', char: '•' };
  }
  return null;
}

function extractPptxParagraphRuns(pEl: Element): DocTextRun[] {
  const runs: DocTextRun[] = [];
  for (let i = 0; i < pEl.children.length; i += 1) {
    const child = pEl.children[i];
    if (child.localName === 'r' || child.localName === 'fld') {
      const rPr = getFirstDirectChild(child, 'rPr');
      const bold = rPr?.getAttribute('b') === '1' || rPr?.getAttribute('b') === 'true';
      const italic = rPr?.getAttribute('i') === '1' || rPr?.getAttribute('i') === 'true';
      const uVal = rPr?.getAttribute('u');
      const underline = Boolean(uVal && uVal !== 'none');
      const tEl = getFirstDirectChild(child, 't');
      const text = tEl?.textContent || '';
      if (text) {
        runs.push({ text, bold, italic, underline });
      }
    } else if (child.localName === 'br') {
      runs.push({ text: '\n' });
    }
  }
  return runs;
}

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
    const items: PresentationSlideItem[] = [];
    const tables: string[][][] = [];
    const images: string[] = [];

    // Extract shapes
    for (const sp of getElementsByLocalName(xmlDoc, 'sp')) {
      const ph = getElementsByLocalName(sp, 'ph')[0];
      const phType = ph ? (ph.getAttribute('type') || '').toLowerCase() : '';
      const isTitleShape = phType === 'title' || phType === 'ctrtitle';
      const isBodyPlaceholder =
        Boolean(ph) &&
        !isTitleShape &&
        phType !== 'subtitle' &&
        phType !== 'sldnum' &&
        phType !== 'dt' &&
        phType !== 'ftr';

      const txBody = getElementsByLocalName(sp, 'txBody')[0];
      if (!txBody) continue;

      // Read shape-level <a:lstStyle> defaults (lvl1pPr..lvl9pPr)
      const lstStyleEl = getFirstDirectChild(txBody, 'lstStyle');
      const levelDefaults = new Map<number, PptxBulletSpec>();
      if (lstStyleEl) {
        for (let lv = 0; lv < 9; lv += 1) {
          const lvEl = getFirstDirectChild(lstStyleEl, `lvl${lv + 1}pPr`);
          const spec = parsePptxBulletSpecFromPPr(lvEl);
          if (spec) levelDefaults.set(lv, spec);
        }
      }

      const shapeItems: PresentationSlideItem[] = [];
      const autoCounters = new Map<number, { count: number; type: string }>();

      for (const p of getDirectChildrenByLocalName(txBody, 'p')) {
        const runs = extractPptxParagraphRuns(p);
        const plain = runs.map((r) => r.text).join('').trim();
        if (!plain) continue;

        const pPr = getFirstDirectChild(p, 'pPr');
        const lvl = Math.min(8, Math.max(0, Number(pPr?.getAttribute('lvl')) || 0));
        const algn = (pPr?.getAttribute('algn') || '').toLowerCase();
        const align: 'left' | 'center' | 'right' | 'justify' =
          algn === 'ctr'
            ? 'center'
            : algn === 'r'
              ? 'right'
              : algn === 'just' || algn === 'dist'
                ? 'justify'
                : 'left';

        const explicitSpec = parsePptxBulletSpecFromPPr(pPr);
        const effectiveSpec: PptxBulletSpec | null =
          explicitSpec ||
          levelDefaults.get(lvl) ||
          (isBodyPlaceholder || lvl > 0 ? { mode: 'bullet', char: getDefaultBulletForDepth(lvl) } : null);

        if (!effectiveSpec || effectiveSpec.mode === 'none') {
          // Reset auto-number counters for this and deeper levels when a non-numbered paragraph interrupts
          for (let d = lvl; d < 9; d += 1) autoCounters.delete(d);
          shapeItems.push({
            runs,
            listMarker: undefined,
            listMarkerType: undefined,
            listDepth: lvl,
            align,
          });
        } else if (effectiveSpec.mode === 'autoNum') {
          const numType = effectiveSpec.autoNumType || 'arabicPeriod';
          const prev = autoCounters.get(lvl);
          let nextVal: number;
          if (!prev || prev.type !== numType) {
            nextVal = effectiveSpec.startAt ?? 1;
          } else {
            nextVal = prev.count + 1;
          }
          autoCounters.set(lvl, { count: nextVal, type: numType });
          for (let d = lvl + 1; d < 9; d += 1) autoCounters.delete(d);

          shapeItems.push({
            runs,
            listMarker: formatPptxAutoNum(numType, nextVal),
            listMarkerType: 'ordered',
            listDepth: lvl,
            align,
          });
        } else {
          for (let d = lvl; d < 9; d += 1) autoCounters.delete(d);
          const marker = normalizeBulletChar(effectiveSpec.char || '', effectiveSpec.font, lvl);
          shapeItems.push({
            runs,
            listMarker: marker,
            listMarkerType: 'bullet',
            listDepth: lvl,
            align,
          });
        }
      }

      if (shapeItems.length === 0) continue;
      if (isTitleShape && !title) {
        title = shapeItems
          .map((item) => item.runs.map((r) => r.text).join('').trim())
          .filter(Boolean)
          .join(' ');
      } else {
        items.push(...shapeItems);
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

    if (!title && items.length > 0 && !items[0].listMarker) {
      const first = items.shift();
      if (first) {
        title = first.runs.map((r) => r.text).join('').trim();
      }
    }

    slides.push({
      index: idx + 1,
      title: title || `Slide ${idx + 1}`,
      items,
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

interface OdfListLevelDef {
  kind: 'number' | 'bullet';
  numFormat?: string;
  numPrefix?: string;
  numSuffix?: string;
  startValue: number;
  displayLevels: number;
  bulletChar?: string;
  fontName?: string;
}

type OdfListStyleMap = Map<string, Map<number, OdfListLevelDef>>;

function collectOdfListStyles(docs: Document[]): OdfListStyleMap {
  const styles: OdfListStyleMap = new Map();
  for (const doc of docs) {
    for (const listStyleEl of getElementsByLocalName(doc, 'list-style')) {
      const name = getAttrByLocalName(listStyleEl, 'name');
      if (!name) continue;
      const levelMap = new Map<number, OdfListLevelDef>();
      for (let i = 0; i < listStyleEl.children.length; i += 1) {
        const ch = listStyleEl.children[i];
        const levelNum = Math.max(1, Number(getAttrByLocalName(ch, 'level')) || 1);
        if (ch.localName === 'list-level-style-number') {
          const numFormat = getAttrByLocalName(ch, 'num-format') || '1';
          const numPrefix = getAttrByLocalName(ch, 'num-prefix') || '';
          const numSuffix = getAttrByLocalName(ch, 'num-suffix') || '';
          const startRaw = getAttrByLocalName(ch, 'start-value');
          const startValue = startRaw && Number.isFinite(Number(startRaw)) ? Number(startRaw) : 1;
          const displayRaw = getAttrByLocalName(ch, 'display-levels');
          const displayLevels =
            displayRaw && Number.isFinite(Number(displayRaw)) ? Math.max(1, Number(displayRaw)) : 1;
          levelMap.set(levelNum, {
            kind: 'number',
            numFormat,
            numPrefix,
            numSuffix,
            startValue,
            displayLevels,
          });
        } else if (ch.localName === 'list-level-style-bullet') {
          const bulletChar = getAttrByLocalName(ch, 'bullet-char') || getDefaultBulletForDepth(levelNum - 1);
          const textProps = getFirstDirectChild(ch, 'text-properties');
          const fontName = textProps
            ? getAttrByLocalName(textProps, 'font-name') || getAttrByLocalName(textProps, 'font-family')
            : '';
          levelMap.set(levelNum, {
            kind: 'bullet',
            startValue: 1,
            displayLevels: 1,
            bulletChar,
            fontName,
          });
        } else if (ch.localName === 'list-level-style-image') {
          levelMap.set(levelNum, {
            kind: 'bullet',
            startValue: 1,
            displayLevels: 1,
            bulletChar: getDefaultBulletForDepth(levelNum - 1),
          });
        }
      }
      if (levelMap.size > 0) {
        styles.set(name, levelMap);
      }
    }
  }
  return styles;
}

function formatOdfMarker(
  levelMap: Map<number, OdfListLevelDef> | undefined,
  depth: number,
  counters: number[],
): { listMarker: string; listMarkerType: ListMarkerType } {
  const odfLevel = depth + 1;
  const def = levelMap?.get(odfLevel);
  if (!def) {
    return {
      listMarker: getDefaultBulletForDepth(depth),
      listMarkerType: 'bullet',
    };
  }
  if (def.kind === 'bullet') {
    return {
      listMarker: normalizeBulletChar(def.bulletChar || '', def.fontName, depth),
      listMarkerType: 'bullet',
    };
  }
  if (!def.numFormat) {
    return { listMarker: '', listMarkerType: 'none' };
  }
  const startDepth = Math.max(0, depth - (def.displayLevels - 1));
  const parts: string[] = [];
  for (let d = startDepth; d <= depth; d += 1) {
    const dDef = levelMap?.get(d + 1);
    const val = Number.isNaN(counters[d]) ? dDef?.startValue ?? 1 : counters[d];
    parts.push(formatCounterValue(val, dDef?.numFormat || def.numFormat || '1'));
  }
  const marker = `${def.numPrefix || ''}${parts.join('.')}${def.numSuffix || ''}`.trim();
  return {
    listMarker: marker || `${counters[depth]}.`,
    listMarkerType: 'ordered',
  };
}

async function parseOdtBlob(blob: Blob): Promise<ParsedPreviewContent> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const contentEntry = zip.file('content.xml');
  if (!contentEntry) {
    return { kind: 'unsupported', reason: 'Konten ODT tidak ditemukan.', ownedUrls: [] };
  }
  const xmlDoc = new DOMParser().parseFromString(await contentEntry.async('text'), 'application/xml');
  const styleDocs: Document[] = [xmlDoc];
  const stylesEntry = zip.file('styles.xml');
  if (stylesEntry) {
    try {
      styleDocs.push(new DOMParser().parseFromString(await stylesEntry.async('text'), 'application/xml'));
    } catch {
      // Non-fatal
    }
  }
  const listStyles = collectOdfListStyles(styleDocs);

  const textBody = getElementsByLocalName(xmlDoc, 'text')[0];
  const blocks: WordPreviewBlock[] = [];
  const lastCountersByStyle = new Map<string, number[]>();

  const walkOdtList = (listEl: Element, depth: number, inheritedStyle: string, counters: number[]) => {
    const ownStyle = getAttrByLocalName(listEl, 'style-name') || inheritedStyle;
    const continueNum = getAttrByLocalName(listEl, 'continue-numbering') === 'true';
    const levelMap = listStyles.get(ownStyle);
    const activeCounters =
      depth === 0
        ? continueNum && lastCountersByStyle.has(ownStyle)
          ? [...lastCountersByStyle.get(ownStyle)!]
          : Array.from({ length: 9 }, () => Number.NaN)
        : counters;

    const def = levelMap?.get(depth + 1);
    if (depth > 0) {
      activeCounters[depth] = Number.NaN;
    }

    for (let i = 0; i < listEl.children.length; i += 1) {
      const item = listEl.children[i];
      if (item.localName !== 'list-item' && item.localName !== 'list-header') continue;
      const isHeader = item.localName === 'list-header';

      if (!isHeader) {
        const overrideStartRaw = getAttrByLocalName(item, 'start-value');
        if (overrideStartRaw && Number.isFinite(Number(overrideStartRaw))) {
          activeCounters[depth] = Number(overrideStartRaw);
        } else if (Number.isNaN(activeCounters[depth])) {
          activeCounters[depth] = def?.startValue ?? 1;
        } else {
          activeCounters[depth] += 1;
        }
        for (let d = depth + 1; d < 9; d += 1) activeCounters[d] = Number.NaN;
      }

      let renderedFirstPara = false;
      for (let j = 0; j < item.children.length; j += 1) {
        const sub = item.children[j];
        if (sub.localName === 'p' || sub.localName === 'h') {
          const txt = (sub.textContent || '').trim();
          if (!txt) continue;
          if (!renderedFirstPara && !isHeader) {
            renderedFirstPara = true;
            const { listMarker, listMarkerType } = formatOdfMarker(levelMap, depth, activeCounters);
            blocks.push({
              type: 'paragraph',
              runs: [{ text: txt, bold: sub.localName === 'h' }],
              isListItem: true,
              listMarker,
              listMarkerType,
              listDepth: Math.min(8, depth),
            });
          } else {
            blocks.push({
              type: 'paragraph',
              runs: [{ text: txt, bold: sub.localName === 'h' }],
              isListItem: true,
              listMarker: '',
              listMarkerType: 'none',
              listDepth: Math.min(8, depth),
            });
          }
        } else if (sub.localName === 'list') {
          walkOdtList(sub, Math.min(8, depth + 1), ownStyle, activeCounters);
        }
      }
    }

    if (depth === 0 && ownStyle) {
      lastCountersByStyle.set(ownStyle, [...activeCounters]);
    }
  };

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
        walkOdtList(child, 0, '', Array.from({ length: 9 }, () => Number.NaN));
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
  const styleDocs: Document[] = [xmlDoc];
  const stylesEntry = zip.file('styles.xml');
  if (stylesEntry) {
    try {
      styleDocs.push(new DOMParser().parseFromString(await stylesEntry.async('text'), 'application/xml'));
    } catch {
      // Non-fatal
    }
  }
  const listStyles = collectOdfListStyles(styleDocs);

  const pages = getElementsByLocalName(xmlDoc, 'page');
  const slides: PresentationSlidePreview[] = pages.map((page, idx) => {
    const items: PresentationSlideItem[] = [];

    const walkOdpList = (listEl: Element, depth: number, inheritedStyle: string, counters: number[]) => {
      const ownStyle = getAttrByLocalName(listEl, 'style-name') || inheritedStyle;
      const levelMap = listStyles.get(ownStyle);
      const def = levelMap?.get(depth + 1);
      counters[depth] = Number.NaN;

      for (let i = 0; i < listEl.children.length; i += 1) {
        const item = listEl.children[i];
        if (item.localName !== 'list-item' && item.localName !== 'list-header') continue;
        const isHeader = item.localName === 'list-header';
        if (!isHeader) {
          counters[depth] = Number.isNaN(counters[depth]) ? def?.startValue ?? 1 : counters[depth] + 1;
          for (let d = depth + 1; d < 9; d += 1) counters[d] = Number.NaN;
        }
        let first = true;
        for (let j = 0; j < item.children.length; j += 1) {
          const sub = item.children[j];
          if (sub.localName === 'p' || sub.localName === 'h') {
            const txt = (sub.textContent || '').trim();
            if (!txt) continue;
            if (first && !isHeader) {
              first = false;
              const { listMarker, listMarkerType } = formatOdfMarker(levelMap, depth, counters);
              items.push({
                runs: [{ text: txt }],
                listMarker,
                listMarkerType,
                listDepth: Math.min(8, depth),
              });
            } else {
              items.push({
                runs: [{ text: txt }],
                listMarker: '',
                listMarkerType: 'none',
                listDepth: Math.min(8, depth),
              });
            }
          } else if (sub.localName === 'list') {
            walkOdpList(sub, Math.min(8, depth + 1), ownStyle, counters);
          }
        }
      }
    };

    for (const textBox of getElementsByLocalName(page, 'text-box')) {
      for (let i = 0; i < textBox.children.length; i += 1) {
        const child = textBox.children[i];
        if (child.localName === 'p' || child.localName === 'h') {
          const txt = (child.textContent || '').trim();
          if (txt) items.push({ runs: [{ text: txt }] });
        } else if (child.localName === 'list') {
          walkOdpList(child, 0, '', Array.from({ length: 9 }, () => Number.NaN));
        }
      }
    }

    let title = '';
    if (items.length > 0 && !items[0].listMarker) {
      const first = items.shift();
      if (first) title = first.runs.map((r) => r.text).join('').trim();
    }

    return {
      index: idx + 1,
      title: title || getAttrByLocalName(page, 'name') || `Slide ${idx + 1}`,
      items,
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
  cleaned = cleaned.replace(/\\bullet\b\s?/g, '•');
  cleaned = cleaned.replace(/\\endash\b\s?/g, '–');
  cleaned = cleaned.replace(/\\emdash\b\s?/g, '—');
  cleaned = cleaned.replace(/\\'([0-9a-fA-F]{2})/g, (_, hex: string) => {
    const code = parseInt(hex, 16);
    if (code === 0xb7) return '•';
    return String.fromCharCode(code);
  });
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
