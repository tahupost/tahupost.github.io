import ExcelJS from 'exceljs';

export type CellPrimitive = string | number | boolean | null;

export interface SheetSnapshot {
  values: Record<string, CellPrimitive>;
  formulas: Record<string, string>;
  numFmts: Record<string, string>;
}

export type WorkbookFormulaSnapshot = Record<string, SheetSnapshot>;

class FormulaError {
  constructor(public readonly code: string) {}
}

type EvalValue = CellPrimitive | FormulaError;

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

function parseCellCoords(ref: string): { col: number; row: number } | null {
  const clean = ref.replace(/\$/g, '').trim().toUpperCase();
  const m = /^([A-Z]{1,3})(\d+)$/.exec(clean);
  if (!m) return null;
  return { col: colLettersToNum(m[1]), row: Number(m[2]) };
}

function extractPrimitiveFromCell(cell: ExcelJS.Cell): CellPrimitive {
  const val = cell.value;
  if (val === null || val === undefined) return null;
  if (typeof val === 'number' || typeof val === 'boolean' || typeof val === 'string') {
    return val;
  }
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined && val.result !== null) {
      const r = val.result;
      if (typeof r === 'number' || typeof r === 'boolean' || typeof r === 'string') {
        return r;
      }
      if (r instanceof Date) {
        return r.toISOString().slice(0, 10);
      }
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((item) => item.text).join('');
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text;
    }
  }
  return null;
}

export function extractWorkbookSnapshot(wb: ExcelJS.Workbook): WorkbookFormulaSnapshot {
  const snapshot: WorkbookFormulaSnapshot = {};

  wb.worksheets.forEach((ws) => {
    const values: Record<string, CellPrimitive> = {};
    const formulas: Record<string, string> = {};
    const numFmts: Record<string, string> = {};

    ws.eachRow({ includeEmpty: false }, (row) => {
      row.eachCell({ includeEmpty: false }, (cell) => {
        if (cell.type === ExcelJS.ValueType.Merge) return;
        const addr = cell.address.toUpperCase();
        if (cell.numFmt) {
          numFmts[addr] = cell.numFmt;
        }
        if (cell.type === ExcelJS.ValueType.Formula && cell.formula) {
          formulas[addr] = cell.formula.trim().replace(/^=/, '');
          const seed = extractPrimitiveFromCell(cell);
          if (seed !== null) {
            values[addr] = seed;
          }
        } else {
          const prim = extractPrimitiveFromCell(cell);
          if (prim !== null) {
            values[addr] = prim;
          }
        }
      });
    });

    snapshot[ws.name] = { values, formulas, numFmts };
  });

  return snapshot;
}

interface RefNode {
  sheet: string;
  startAddr: string;
  endAddr?: string;
}

interface Token {
  type: 'num' | 'str' | 'bool' | 'ref' | 'func' | 'op' | 'lparen' | 'rparen' | 'sep' | 'pct';
  value: string;
  ref?: RefNode;
}

function tokenizeFormula(formula: string, currentSheet: string): Token[] {
  const tokens: Token[] = [];
  const src = formula.trim().replace(/^=/, '');
  let i = 0;

  const isCellOrRangeHead = (pos: number): boolean => {
    const slice = src.slice(pos);
    return /^(?:'[^']+'!|[A-Za-z0-9_]+!)?\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?(?![A-Za-z0-9_(])/.test(
      slice,
    );
  };

  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // String literal "..."
    if (ch === '"') {
      let str = '';
      i++;
      while (i < src.length) {
        if (src[i] === '"' && src[i + 1] === '"') {
          str += '"';
          i += 2;
        } else if (src[i] === '"') {
          i++;
          break;
        } else {
          str += src[i++];
        }
      }
      tokens.push({ type: 'str', value: str });
      continue;
    }

    // Multi-char operators
    const two = src.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '<>' || two === '!=') {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }

    if ('+-*/^&=<>'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }

    if (ch === '%') {
      tokens.push({ type: 'pct', value: '%' });
      i++;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen', value: '(' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ')' });
      i++;
      continue;
    }
    if (ch === ',' || ch === ';') {
      tokens.push({ type: 'sep', value: ch });
      i++;
      continue;
    }

    // Number literal
    if (/\d/.test(ch) || (ch === '.' && /\d/.test(src[i + 1] || ''))) {
      const m = /^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(src.slice(i));
      if (m) {
        tokens.push({ type: 'num', value: m[0] });
        i += m[0].length;
        continue;
      }
    }

    // Sheet-qualified or local cell/range reference
    if (isCellOrRangeHead(i)) {
      const m =
        /^(?:('[^']+'|[A-Za-z0-9_]+)!)?(\$?[A-Za-z]{1,3}\$?\d+)(?::(\$?[A-Za-z]{1,3}\$?\d+))?/.exec(
          src.slice(i),
        );
      if (m) {
        const rawSheet = m[1]
          ? m[1].startsWith("'") && m[1].endsWith("'")
            ? m[1].slice(1, -1).replace(/''/g, "'")
            : m[1]
          : currentSheet;
        const startAddr = m[2].replace(/\$/g, '').toUpperCase();
        const endAddr = m[3] ? m[3].replace(/\$/g, '').toUpperCase() : undefined;
        tokens.push({
          type: 'ref',
          value: m[0],
          ref: { sheet: rawSheet, startAddr, endAddr },
        });
        i += m[0].length;
        continue;
      }
    }

    // Function name or boolean
    const identMatch = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(src.slice(i));
    if (identMatch) {
      const raw = identMatch[0];
      const upper = raw.toUpperCase();
      i += raw.length;
      if (upper === 'TRUE' || upper === 'FALSE') {
        tokens.push({ type: 'bool', value: upper });
      } else {
        tokens.push({ type: 'func', value: upper.replace(/^_XLFN\./, '') });
      }
      continue;
    }

    // Unknown char: advance safely
    i++;
  }

  return tokens;
}

