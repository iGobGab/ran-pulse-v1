/**
 * Zero-dependency browser spreadsheet parser supporting:
 * - CSV / TSV / TXT (with UTF-8 BOM & RFC 4180 quoted fields)
 * - Excel .xlsx workbooks (OOXML ZIP + Deflate via native DecompressionStream + XML DOMParser)
 * - Auto-detection of BOTH standard row-oriented tables AND transposed vertical sheets
 */

export function splitDelimitedLine(line: string, delimiter: string): string[] {
  if (delimiter === '\t') {
    return line.split('\t').map((c) => c.trim().replace(/^"|"$/g, ''));
  }
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseDelimitedGrid(raw: string): string[][] {
  const cleaned = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const lines = cleaned.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];
  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  return lines.map((line) => splitDelimitedLine(line, delimiter));
}

// Convert Excel column letters (e.g. "A", "AA") to 0-based index
function colRefToIndex(ref: string): number {
  const letters = ref.replace(/[0-9]/g, '').toUpperCase();
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

// Inflate raw deflate data using browser's native DecompressionStream
async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  writer.write(copy);
  writer.close();
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

// Minimal ZIP Central Directory extractor for .xlsx OOXML packages
async function extractZipEntries(buffer: ArrayBuffer): Promise<Map<string, string>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const decoder = new TextDecoder('utf-8');

  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('ไฟล์ .xlsx ไม่ถูกต้อง (ไม่พบโครงสร้าง ZIP header)');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const entries = new Map<string, string>();

  let ptr = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const fileName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    // Only decode XML files needed for worksheet parsing
    if (!fileName.endsWith('.xml')) continue;
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressed = bytes.subarray(dataStart, dataStart + compSize);

    let rawBytes: Uint8Array;
    if (method === 0) {
      rawBytes = compressed;
    } else if (method === 8) {
      rawBytes = await inflateRaw(compressed);
    } else {
      continue;
    }
    entries.set(fileName, decoder.decode(rawBytes));
  }

  return entries;
}

export async function parseXlsxToGrid(buffer: ArrayBuffer): Promise<string[][]> {
  const entries = await extractZipEntries(buffer);
  const parser = new DOMParser();

  // 1. Parse sharedStrings.xml if present
  const sharedStrings: string[] = [];
  const ssXml = entries.get('xl/sharedStrings.xml');
  if (ssXml) {
    const ssDoc = parser.parseFromString(ssXml, 'application/xml');
    const siNodes = Array.from(ssDoc.getElementsByTagName('si'));
    for (const si of siNodes) {
      const tNodes = Array.from(si.getElementsByTagName('t'));
      sharedStrings.push(tNodes.map((t) => t.textContent ?? '').join(''));
    }
  }

  // 2. Find first worksheet (prefer xl/worksheets/sheet1.xml)
  const sheetXml =
    entries.get('xl/worksheets/sheet1.xml') ??
    Array.from(entries.entries()).find(([k]) => k.startsWith('xl/worksheets/sheet'))?.[1];

  if (!sheetXml) {
    throw new Error('ไม่พบ Worksheet ในไฟล์ Excel (.xlsx)');
  }

  const sheetDoc = parser.parseFromString(sheetXml, 'application/xml');
  const rowNodes = Array.from(sheetDoc.getElementsByTagName('row'));
  const grid: string[][] = [];

  for (const rowNode of rowNodes) {
    const cellNodes = Array.from(rowNode.getElementsByTagName('c'));
    const rowArr: string[] = [];
    for (const c of cellNodes) {
      const ref = c.getAttribute('r') ?? '';
      const colIdx = ref ? colRefToIndex(ref) : rowArr.length;
      const cellType = c.getAttribute('t') ?? '';
      let val = '';

      if (cellType === 'inlineStr') {
        val = Array.from(c.getElementsByTagName('t'))
          .map((t) => t.textContent ?? '')
          .join('');
      } else {
        const vNode = c.getElementsByTagName('v')[0];
        const raw = vNode?.textContent ?? '';
        if (cellType === 's') {
          const idx = Number(raw);
          val = Number.isFinite(idx) && sharedStrings[idx] !== undefined ? sharedStrings[idx] : '';
        } else {
          val = raw;
        }
      }

      while (rowArr.length <= colIdx) rowArr.push('');
      rowArr[colIdx] = val.trim();
    }

    if (rowArr.some((v) => v !== '')) {
      grid.push(rowArr);
    }
  }

  return grid;
}

export async function readSpreadsheetFileToGrid(file: File): Promise<string[][]> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.xlsx')) {
    const buf = await file.arrayBuffer();
    return parseXlsxToGrid(buf);
  }
  if (lower.endsWith('.xls')) {
    throw new Error('ไฟล์ .xls (Excel รุ่นเก่า) กรุณาบันทึกเป็น .xlsx หรือ .csv ก่อนอัปโหลด');
  }
  const buf = await file.arrayBuffer();
  const utf8Text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  // If replacement char (\uFFFD) appears, fallback to Windows-874 (Thai Excel ANSI CSV)
  const text = utf8Text.includes('\uFFFD')
    ? new TextDecoder('windows-874', { fatal: false }).decode(buf)
    : utf8Text;
  return parseDelimitedGrid(text);
}

export function gridToRecordsByKnownColumns<T extends Record<string, string>>(
  grid: string[][],
  knownColumns: readonly string[]
): T[] {
  if (grid.length < 2) return [];
  const knownSet = new Set(knownColumns.map((c) => c.toUpperCase()));

  // Detect transposed layout (Column A = field names like TRANS_DATE..MODEL, Columns B+ = records)
  const colAMatches = grid.filter((r) => knownSet.has((r[0] || '').trim().toUpperCase())).length;
  const row0Matches = grid[0].filter((c) => knownSet.has((c || '').trim().toUpperCase())).length;

  if (colAMatches >= 4 && colAMatches > row0Matches) {
    const maxCols = Math.max(...grid.map((r) => r.length));
    const records: T[] = [];
    for (let colIdx = 1; colIdx < maxCols; colIdx++) {
      const obj: Record<string, string> = {};
      for (const row of grid) {
        const key = (row[0] || '').trim().toUpperCase();
        if (knownSet.has(key)) {
          obj[key] = (row[colIdx] ?? '').trim();
        }
      }
      if (Object.values(obj).some((v) => v !== '')) {
        records.push(obj as T);
      }
    }
    return records;
  }

  // Standard horizontal table (Row 1 = headers, Row 2+ = data rows)
  const headers = grid[0].map((h) => h.trim().toUpperCase());
  const records: T[] = [];
  for (let r = 1; r < grid.length; r++) {
    const cells = grid[r];
    if (cells.every((c) => c.trim() === '')) continue;
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (knownSet.has(h)) {
        obj[h] = (cells[idx] ?? '').trim();
      }
    });
    if (Object.values(obj).some((v) => v !== '')) {
      records.push(obj as T);
    }
  }
  return records;
}
