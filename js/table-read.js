// Read the first sheet of an .xlsx file, or a .csv file, into rows of text cells — no library, works offline.
// .xlsx is a zip of XML files: find the first worksheet and the shared strings, inflate them with the browser's
// DecompressionStream and read the cells by their address (A1, C7 …) so empty cells keep the columns in place.

const td = new TextDecoder();

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** name -> bytes of every file in a zip, from its central directory */
async function unzip(buf, wanted) {
  const v = new DataView(buf), u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('zip');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = {};
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('zip');
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = td.decode(u8.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!wanted(name)) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = u8.subarray(start, start + size);
    out[name] = method === 0 ? raw : method === 8 ? await inflate(raw) : null;
  }
  return out;
}

const colIndex = (ref) => { let c = 0; for (const ch of ref.replace(/\d+$/, '')) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1; };

async function readXlsx(buf) {
  const files = await unzip(buf, (n) => /^xl\/(worksheets\/sheet\d+\.xml|sharedStrings\.xml|workbook\.xml|_rels\/workbook\.xml\.rels)$/.test(n));
  const xml = (name) => files[name] ? new DOMParser().parseFromString(td.decode(files[name]), 'application/xml') : null;
  const shared = [...(xml('xl/sharedStrings.xml')?.getElementsByTagName('si') || [])].map((si) => [...si.getElementsByTagName('t')].map((t) => t.textContent).join(''));
  // the first sheet in workbook order (not necessarily sheet1.xml)
  let sheet = Object.keys(files).filter((n) => n.startsWith('xl/worksheets/')).sort()[0];
  const wb = xml('xl/workbook.xml'), rels = xml('xl/_rels/workbook.xml.rels');
  const first = wb?.getElementsByTagName('sheet')[0];
  const rid = first?.getAttribute('r:id') || first?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  const target = rid && [...(rels?.getElementsByTagName('Relationship') || [])].find((r) => r.getAttribute('Id') === rid)?.getAttribute('Target');
  if (target) { const n = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, ''); if (files[n]) sheet = n; }
  const doc = xml(sheet);
  if (!doc) throw new Error('sheet');
  const rows = [];
  for (const r of doc.getElementsByTagName('row')) {
    const row = [];
    let next = 0;
    for (const c of r.getElementsByTagName('c')) {
      const ref = c.getAttribute('r'); const i = ref ? colIndex(ref) : next; next = i + 1;
      const type = c.getAttribute('t'); const val = c.getElementsByTagName('v')[0]?.textContent ?? '';
      row[i] = type === 's' ? (shared[+val] ?? '') : type === 'inlineStr' ? [...c.getElementsByTagName('t')].map((t) => t.textContent).join('')
        : type === 'b' ? (val === '1' ? 'TRUE' : 'FALSE') : val;
    }
    rows[(+r.getAttribute('r') || rows.length + 1) - 1] = Array.from(row, (x) => (x ?? '').toString().trim());
  }
  return Array.from(rows, (r) => r || []);
}

/** ; or , separated (whichever the header line uses), double-quoted fields may hold separators and "" */
export function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0];
  const sep = (first.match(/;/g) || []).length >= (first.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cur.trim()); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur.trim()); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur.trim()); rows.push(row); }
  return rows;
}

/** Rows of text cells from a File (.xlsx or .csv). Throws on anything else. */
export async function readTable(file) {
  const buf = await file.arrayBuffer();
  const u8 = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
  if (u8[0] === 0x50 && u8[1] === 0x4b) return readXlsx(buf); // "PK": zip = xlsx
  if (u8[0] === 0xd0 && u8[1] === 0xcf) throw new Error('xls'); // old binary .xls: save as .xlsx first
  return parseCSV(td.decode(buf));
}

/** Excel stores dates as days since 1899-12-30; text dates come as 31.12.2026 or 2026-12-31. */
export function cellDate(v) {
  v = String(v || '').trim();
  let m;
  if ((m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(v))) return check(+m[3], +m[2], +m[1]);
  if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v))) return check(+m[1], +m[2], +m[3]);
  if (/^\d{4,5}(\.\d+)?$/.test(v)) { const d = new Date(1899, 11, 30 + Math.floor(+v)); return d; }
  return null;
}
function check(y, mo, d) { const x = new Date(y, mo - 1, d); return x.getFullYear() === y && x.getMonth() === mo - 1 && x.getDate() === d ? x : null; }
