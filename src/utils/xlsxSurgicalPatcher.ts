import JSZip from 'jszip';
import { CellPrimitive } from './excelFormulaEngine';

const SS_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

function colLettersToNum(letters: string): number {
  let num = 0;
  const clean = letters.toUpperCase().replace(/[^A-Z]/g, '');
  for (let i = 0; i < clean.length; i++) {
    num = num * 26 + (clean.charCodeAt(i) - 64);
  }
  return num;
}

function numToColLetters(colNum: number): string {
  let num = colNum;
  let letter = '';
  while (num > 0) {
    const mod = (num - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    num = Math.floor((num - mod) / 26);
  }
  return letter || 'A';
}

function parseCellAddress(addr: string): { col: number; row: number; colLetters: string } | null {
  const clean = addr.replace(/\$/g, '').trim().toUpperCase();
  const m = /^([A-Z]{1,3})(\d+)$/.exec(clean);
  if (!m) return null;
  return {
    colLetters: m[1],
    col: colLettersToNum(m[1]),
    row: Number(m[2]),
  };
}

function sanitizeXmlText(text: string): string {
  // Strip XML 1.0 illegal control characters (keep \t, \n, \r)
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
}

function parseXmlDocument(xmlText: string): Document {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const parseErr = doc.getElementsByTagName('parsererror');
  if (parseErr.length > 0) {
    throw new Error('Struktur XML pada template Excel tidak valid.');
  }
  return doc;
}

function serializeXmlDocument(doc: Document, originalXml: string): string {
  const serializer = new XMLSerializer();
  let serialized = serializer.serializeToString(doc);
  if (!serialized.trimStart().startsWith('<?xml')) {
    const declMatch = originalXml.match(/^\s*(<\?xml[^?]*\?>)/);
    const decl = declMatch
      ? declMatch[1]
      : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    serialized = `${decl}\n${serialized}`;
  }
  return serialized;
}

function normalizeWorkbookTarget(target: string): string {
  const trimmed = target.trim();
  if (trimmed.startsWith('/xl/')) {
    return trimmed.slice(1);
  }
  if (trimmed.startsWith('/')) {
    return trimmed.slice(1);
  }
  if (trimmed.startsWith('xl/')) {
    return trimmed;
  }
  return `xl/${trimmed.replace(/^\.\//, '')}`;
}

function getDirectChildrenByLocalName(parent: Element, localName: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (child.localName === localName) {
      out.push(child);
    }
  }
  return out;
}

function findFirstDirectChild(parent: Element, localName: string): Element | null {
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (child.localName === localName) {
      return child;
    }
  }
  return null;
}

function removeCellValueChildren(cellEl: Element) {
  const toRemove: Element[] = [];
  for (let i = 0; i < cellEl.children.length; i++) {
    const child = cellEl.children[i];
    if (child.localName === 'f' || child.localName === 'v' || child.localName === 'is') {
      toRemove.push(child);
    }
  }
  toRemove.forEach((el) => cellEl.removeChild(el));
}

function removeFormulaCachedValueChildren(cellEl: Element) {
  const toRemove: Element[] = [];
  for (let i = 0; i < cellEl.children.length; i++) {
    const child = cellEl.children[i];
    if (child.localName === 'v' || child.localName === 'is') {
      toRemove.push(child);
    }
  }
  toRemove.forEach((el) => cellEl.removeChild(el));
}

function buildMergeLookup(worksheetEl: Element): Map<string, string> {
  const map = new Map<string, string>();
  const mergeCellsEl = findFirstDirectChild(worksheetEl, 'mergeCells');
  if (!mergeCellsEl) return map;

  const mergeList = getDirectChildrenByLocalName(mergeCellsEl, 'mergeCell');
  mergeList.forEach((mc) => {
    const ref = mc.getAttribute('ref');
    if (!ref) return;
    const [startRaw, endRaw] = ref.split(':');
    const start = parseCellAddress(startRaw);
    const end = parseCellAddress(endRaw || startRaw);
    if (!start || !end) return;

    const r1 = Math.min(start.row, end.row);
    const r2 = Math.max(start.row, end.row);
    const c1 = Math.min(start.col, end.col);
    const c2 = Math.max(start.col, end.col);
    const masterAddr = `${numToColLetters(c1)}${r1}`;

    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        map.set(`${r}:${c}`, masterAddr);
      }
    }
  });

  return map;
}

