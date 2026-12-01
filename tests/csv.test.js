import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textCell, toCsv, rupees, exportCsvs, zip, unzip, crc32 } from '../js/csv.js';

test('amounts are plain rupees with two decimals, never prefixed', () => {
  assert.deepEqual([rupees(125050), rupees(5), rupees(0), rupees(-50000), rupees(12500000)], ['1250.50', '0.05', '0.00', '-500.00', '125000.00']);
  assert.equal(toCsv(['a'], [[{ n: -50000 }]]), 'a\r\n-500.00\r\n'); // a withdrawal stays a number
});

test('formula injection: text starting with = + - @ tab or CR gets an apostrophe', () => {
  assert.equal(textCell('=HYPERLINK("http://x","y")'), `"'=HYPERLINK(""http://x"",""y"")"`);
  assert.equal(textCell('+91 98'), "'+91 98");
  assert.equal(textCell('-2+3'), "'-2+3");
  assert.equal(textCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(textCell('\tcmd'), "'\tcmd");
  assert.equal(textCell('\r=1'), `"'\r=1"`);
  assert.equal(textCell('weekly veg'), 'weekly veg');
  assert.equal(textCell('a=b'), 'a=b'); // only a leading sign matters
});

test('escaping: commas, quotes and line breaks are quoted; quotes doubled', () => {
  assert.equal(textCell('veg, fruit'), '"veg, fruit"');
  assert.equal(textCell('the "good" one'), '"the ""good"" one"');
  assert.equal(textCell('two\nlines'), '"two\nlines"');
  assert.equal(textCell(null), '');
  assert.equal(textCell('₹ नमस्ते'), '₹ नमस्ते');
});

test('the export has a header row, ISO dates and one row per record', () => {
  const files = exportCsvs({
    categories: [{ id: 'c', name: 'Dine In/Out' }], goals: [{ id: 'g', name: 'Emergency fund', buckets: [{ id: 'b', name: 'FD' }] }],
    entries: [{ date: '2026-11-03', amount: 125050, categoryId: 'c', mode: 'credit', instrumentId: 'i1', note: '=cmd|"/c calc"!A1', excluded: false }, { date: '2026-11-01', amount: 99900, categoryId: 'c', mode: 'unspecified', note: '', excluded: true }],
    instruments: [{ id: 'i1', name: '+Credit card 1', mode: 'credit' }],
    income: [{ date: '2026-11-01', amount: 9000000, source: 'Salary', note: '' }],
    goalAdds: [{ date: '2026-11-02', amount: -50000, goalId: 'g', bucketId: 'b', note: 'repair' }],
    snapshots: [{ date: '2026-11-05', value: 210000, goalId: 'g', bucketId: null }],
    bills: [{ name: 'Bike EMI', type: 'emi', amount: 350000, recurrence: 'monthly', dueDate: '2026-12-05', installmentsLeft: 7, endDate: null, lastDay: false, archived: false, note: '' }],
  });
  assert.deepEqual(Object.keys(files), ['expenses.csv', 'income.csv', 'goal_adds.csv', 'value_snapshots.csv', 'bills.csv']);
  const rows = files['expenses.csv'].trim().split('\r\n');
  assert.equal(rows[0], 'date,amount_inr,category,payment_mode,card_or_account,note,counted_in_spending');
  assert.equal(rows[1], '2026-11-01,999.00,Dine In/Out,Unspecified,,,no'); // sorted by date; not counted → no
  assert.equal(rows[2], `2026-11-03,1250.50,Dine In/Out,Credit card,'+Credit card 1,"'=cmd|""/c calc""!A1",yes`); // nicknames are guarded too
  assert.equal(files['goal_adds.csv'].trim().split('\r\n')[1], '2026-11-02,-500.00,Emergency fund,FD,repair');
  assert.equal(files['value_snapshots.csv'].trim().split('\r\n')[1], '2026-11-05,2100.00,Emergency fund,');
  assert.equal(files['bills.csv'].trim().split('\r\n')[1], 'Bike EMI,emi,3500.00,monthly,2026-12-05,7,,no,no,');
});

test('CRC-32 matches the standard check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')).toString(16), 'cbf43926');
});

test('a zip of the CSVs reads back byte for byte', () => {
  const files = { 'expenses.csv': 'date,amount_inr\r\n2026-11-03,1250.50\r\n', 'notes ₹.csv': 'नमस्ते\r\n' };
  const bytes = zip(files, new Date(2026, 10, 26, 10, 30));
  assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  assert.deepEqual(unzip(bytes), files);
});