function expandRangeValues(
  ref: RefNode,
  gridValues: Record<string, Record<string, EvalValue>>,
  sheetLookup: Record<string, string>,
): EvalValue[] {
  const actualSheet = sheetLookup[ref.sheet.toLowerCase()] || ref.sheet;
  const sheetMap = gridValues[actualSheet] || {};
  if (!ref.endAddr) {
    return [sheetMap[ref.startAddr] ?? null];
  }
  const c1 = parseCellCoords(ref.startAddr);
  const c2 = parseCellCoords(ref.endAddr);
  if (!c1 || !c2) return [];
  const rStart = Math.min(c1.row, c2.row);
  const rEnd = Math.max(c1.row, c2.row);
  const colStart = Math.min(c1.col, c2.col);
  const colEnd = Math.max(c1.col, c2.col);

  // Guard against huge whole-sheet ranges
  if ((rEnd - rStart + 1) * (colEnd - colStart + 1) > 10000) return [];

  const result: EvalValue[] = [];
  for (let r = rStart; r <= rEnd; r++) {
    for (let c = colStart; c <= colEnd; c++) {
      const addr = `${numToColLetters(c)}${r}`;
      result.push(sheetMap[addr] ?? null);
    }
  }
  return result;
}

function expandRangeMatrix(
  ref: RefNode,
  gridValues: Record<string, Record<string, EvalValue>>,
  sheetLookup: Record<string, string>,
): EvalValue[][] {
  const actualSheet = sheetLookup[ref.sheet.toLowerCase()] || ref.sheet;
  const sheetMap = gridValues[actualSheet] || {};
  const c1 = parseCellCoords(ref.startAddr);
  const c2 = ref.endAddr ? parseCellCoords(ref.endAddr) : c1;
  if (!c1 || !c2) return [];
  const rStart = Math.min(c1.row, c2.row);
  const rEnd = Math.max(c1.row, c2.row);
  const colStart = Math.min(c1.col, c2.col);
  const colEnd = Math.max(c1.col, c2.col);
  if ((rEnd - rStart + 1) * (colEnd - colStart + 1) > 10000) return [];

  const matrix: EvalValue[][] = [];
  for (let r = rStart; r <= rEnd; r++) {
    const rowArr: EvalValue[] = [];
    for (let c = colStart; c <= colEnd; c++) {
      rowArr.push(sheetMap[`${numToColLetters(c)}${r}`] ?? null);
    }
    matrix.push(rowArr);
  }
  return matrix;
}

function toNum(v: EvalValue): number | FormulaError {
  if (v instanceof FormulaError) return v;
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const parsed = Number(String(v).trim().replace(/,/g, '.'));
  return Number.isFinite(parsed) ? parsed : new FormulaError('#VALUE!');
}

function toBool(v: EvalValue): boolean | FormulaError {
  if (v instanceof FormulaError) return v;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') {
    const up = v.trim().toUpperCase();
    if (up === 'TRUE') return true;
    if (up === 'FALSE') return false;
  }
  return Boolean(v);
}

function toText(v: EvalValue): string {
  if (v instanceof FormulaError) return v.code;
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v);
}

function compareExcelValues(a: EvalValue, b: EvalValue): number {
  const normA = a === null || a === undefined ? '' : a;
  const normB = b === null || b === undefined ? '' : b;

  if (normA === '' && typeof normB === 'number') return 0 - normB;
  if (normB === '' && typeof normA === 'number') return normA - 0;

  if (typeof normA === 'number' && typeof normB === 'number') {
    return normA - normB;
  }
  if (typeof normA === 'boolean' && typeof normB === 'boolean') {
    return Number(normA) - Number(normB);
  }
  const sA = String(normA).toLowerCase();
  const sB = String(normB).toLowerCase();
  if (sA === sB) return 0;
  return sA < sB ? -1 : 1;
}

