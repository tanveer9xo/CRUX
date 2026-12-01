// CSV export and a small ZIP writer (stored, no compression), with no libraries. Pure: tests/csv.test.js.
// Text cells are protected against spreadsheet formula injection: a cell that starts with = + - @ (or a tab or a
// carriage return) gets a leading apostrophe. Numbers CRUX writes itself (amounts) are never prefixed, so a
// withdrawal stays "-500.00", a number. Dates are ISO (YYYY-MM-DD); amounts are rupees with two decimals.

import { modeInfo } from './modes.js';
export const rupees = (paise) => {
  const neg = paise < 0;
  const a = Math.abs(paise);
  return `${neg ? '-' : ''}${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}`;
};

/** A text cell: formula-injection protected, then quoted if it contains a comma, quote or line break. */
export function textCell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Build a CSV from a header and rows of cells: { t: text } | { n: paise } | { d: date } | plain string (text). */
export function toCsv(header, rows) {
  const cell = (c) => (c && typeof c === 'object' ? ('n' in c ? (c.n == null ? '' : rupees(c.n)) : 'd' in c ? (c.d ?? '') : textCell(c.t)) : textCell(c));
  return `${[header.map(textCell).join(','), ...rows.map((r) => r.map(cell).join(','))].join('\r\n')}\r\n`;
}

/** The five CSV files for a CRUX data set: { name: csvText }. */
export function exportCsvs({ entries, income, goalAdds, snapshots, bills, categories, goals, instruments = [] }) {
  const inst = Object.fromEntries(instruments.map((x) => [x.id, x.name]));
  const cat = Object.fromEntries(categories.map((c) => [c.id, c.name]));
  const goal = Object.fromEntries(goals.map((g) => [g.id, g]));
  const bucket = (gid, bid) => (bid ? goal[gid]?.buckets.find((b) => b.id === bid)?.name ?? '' : '');
  const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  return {
    'expenses.csv': toCsv(['date', 'amount_inr', 'category', 'payment_mode', 'card_or_account', 'note', 'counted_in_spending'],
      [...entries].sort(byDate).map((e) => [{ d: e.date }, { n: e.amount }, cat[e.categoryId] ?? '', modeInfo(e.mode).label, inst[e.instrumentId] ?? '', e.note ?? '', e.excluded ? 'no' : 'yes'])),
    'income.csv': toCsv(['date', 'amount_inr', 'source', 'note'], [...income].sort(byDate).map((i) => [{ d: i.date }, { n: i.amount }, i.source, i.note ?? ''])),
    'goal_adds.csv': toCsv(['date', 'amount_inr', 'goal', 'bucket', 'note'],
      [...goalAdds].sort(byDate).map((a) => [{ d: a.date }, { n: a.amount }, goal[a.goalId]?.name ?? '', bucket(a.goalId, a.bucketId), a.note ?? ''])),
    'value_snapshots.csv': toCsv(['date', 'value_inr', 'goal', 'bucket'],
      [...snapshots].sort(byDate).map((s) => [{ d: s.date }, { n: s.value }, goal[s.goalId]?.name ?? '', bucket(s.goalId, s.bucketId)])),
    'bills.csv': toCsv(['name', 'type', 'amount_inr', 'repeats', 'next_due', 'instalments_left', 'end_date', 'last_day_of_month', 'archived', 'note'],
      bills.map((b) => [b.name, b.type, { n: b.amount ?? null }, b.recurrence, { d: b.dueDate }, b.installmentsLeft ?? '', { d: b.endDate ?? '' }, b.lastDay ? 'yes' : 'no', b.archived ? 'yes' : 'no', b.note ?? ''])),
  };
}

// ---------- ZIP (stored entries; enough for a handful of small text files) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/** A .zip (as bytes) of { name: text } files, stored without compression, dated `when`. */
export function zip(files, when = new Date(2026, 0, 1)) {
  const enc = new TextEncoder();
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = enc.encode(name);
    const data = enc.encode(text);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); local.setUint16(8, 0, true);
    local.setUint16(10, time, true); local.setUint16(12, date, true); local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true); local.setUint32(22, data.length, true); local.setUint16(26, nameBytes.length, true); local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), nameBytes, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true); cen.setUint16(10, 0, true);
    cen.setUint16(12, time, true); cen.setUint16(14, date, true); cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true);
    cen.setUint16(28, nameBytes.length, true); cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const cdSize = central.reduce((t, p) => t + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, Object.keys(files).length, true); end.setUint16(10, Object.keys(files).length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((t, p) => t + p.length, 0));
  let o = 0;
  for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

/** Read back a stored zip's files ({ name: text }); used by tests to check what was written. */
export function unzip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();
  const out = {};
  let o = 0;
  while (dv.getUint32(o, true) === 0x04034b50) {
    const size = dv.getUint32(o + 18, true);
    const nlen = dv.getUint16(o + 26, true);
    const name = dec.decode(bytes.slice(o + 30, o + 30 + nlen));
    const data = bytes.slice(o + 30 + nlen, o + 30 + nlen + size);
    if (crc32(data) !== dv.getUint32(o + 14, true)) throw new Error(`bad CRC for ${name}`);
    out[name] = dec.decode(data);
    o += 30 + nlen + size;
  }
  return out;
}