function buildColumnDefaultStyleMap(worksheetEl: Element): Map<number, string> {
  const map = new Map<number, string>();
  const colsEl = findFirstDirectChild(worksheetEl, 'cols');
  if (!colsEl) return map;

  const colNodes = getDirectChildrenByLocalName(colsEl, 'col');
  colNodes.forEach((colEl) => {
    const styleAttr = colEl.getAttribute('style');
    if (!styleAttr) return;
    const min = Number(colEl.getAttribute('min') || '0');
    const max = Number(colEl.getAttribute('max') || '0');
    if (min > 0 && max >= min && max - min <= 500) {
      for (let c = min; c <= max; c++) {
        map.set(c, styleAttr);
      }
    }
  });
  return map;
}

function expandDimensionElement(
  worksheetEl: Element,
  minCol: number,
  minRow: number,
  maxCol: number,
  maxRow: number,
) {
  const dimEl = findFirstDirectChild(worksheetEl, 'dimension');
  if (!dimEl) return;
  const currentRef = dimEl.getAttribute('ref');
  if (!currentRef) return;

  const [sRaw, eRaw] = currentRef.split(':');
  const s = parseCellAddress(sRaw);
  const e = parseCellAddress(eRaw || sRaw);
  if (!s || !e) return;

  const nextMinCol = Math.min(s.col, e.col, minCol);
  const nextMinRow = Math.min(s.row, e.row, minRow);
  const nextMaxCol = Math.max(s.col, e.col, maxCol);
  const nextMaxRow = Math.max(s.row, e.row, maxRow);

  const newRef = `${numToColLetters(nextMinCol)}${nextMinRow}:${numToColLetters(nextMaxCol)}${nextMaxRow}`;
  dimEl.setAttribute('ref', newRef);
}

export interface SurgicalPatchResult {
  buffer: ArrayBuffer;
  writtenCells: number;
  touchedSheets: string[];
}

/**
 * Patches ONLY the target cell values (and updates/clears formula caches + sets fullCalcOnLoad)
 * directly inside a fresh copy of the original .xlsx ZIP archive.
 * Preserves 100% of original styles, sheetViews, freeze panes, drawings, charts, conditional
 * formatting, and OOXML structure so Microsoft Excel never prompts for Recovery or Protected-View repairs.
 */