function matchesCriteria(cellVal: EvalValue, criteriaRaw: EvalValue): boolean {
  if (cellVal instanceof FormulaError || criteriaRaw instanceof FormulaError) return false;
  const crit = criteriaRaw === null || criteriaRaw === undefined ? '' : String(criteriaRaw);
  const opMatch = /^(<=|>=|<>|!=|<|>|=)(.*)$/.exec(crit);
  if (opMatch) {
    const op = opMatch[1];
    const rhsRaw = opMatch[2].trim();
    const rhsNum = rhsRaw !== '' && Number.isFinite(Number(rhsRaw)) ? Number(rhsRaw) : rhsRaw;
    if (cellVal === null && rhsRaw === '') {
      return op === '=' || op === '<=' || op === '>=';
    }
    if (typeof rhsNum === 'number') {
      if (typeof cellVal !== 'number') return false;
      if (op === '=') return cellVal === rhsNum;
      if (op === '<>' || op === '!=') return cellVal !== rhsNum;
      if (op === '<') return cellVal < rhsNum;
      if (op === '<=') return cellVal <= rhsNum;
      if (op === '>') return cellVal > rhsNum;
      if (op === '>=') return cellVal >= rhsNum;
    } else {
      const cmp = compareExcelValues(cellVal, rhsRaw);
      if (op === '=') return cmp === 0;
      if (op === '<>' || op === '!=') return cmp !== 0;
      if (op === '<') return cmp < 0;
      if (op === '<=') return cmp <= 0;
      if (op === '>') return cmp > 0;
      if (op === '>=') return cmp >= 0;
    }
  }

  if (typeof criteriaRaw === 'number' && typeof cellVal === 'number') {
    return cellVal === criteriaRaw;
  }
  const sVal = cellVal === null || cellVal === undefined ? '' : String(cellVal);
  if (crit.includes('*') || crit.includes('?')) {
    const escaped = crit
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.');
    return new RegExp(`^${escaped}$`, 'i').test(sVal);
  }
  return sVal.toLowerCase() === crit.toLowerCase();
}

function evalSingleFormula(
  formula: string,
  currentSheet: string,
  gridValues: Record<string, Record<string, EvalValue>>,
  sheetLookup: Record<string, string>,
): EvalValue {
  const tokens = tokenizeFormula(formula, currentSheet);
  if (tokens.length === 0) return null;
  let pos = 0;

  const peek = (): Token | undefined => tokens[pos];
  const consume = (): Token | undefined => tokens[pos++];

  type ArgItem = { kind: 'val'; val: EvalValue } | { kind: 'ref'; ref: RefNode };

  const resolveArgToValues = (arg: ArgItem): EvalValue[] => {
    if (arg.kind === 'ref') {
      return expandRangeValues(arg.ref, gridValues, sheetLookup);
    }
    return [arg.val];
  };

  const resolveArgToSingle = (arg: ArgItem): EvalValue => {
    if (arg.kind === 'val') return arg.val;
    const actualSheet = sheetLookup[arg.ref.sheet.toLowerCase()] || arg.ref.sheet;
    return gridValues[actualSheet]?.[arg.ref.startAddr] ?? null;
  };

  const parseExpr = (): EvalValue => parseComparison();

  const parseComparison = (): EvalValue => {
    let left = parseConcat();
    while (peek()?.type === 'op' && ['=', '<>', '!=', '<', '<=', '>', '>='].includes(peek()!.value)) {
      const op = consume()!.value;
      const right = parseConcat();
      if (left instanceof FormulaError) return left;
      if (right instanceof FormulaError) return right;
      const cmp = compareExcelValues(left, right);
      if (op === '=') left = cmp === 0;
      else if (op === '<>' || op === '!=') left = cmp !== 0;
      else if (op === '<') left = cmp < 0;
      else if (op === '<=') left = cmp <= 0;
      else if (op === '>') left = cmp > 0;
      else left = cmp >= 0;
    }
    return left;
  };

  const parseConcat = (): EvalValue => {
    let left = parseAddSub();
    while (peek()?.type === 'op' && peek()!.value === '&') {
      consume();
      const right = parseAddSub();
      if (left instanceof FormulaError) return left;
      if (right instanceof FormulaError) return right;
      left = toText(left) + toText(right);
    }
    return left;
  };

  const parseAddSub = (): EvalValue => {
    let left = parseMulDiv();
    while (peek()?.type === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
      const op = consume()!.value;
      const right = parseMulDiv();
      const nL = toNum(left);
      if (nL instanceof FormulaError) {
        left = nL;
        continue;
      }
      const nR = toNum(right);
      if (nR instanceof FormulaError) {
        left = nR;
        continue;
      }
      left = op === '+' ? nL + nR : nL - nR;
    }
    return left;
  };

  const parseMulDiv = (): EvalValue => {
    let left = parsePow();
    while (peek()?.type === 'op' && (peek()!.value === '*' || peek()!.value === '/')) {
      const op = consume()!.value;
      const right = parsePow();
      const nL = toNum(left);
      if (nL instanceof FormulaError) {
        left = nL;
        continue;
      }
      const nR = toNum(right);
      if (nR instanceof FormulaError) {
        left = nR;
        continue;
      }
      if (op === '/' && nR === 0) {
        left = new FormulaError('#DIV/0!');
      } else {
        left = op === '*' ? nL * nR : nL / nR;
      }
    }
    return left;
  };

  const parsePow = (): EvalValue => {
    const left = parseUnary();
    if (peek()?.type === 'op' && peek()!.value === '^') {
      consume();
      const right = parsePow();
      const nL = toNum(left);
      if (nL instanceof FormulaError) return nL;
      const nR = toNum(right);
      if (nR instanceof FormulaError) return nR;
      return Math.pow(nL, nR);
    }
    return left;
  };

  const parseUnary = (): EvalValue => {
    if (peek()?.type === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
      const op = consume()!.value;
      const val = parseUnary();
      const num = toNum(val);
      if (num instanceof FormulaError) return num;
      return op === '-' ? -num : num;
    }
    let val = parsePrimary();
    while (peek()?.type === 'pct') {
      consume();
      const num = toNum(val);
      val = num instanceof FormulaError ? num : num / 100;
    }
    return val;
  };

  const parseArgItem = (): ArgItem => {
    const t = peek();
    const after = tokens[pos + 1];
    if (
      t?.type === 'ref' &&
      t.ref &&
      (!after || after.type === 'sep' || after.type === 'rparen')
    ) {
      consume();
      return { kind: 'ref', ref: t.ref };
    }
    return { kind: 'val', val: parseExpr() };
  };

  const callFunction = (name: string, args: ArgItem[]): EvalValue => {
    const collectNumericValues = (list: ArgItem[]): number[] => {
      const nums: number[] = [];
      list.forEach((arg) => {
        if (arg.kind === 'ref') {
          resolveArgToValues(arg).forEach((v) => {
            if (typeof v === 'number' && Number.isFinite(v)) nums.push(v);
          });
        } else if (typeof arg.val === 'number' && Number.isFinite(arg.val)) {
          nums.push(arg.val);
        }
      });
      return nums;
    };

    switch (name) {
      case 'SUM': {
        for (const a of args) {
          if (a.kind === 'val' && a.val instanceof FormulaError) return a.val;
        }
        return collectNumericValues(args).reduce((s, n) => s + n, 0);
      }

      case 'AVERAGE': {
        const nums = collectNumericValues(args);
        if (nums.length === 0) return new FormulaError('#DIV/0!');
        return nums.reduce((s, n) => s + n, 0) / nums.length;
      }

      case 'AVERAGEA': {
        const vals: number[] = [];
        args.forEach((arg) => {
          resolveArgToValues(arg).forEach((v) => {
            if (typeof v === 'number' && Number.isFinite(v)) vals.push(v);
            else if (typeof v === 'boolean') vals.push(v ? 1 : 0);
            else if (typeof v === 'string' && v !== '') vals.push(0);
          });
        });
        if (vals.length === 0) return new FormulaError('#DIV/0!');
        return vals.reduce((s, n) => s + n, 0) / vals.length;
      }

      case 'COUNT': {
        return collectNumericValues(args).length;
      }

      case 'COUNTA': {
        let cnt = 0;
        args.forEach((arg) => {
          resolveArgToValues(arg).forEach((v) => {
            if (v !== null && v !== undefined && v !== '') cnt += 1;
          });
        });
        return cnt;
      }

      case 'COUNTBLANK': {
        let cnt = 0;
        args.forEach((arg) => {
          resolveArgToValues(arg).forEach((v) => {
            if (v === null || v === undefined || v === '') cnt += 1;
          });
        });
        return cnt;
      }

      case 'MIN': {
        const nums = collectNumericValues(args);
        return nums.length > 0 ? Math.min(...nums) : 0;
      }

      case 'MAX': {
        const nums = collectNumericValues(args);
        return nums.length > 0 ? Math.max(...nums) : 0;
      }

      case 'MEDIAN': {
        const nums = collectNumericValues(args).sort((a, b) => a - b);
        if (nums.length === 0) return new FormulaError('#NUM!');
        const mid = Math.floor(nums.length / 2);
        return nums.length % 2 === 0 ? (nums[mid - 1] + nums[mid]) / 2 : nums[mid];
      }

      case 'IF': {
        const condVal = args[0] ? resolveArgToSingle(args[0]) : false;
        const b = toBool(condVal);
        if (b instanceof FormulaError) return b;
        if (b) return args[1] ? resolveArgToSingle(args[1]) : true;
        return args[2] ? resolveArgToSingle(args[2]) : false;
      }

      case 'IFS': {
        for (let idx = 0; idx + 1 < args.length; idx += 2) {
          const b = toBool(resolveArgToSingle(args[idx]));
          if (b instanceof FormulaError) return b;
          if (b) return resolveArgToSingle(args[idx + 1]);
        }
        return new FormulaError('#N/A');
      }

      case 'IFERROR': {
        const primary = args[0] ? resolveArgToSingle(args[0]) : null;
        if (primary instanceof FormulaError) {
          return args[1] ? resolveArgToSingle(args[1]) : '';
        }
        return primary;
      }

      case 'IFNA': {
        const primary = args[0] ? resolveArgToSingle(args[0]) : null;
        if (primary instanceof FormulaError && primary.code === '#N/A') {
          return args[1] ? resolveArgToSingle(args[1]) : '';
        }
        return primary;
      }

      case 'AND': {
        const vals: boolean[] = [];
        for (const arg of args) {
          for (const v of resolveArgToValues(arg)) {
            if (v === null || v === undefined) continue;
            const b = toBool(v);
            if (b instanceof FormulaError) return b;
            vals.push(b);
          }
        }
        return vals.length > 0 ? vals.every(Boolean) : new FormulaError('#VALUE!');
      }

      case 'OR': {
        const vals: boolean[] = [];
        for (const arg of args) {
          for (const v of resolveArgToValues(arg)) {
            if (v === null || v === undefined) continue;
            const b = toBool(v);
            if (b instanceof FormulaError) return b;
            vals.push(b);
          }
        }
        return vals.length > 0 ? vals.some(Boolean) : new FormulaError('#VALUE!');
      }

      case 'NOT': {
        const b = toBool(args[0] ? resolveArgToSingle(args[0]) : false);
        return b instanceof FormulaError ? b : !b;
      }

      case 'ROUND':
      case 'ROUNDUP':
      case 'ROUNDDOWN': {
        const n = toNum(args[0] ? resolveArgToSingle(args[0]) : 0);
        if (n instanceof FormulaError) return n;
        const dRaw = args[1] ? toNum(resolveArgToSingle(args[1])) : 0;
        if (dRaw instanceof FormulaError) return dRaw;
        const d = Math.trunc(dRaw);
        const factor = Math.pow(10, d);
        if (name === 'ROUNDUP') {
          return n >= 0 ? Math.ceil(n * factor) / factor : Math.floor(n * factor) / factor;
        }
        if (name === 'ROUNDDOWN') {
          return n >= 0 ? Math.floor(n * factor) / factor : Math.ceil(n * factor) / factor;
        }
        return Math.round(n * factor) / factor;
      }

      case 'INT': {
        const n = toNum(args[0] ? resolveArgToSingle(args[0]) : 0);
        return n instanceof FormulaError ? n : Math.floor(n);
      }

      case 'TRUNC': {
        const n = toNum(args[0] ? resolveArgToSingle(args[0]) : 0);
        return n instanceof FormulaError ? n : Math.trunc(n);
      }

      case 'ABS': {
        const n = toNum(args[0] ? resolveArgToSingle(args[0]) : 0);
        return n instanceof FormulaError ? n : Math.abs(n);
      }

      case 'SQRT': {
        const n = toNum(args[0] ? resolveArgToSingle(args[0]) : 0);
        if (n instanceof FormulaError) return n;
        return n < 0 ? new FormulaError('#NUM!') : Math.sqrt(n);
      }

      case 'MOD': {
        const n = toNum(args[0] ? resolveArgToSingle(args[0]) : 0);
        const d = toNum(args[1] ? resolveArgToSingle(args[1]) : 1);
        if (n instanceof FormulaError) return n;
        if (d instanceof FormulaError) return d;
        return d === 0 ? new FormulaError('#DIV/0!') : n % d;
      }

      case 'POWER': {
        const n = toNum(args[0] ? resolveArgToSingle(args[0]) : 0);
        const p = toNum(args[1] ? resolveArgToSingle(args[1]) : 1);
        if (n instanceof FormulaError) return n;
        if (p instanceof FormulaError) return p;
        return Math.pow(n, p);
      }

      case 'COUNTIF': {
        if (args.length < 2) return 0;
        const range = resolveArgToValues(args[0]);
        const crit = resolveArgToSingle(args[1]);
        return range.filter((v) => matchesCriteria(v, crit)).length;
      }

      case 'COUNTIFS': {
        if (args.length < 2) return 0;
        const pairs: { range: EvalValue[]; crit: EvalValue }[] = [];
        for (let idx = 0; idx + 1 < args.length; idx += 2) {
          pairs.push({
            range: resolveArgToValues(args[idx]),
            crit: resolveArgToSingle(args[idx + 1]),
          });
        }
        const len = pairs[0].range.length;
        let cnt = 0;
        for (let r = 0; r < len; r++) {
          if (pairs.every((p) => matchesCriteria(p.range[r], p.crit))) cnt += 1;
        }
        return cnt;
      }

      case 'SUMIF': {
        if (args.length < 2) return 0;
        const condRange = resolveArgToValues(args[0]);
        const crit = resolveArgToSingle(args[1]);
        const sumRange = args[2] ? resolveArgToValues(args[2]) : condRange;
        let sum = 0;
        condRange.forEach((v, idx) => {
          if (matchesCriteria(v, crit)) {
            const sv = sumRange[idx];
            if (typeof sv === 'number' && Number.isFinite(sv)) sum += sv;
          }
        });
        return sum;
      }

      case 'SUMIFS': {
        if (args.length < 3) return 0;
        const sumRange = resolveArgToValues(args[0]);
        const pairs: { range: EvalValue[]; crit: EvalValue }[] = [];
        for (let idx = 1; idx + 1 < args.length; idx += 2) {
          pairs.push({
            range: resolveArgToValues(args[idx]),
            crit: resolveArgToSingle(args[idx + 1]),
          });
        }
        let sum = 0;
        sumRange.forEach((sv, idx) => {
          if (typeof sv === 'number' && Number.isFinite(sv)) {
            if (pairs.every((p) => matchesCriteria(p.range[idx], p.crit))) sum += sv;
          }
        });
        return sum;
      }

      case 'AVERAGEIF': {
        if (args.length < 2) return new FormulaError('#DIV/0!');
        const condRange = resolveArgToValues(args[0]);
        const crit = resolveArgToSingle(args[1]);
        const avgRange = args[2] ? resolveArgToValues(args[2]) : condRange;
        let sum = 0;
        let cnt = 0;
        condRange.forEach((v, idx) => {
          if (matchesCriteria(v, crit)) {
            const av = avgRange[idx];
            if (typeof av === 'number' && Number.isFinite(av)) {
              sum += av;
              cnt += 1;
            }
          }
        });
        return cnt > 0 ? sum / cnt : new FormulaError('#DIV/0!');
      }

      case 'RANK':
      case 'RANK.EQ': {
        if (args.length < 2) return new FormulaError('#N/A');
        const target = toNum(resolveArgToSingle(args[0]));
        if (target instanceof FormulaError) return target;
        const nums = resolveArgToValues(args[1]).filter(
          (v): v is number => typeof v === 'number' && Number.isFinite(v),
        );
        const order = args[2] ? toNum(resolveArgToSingle(args[2])) : 0;
        const asc = !(order instanceof FormulaError) && order !== 0;
        if (!nums.includes(target)) return new FormulaError('#N/A');
        const betterCount = nums.filter((n) => (asc ? n < target : n > target)).length;
        return betterCount + 1;
      }

      case 'VLOOKUP': {
        if (args.length < 3 || args[1].kind !== 'ref') return new FormulaError('#N/A');
        const key = resolveArgToSingle(args[0]);
        const table = expandRangeMatrix(args[1].ref, gridValues, sheetLookup);
        const colIdxNum = toNum(resolveArgToSingle(args[2]));
        if (colIdxNum instanceof FormulaError) return colIdxNum;
        const colIdx = Math.trunc(colIdxNum) - 1;
        const approx = args[3] ? Boolean(resolveArgToSingle(args[3])) : true;
        if (colIdx < 0 || table.length === 0 || colIdx >= table[0].length) {
          return new FormulaError('#REF!');
        }
        if (!approx) {
          const hit = table.find((row) => compareExcelValues(row[0], key) === 0);
          return hit ? hit[colIdx] : new FormulaError('#N/A');
        }
        let best: EvalValue[] | null = null;
        for (const row of table) {
          if (compareExcelValues(row[0], key) <= 0) best = row;
        }
        return best ? best[colIdx] : new FormulaError('#N/A');
      }

      case 'INDEX': {
        if (args.length < 2 || args[0].kind !== 'ref') return new FormulaError('#REF!');
        const matrix = expandRangeMatrix(args[0].ref, gridValues, sheetLookup);
        const rowNum = toNum(resolveArgToSingle(args[1]));
        if (rowNum instanceof FormulaError) return rowNum;
        const colNum = args[2] ? toNum(resolveArgToSingle(args[2])) : 1;
        if (colNum instanceof FormulaError) return colNum;
        const r = Math.trunc(rowNum) - 1;
        const c = Math.trunc(colNum) - 1;
        return matrix[r]?.[c] ?? new FormulaError('#REF!');
      }

      case 'MATCH': {
        if (args.length < 2 || args[1].kind !== 'ref') return new FormulaError('#N/A');
        const key = resolveArgToSingle(args[0]);
        const list = resolveArgToValues(args[1]);
        const mode = args[2] ? Number(resolveArgToSingle(args[2])) : 1;
        if (mode === 0) {
          const idx = list.findIndex((item) => matchesCriteria(item, key));
          return idx >= 0 ? idx + 1 : new FormulaError('#N/A');
        }
        const idx = list.findIndex((item) => compareExcelValues(item, key) === 0);
        return idx >= 0 ? idx + 1 : new FormulaError('#N/A');
      }

      case 'CONCATENATE':
      case 'CONCAT': {
        return args
          .flatMap((a) => resolveArgToValues(a))
          .map((v) => toText(v))
          .join('');
      }

      case 'TEXTJOIN': {
        if (args.length < 3) return '';
        const delim = toText(resolveArgToSingle(args[0]));
        const ignoreEmpty = Boolean(resolveArgToSingle(args[1]));
        const parts = args
          .slice(2)
          .flatMap((a) => resolveArgToValues(a))
          .map((v) => toText(v))
          .filter((s) => !ignoreEmpty || s !== '');
        return parts.join(delim);
      }

      case 'LEN':
        return toText(args[0] ? resolveArgToSingle(args[0]) : '').length;
      case 'UPPER':
        return toText(args[0] ? resolveArgToSingle(args[0]) : '').toUpperCase();
      case 'LOWER':
        return toText(args[0] ? resolveArgToSingle(args[0]) : '').toLowerCase();
      case 'TRIM':
        return toText(args[0] ? resolveArgToSingle(args[0]) : '').trim().replace(/\s+/g, ' ');
      case 'LEFT': {
        const s = toText(args[0] ? resolveArgToSingle(args[0]) : '');
        const n = args[1] ? Math.max(0, Math.trunc(Number(resolveArgToSingle(args[1])) || 0)) : 1;
        return s.slice(0, n);
      }
      case 'RIGHT': {
        const s = toText(args[0] ? resolveArgToSingle(args[0]) : '');
        const n = args[1] ? Math.max(0, Math.trunc(Number(resolveArgToSingle(args[1])) || 0)) : 1;
        return n === 0 ? '' : s.slice(-n);
      }
      case 'MID': {
        const s = toText(args[0] ? resolveArgToSingle(args[0]) : '');
        const start = Math.max(1, Math.trunc(Number(resolveArgToSingle(args[1])) || 1));
        const len = Math.max(0, Math.trunc(Number(resolveArgToSingle(args[2])) || 0));
        return s.slice(start - 1, start - 1 + len);
      }
      case 'VALUE': {
        const n = toNum(args[0] ? resolveArgToSingle(args[0]) : 0);
        return n;
      }
      case 'TEXT': {
        const raw = args[0] ? resolveArgToSingle(args[0]) : '';
        const fmt = args[1] ? toText(resolveArgToSingle(args[1])) : '';
        return formatWithExcelNumFmt(raw, fmt);
      }
      case 'ISBLANK': {
        const v = args[0] ? resolveArgToSingle(args[0]) : null;
        return v === null || v === undefined || v === '';
      }
      case 'ISNUMBER': {
        const v = args[0] ? resolveArgToSingle(args[0]) : null;
        return typeof v === 'number';
      }
      case 'ISTEXT': {
        const v = args[0] ? resolveArgToSingle(args[0]) : null;
        return typeof v === 'string';
      }
      case 'ISERROR': {
        const v = args[0] ? resolveArgToSingle(args[0]) : null;
        return v instanceof FormulaError;
      }
      case 'TRUE':
        return true;
      case 'FALSE':
        return false;
      default:
        return new FormulaError('#NAME?');
    }
  };

  const parsePrimary = (): EvalValue => {
    const t = peek();
    if (!t) return null;

    if (t.type === 'num') {
      consume();
      return Number(t.value);
    }
    if (t.type === 'str') {
      consume();
      return t.value;
    }
    if (t.type === 'bool') {
      consume();
      return t.value === 'TRUE';
    }
    if (t.type === 'ref' && t.ref) {
      consume();
      const actualSheet = sheetLookup[t.ref.sheet.toLowerCase()] || t.ref.sheet;
      return gridValues[actualSheet]?.[t.ref.startAddr] ?? null;
    }
    if (t.type === 'lparen') {
      consume();
      const inner = parseExpr();
      if (peek()?.type === 'rparen') consume();
      return inner;
    }
    if (t.type === 'func') {
      const fnName = consume()!.value;
      if (peek()?.type === 'lparen') {
        consume();
        const args: ArgItem[] = [];
        if (peek() && peek()!.type !== 'rparen') {
          args.push(parseArgItem());
          while (peek()?.type === 'sep') {
            consume();
            args.push(parseArgItem());
          }
        }
        if (peek()?.type === 'rparen') consume();
        return callFunction(fnName, args);
      }
      return null;
    }
    consume();
    return null;
  };

  try {
    return parseExpr();
  } catch {
    return new FormulaError('#VALUE!');
  }
}