export async function patchXlsxBufferSurgically(
  rawBuffer: ArrayBuffer,
  injectionsBySheet: Record<string, Record<string, string | number>>,
  recalculatedBySheet: Record<string, Record<string, CellPrimitive>>,
): Promise<SurgicalPatchResult> {
  // Always work on an isolated copy of the template buffer; never mutate rawBuffer
  const zip = await JSZip.loadAsync(rawBuffer.slice(0));

  const workbookXmlFile = zip.file('xl/workbook.xml');
  const workbookRelsFile = zip.file('xl/_rels/workbook.xml.rels');
  if (!workbookXmlFile || !workbookRelsFile) {
    throw new Error('Struktur workbook Excel (.xlsx) tidak lengkap.');
  }

  const workbookXmlText = await workbookXmlFile.async('string');
  const workbookDoc = parseXmlDocument(workbookXmlText);
  const workbookEl = workbookDoc.documentElement;
  const wbNs = workbookEl.namespaceURI || SS_NS;

  const workbookRelsText = await workbookRelsFile.async('string');
  const workbookRelsDoc = parseXmlDocument(workbookRelsText);
  const relById = new Map<string, string>();
  const relElements = workbookRelsDoc.getElementsByTagName('Relationship');
  for (let i = 0; i < relElements.length; i++) {
    const rel = relElements[i];
    const id = rel.getAttribute('Id');
    const target = rel.getAttribute('Target');
    if (id && target) {
      relById.set(id, normalizeWorkbookTarget(target));
    }
  }

  interface SheetMeta {
    name: string;
    sheetId: string;
    zipPath: string;
  }
  const sheetList: SheetMeta[] = [];
  const sheetsEl = findFirstDirectChild(workbookEl, 'sheets');
  if (sheetsEl) {
    getDirectChildrenByLocalName(sheetsEl, 'sheet').forEach((sheetEl) => {
      const name = sheetEl.getAttribute('name') || '';
      const sheetId = sheetEl.getAttribute('sheetId') || '';
      const rId =
        sheetEl.getAttributeNS(REL_NS, 'id') || sheetEl.getAttribute('r:id') || '';
      const zipPath = relById.get(rId);
      if (name && zipPath && zip.file(zipPath)) {
        sheetList.push({ name, sheetId, zipPath });
      }
    });
  }

  // Ensure <calcPr fullCalcOnLoad="1"/> is present in xl/workbook.xml
  let calcPrEl = findFirstDirectChild(workbookEl, 'calcPr');
  if (!calcPrEl) {
    calcPrEl = workbookDoc.createElementNS(wbNs, 'calcPr');
    calcPrEl.setAttribute('calcId', '191029');
    const extLstEl = findFirstDirectChild(workbookEl, 'extLst');
    if (extLstEl) {
      workbookEl.insertBefore(calcPrEl, extLstEl);
    } else {
      workbookEl.appendChild(calcPrEl);
    }
  }
  calcPrEl.setAttribute('fullCalcOnLoad', '1');
  if (calcPrEl.getAttribute('calcMode') === 'manual') {
    calcPrEl.removeAttribute('calcMode');
  }
  zip.file('xl/workbook.xml', serializeXmlDocument(workbookDoc, workbookXmlText));

  let writtenCells = 0;
  const touchedSheets: string[] = [];
  const overwrittenFormulaCells: { sheetId: string; addr: string }[] = [];

  for (const sheetMeta of sheetList) {
    const sheetFile = zip.file(sheetMeta.zipPath);
    if (!sheetFile) continue;

    const rawInjections = injectionsBySheet[sheetMeta.name] || {};
    const recalculatedMap = recalculatedBySheet[sheetMeta.name] || {};
    const injectionEntries = Object.entries(rawInjections);
    const hasRecalc = Object.keys(recalculatedMap).length > 0;

    if (injectionEntries.length === 0 && !hasRecalc) {
      continue;
    }

    const sheetXmlText = await sheetFile.async('string');
    const sheetDoc = parseXmlDocument(sheetXmlText);
    const worksheetEl = sheetDoc.documentElement;
    const ns = worksheetEl.namespaceURI || SS_NS;

    const sheetDataEl = findFirstDirectChild(worksheetEl, 'sheetData');
    if (!sheetDataEl) continue;

    const mergeLookup = buildMergeLookup(worksheetEl);
    const colDefaultStyles = buildColumnDefaultStyleMap(worksheetEl);

    // Index existing <row> nodes strictly by numeric row index
    const existingRows = getDirectChildrenByLocalName(sheetDataEl, 'row');
    const rowMap = new Map<number, Element>();
    existingRows.forEach((rEl) => {
      const rNum = Number(rEl.getAttribute('r') || '0');
      if (rNum > 0) rowMap.set(rNum, rEl);
    });

    const getOrCreateRow = (rowNum: number): Element => {
      const found = rowMap.get(rowNum);
      if (found) return found;

      const newRow = sheetDoc.createElementNS(ns, 'row');
      newRow.setAttribute('r', String(rowNum));

      let inserted = false;
      const currentRows = getDirectChildrenByLocalName(sheetDataEl, 'row');
      for (const existing of currentRows) {
        const existingNum = Number(existing.getAttribute('r') || '0');
        if (existingNum > rowNum) {
          sheetDataEl.insertBefore(newRow, existing);
          inserted = true;
          break;
        }
      }
      if (!inserted) {
        sheetDataEl.appendChild(newRow);
      }
      rowMap.set(rowNum, newRow);
      return newRow;
    };

    const getOrCreateCell = (
      rowEl: Element,
      colNum: number,
      addr: string,
    ): { cellEl: Element; isNew: boolean } => {
      const existingCells = getDirectChildrenByLocalName(rowEl, 'c');
      for (const cEl of existingCells) {
        const cRef = (cEl.getAttribute('r') || '').toUpperCase();
        if (cRef === addr) {
          return { cellEl: cEl, isNew: false };
        }
        const parsed = parseCellAddress(cRef);
        if (parsed && parsed.col > colNum) {
          const newCell = sheetDoc.createElementNS(ns, 'c');
          newCell.setAttribute('r', addr);
          rowEl.insertBefore(newCell, cEl);
          return { cellEl: newCell, isNew: true };
        }
      }
      const newCell = sheetDoc.createElementNS(ns, 'c');
      newCell.setAttribute('r', addr);
      rowEl.appendChild(newCell);
      return { cellEl: newCell, isNew: true };
    };

    let sheetMinCol = Infinity;
    let sheetMinRow = Infinity;
    let sheetMaxCol = 0;
    let sheetMaxRow = 0;
    let sheetTouched = false;
    const injectedAddrs = new Set<string>();

    // Resolve merge targets first so deduplicated writes apply cleanly
    const resolvedInjections = new Map<string, string | number>();
    injectionEntries.forEach(([rawAddr, val]) => {
      const parsed = parseCellAddress(rawAddr);
      if (!parsed) return;
      const masterAddr = mergeLookup.get(`${parsed.row}:${parsed.col}`) || `${parsed.colLetters}${parsed.row}`;
      resolvedInjections.set(masterAddr, val);
    });

    resolvedInjections.forEach((val, addr) => {
      const parsed = parseCellAddress(addr);
      if (!parsed) return;

      const rowEl = getOrCreateRow(parsed.row);
      const { cellEl, isNew } = getOrCreateCell(rowEl, parsed.col, addr);

      if (isNew) {
        const rowStyle = rowEl.getAttribute('s');
        const colStyle = colDefaultStyles.get(parsed.col);
        if (colStyle) {
          cellEl.setAttribute('s', colStyle);
        } else if (rowStyle) {
          cellEl.setAttribute('s', rowStyle);
        }
      }

      const hadFormula = Boolean(findFirstDirectChild(cellEl, 'f'));
      if (hadFormula && sheetMeta.sheetId) {
        overwrittenFormulaCells.push({ sheetId: sheetMeta.sheetId, addr });
      }

      removeCellValueChildren(cellEl);

      if (typeof val === 'number' && Number.isFinite(val)) {
        cellEl.removeAttribute('t');
        const vEl = sheetDoc.createElementNS(ns, 'v');
        vEl.textContent = String(val);
        cellEl.appendChild(vEl);
      } else {
        const rawStr = sanitizeXmlText(String(val));
        const strVal =
          /^[=+@\t\r]/.test(rawStr) || /^-(?=[A-Za-z0-9(=+@])/.test(rawStr)
            ? `'${rawStr}`
            : rawStr;
        cellEl.setAttribute('t', 'inlineStr');
        const isEl = sheetDoc.createElementNS(ns, 'is');
        const tEl = sheetDoc.createElementNS(ns, 't');
        if (strVal.startsWith(' ') || strVal.endsWith(' ') || strVal.includes('\n')) {
          tEl.setAttributeNS(XML_NS, 'xml:space', 'preserve');
        }
        tEl.textContent = strVal;
        isEl.appendChild(tEl);
        cellEl.appendChild(isEl);
      }

      injectedAddrs.add(addr);
      writtenCells += 1;
      sheetTouched = true;
      sheetMinCol = Math.min(sheetMinCol, parsed.col);
      sheetMinRow = Math.min(sheetMinRow, parsed.row);
      sheetMaxCol = Math.max(sheetMaxCol, parsed.col);
      sheetMaxRow = Math.max(sheetMaxRow, parsed.row);
    });

    // Update cached <v> values on existing formula cells while leaving <f> (and shared/array attrs) 100% untouched
    if (sheetTouched || hasRecalc) {
      const allRows = getDirectChildrenByLocalName(sheetDataEl, 'row');
      allRows.forEach((rEl) => {
        const cells = getDirectChildrenByLocalName(rEl, 'c');
        cells.forEach((cEl) => {
          const addr = (cEl.getAttribute('r') || '').toUpperCase();
          if (!addr || injectedAddrs.has(addr)) return;
          const fEl = findFirstDirectChild(cEl, 'f');
          if (!fEl) return;

          const evalVal = recalculatedMap[addr];
          if (evalVal === undefined && !sheetTouched) return;

          removeFormulaCachedValueChildren(cEl);

          if (typeof evalVal === 'number' && Number.isFinite(evalVal)) {
            cEl.removeAttribute('t');
            const vEl = sheetDoc.createElementNS(ns, 'v');
            vEl.textContent = String(evalVal);
            cEl.appendChild(vEl);
          } else if (typeof evalVal === 'boolean') {
            cEl.setAttribute('t', 'b');
            const vEl = sheetDoc.createElementNS(ns, 'v');
            vEl.textContent = evalVal ? '1' : '0';
            cEl.appendChild(vEl);
          } else if (typeof evalVal === 'string' && !evalVal.startsWith('#')) {
            cEl.setAttribute('t', 'str');
            const vEl = sheetDoc.createElementNS(ns, 'v');
            vEl.textContent = sanitizeXmlText(evalVal);
            cEl.appendChild(vEl);
          } else {
            // Let Excel compute on load via fullCalcOnLoad="1"
            cEl.removeAttribute('t');
          }
        });
      });
    }

    if (sheetTouched) {
      if (sheetMaxCol > 0 && sheetMaxRow > 0) {
        expandDimensionElement(
          worksheetEl,
          sheetMinCol,
          sheetMinRow,
          sheetMaxCol,
          sheetMaxRow,
        );
      }
      touchedSheets.push(sheetMeta.name);
      zip.file(sheetMeta.zipPath, serializeXmlDocument(sheetDoc, sheetXmlText));
    } else if (hasRecalc) {
      zip.file(sheetMeta.zipPath, serializeXmlDocument(sheetDoc, sheetXmlText));
    }
  }

  // Keep xl/calcChain.xml consistent if any formula cell was overwritten by a static value
  if (overwrittenFormulaCells.length > 0) {
    const calcChainFile = zip.file('xl/calcChain.xml');
    if (calcChainFile) {
      const ccText = await calcChainFile.async('string');
      const ccDoc = parseXmlDocument(ccText);
      const ccRoot = ccDoc.documentElement;
      const overwrittenSet = new Set(
        overwrittenFormulaCells.map((item) => `${item.sheetId}:${item.addr}`),
      );
      let currentSheetId = '';
      const toRemove: Element[] = [];
      getDirectChildrenByLocalName(ccRoot, 'c').forEach((cNode) => {
        const explicitI = cNode.getAttribute('i');
        if (explicitI) currentSheetId = explicitI;
        const r = (cNode.getAttribute('r') || '').toUpperCase();
        if (overwrittenSet.has(`${currentSheetId}:${r}`)) {
          toRemove.push(cNode);
        }
      });
      if (toRemove.length > 0) {
        toRemove.forEach((node) => ccRoot.removeChild(node));
        const remaining = getDirectChildrenByLocalName(ccRoot, 'c');
        if (remaining.length === 0) {
          zip.remove('xl/calcChain.xml');
          const relsNodes = workbookRelsDoc.getElementsByTagName('Relationship');
          for (let i = relsNodes.length - 1; i >= 0; i--) {
            const target = relsNodes[i].getAttribute('Target') || '';
            if (target.endsWith('calcChain.xml')) {
              relsNodes[i].parentNode?.removeChild(relsNodes[i]);
            }
          }
          zip.file(
            'xl/_rels/workbook.xml.rels',
            serializeXmlDocument(workbookRelsDoc, workbookRelsText),
          );
          const ctFile = zip.file('[Content_Types].xml');
          if (ctFile) {
            const ctText = await ctFile.async('string');
            const ctDoc = parseXmlDocument(ctText);
            const overrides = ctDoc.getElementsByTagName('Override');
            for (let i = overrides.length - 1; i >= 0; i--) {
              const partName = overrides[i].getAttribute('PartName') || '';
              if (partName.toLowerCase() === '/xl/calcchain.xml') {
                overrides[i].parentNode?.removeChild(overrides[i]);
              }
            }
            zip.file('[Content_Types].xml', serializeXmlDocument(ctDoc, ctText));
          }
        } else {
          zip.file('xl/calcChain.xml', serializeXmlDocument(ccDoc, ccText));
        }
      }
    }
  }

  const outBuffer = await zip.generateAsync({
    type: 'arraybuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return { buffer: outBuffer, writtenCells, touchedSheets };
}