export function evaluateWorkbookFormulas(
  snapshot: WorkbookFormulaSnapshot,
  allSheetInjections: Record<string, Record<string, string | number>>,
): Record<string, Record<string, CellPrimitive>> {
  const sheetNames = Object.keys(snapshot);
  if (sheetNames.length === 0) return {};

  const sheetLookup: Record<string, string> = {};
  const gridValues: Record<string, Record<string, EvalValue>> = {};
  const activeFormulas: Record<string, Record<string, string>> = {};

  sheetNames.forEach((sName) => {
    sheetLookup[sName.toLowerCase()] = sName;
    const base = snapshot[sName];
    const merged: Record<string, EvalValue> = { ...base.values };
    const formulaMap: Record<string, string> = { ...base.formulas };

    const injected = allSheetInjections[sName] || {};
    Object.entries(injected).forEach(([addr, val]) => {
      const upper = addr.toUpperCase();
      merged[upper] = val;
      delete formulaMap[upper];
    });

    gridValues[sName] = merged;
    activeFormulas[sName] = formulaMap;
  });

  // Iterative multi-pass evaluation across all sheets for cross-cell & cross-sheet chains
  for (let pass = 0; pass < 8; pass++) {
    let changed = false;
    for (const sName of sheetNames) {
      const fMap = activeFormulas[sName];
      for (const [addr, formula] of Object.entries(fMap)) {
        const nextVal = evalSingleFormula(formula, sName, gridValues, sheetLookup);
        const prevVal = gridValues[sName][addr];
        const prevKey = prevVal instanceof FormulaError ? prevVal.code : prevVal;
        const nextKey = nextVal instanceof FormulaError ? nextVal.code : nextVal;
        if (prevKey !== nextKey) {
          gridValues[sName][addr] = nextVal;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  const evaluatedBySheet: Record<string, Record<string, CellPrimitive>> = {};
  for (const sName of sheetNames) {
    const out: Record<string, CellPrimitive> = {};
    const fMap = activeFormulas[sName];
    for (const addr of Object.keys(fMap)) {
      const val = gridValues[sName][addr];
      if (val instanceof FormulaError) {
        out[addr] = val.code;
      } else if (val !== undefined) {
        out[addr] = val;
      }
    }
    evaluatedBySheet[sName] = out;
  }

  return evaluatedBySheet;
}

export function formatWithExcelNumFmt(val: EvalValue, numFmt?: string): string {
  if (val instanceof FormulaError) return val.code;
  if (val === null || val === undefined) return '';
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  if (typeof val !== 'number') return String(val);

  if (numFmt && /%/.test(numFmt)) {
    const decMatch = /\.([0#]+)/.exec(numFmt);
    const dec = decMatch ? decMatch[1].length : 0;
    return `${(val * 100).toFixed(dec)}%`;
  }

  if (numFmt && /0\.[0#]+/.test(numFmt)) {
    const decMatch = /\.([0#]+)/.exec(numFmt);
    const dec = decMatch ? decMatch[1].length : 1;
    const rounded = Number(val.toFixed(dec));
    return numFmt.includes('#,##0')
      ? rounded.toLocaleString('id-ID', {
          minimumFractionDigits: dec,
          maximumFractionDigits: dec,
        })
      : val.toFixed(dec);
  }

  if (numFmt && /^(?:General|0|#,##0)$/.test(numFmt.trim())) {
    if (numFmt.includes('0') && !numFmt.includes('General')) {
      const rounded = Math.round(val);
      return numFmt.includes('#,##0') ? rounded.toLocaleString('id-ID') : String(rounded);
    }
  }

  if (!Number.isInteger(val)) {
    return String(Math.round(val * 100) / 100);
  }
  return String(val);
}
