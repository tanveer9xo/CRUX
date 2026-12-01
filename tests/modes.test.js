import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  migrateModes, bulkSetMode, instrumentChoice, modeSplit, looksLikeCardNumber, nameProblem, CARD_NUMBER_MESSAGE, isCardBillCategory,
  findPeople, personNameProblem, mergePeople, countsByDefault,
} from '../js/modes.js';
import { spendBetween, periodToDate, fullPeriod, trendOver, progress } from '../js/insights.js';
import { makePeriods } from '../js/periods.js';
import { DEFAULT_PERIOD_SETTINGS, ensureCycles } from '../js/cycles.js';

let n = 0;
const e = (date, amount, categoryId = 'food', over = {}) => ({ id: `e${n++}`, date, amount, categoryId, note: '', mode: 'upi', instrumentId: null, excluded: false, createdAt: n, ...over });

// ---------- migration ----------
test('upgrade: existing expenses get mode Unspecified (not guessed); CC Payment and its expenses stop counting', () => {
  const categories = [{ id: 'food', name: 'Groceries' }, { id: 'ccp', name: 'CC Payment' }];
  const entries = [{ id: 'a', date: '2026-11-01', amount: 100, categoryId: 'food', note: '' }, { id: 'b', date: '2026-11-02', amount: 900, categoryId: 'ccp', note: '' }];
  const m = migrateModes({ categories, entries });
  assert.deepEqual(m.categories.map((c) => c.countInSpending), [true, false]);
  assert.deepEqual(m.entries.map((x) => [x.mode, x.instrumentId, x.excluded]), [['unspecified', null, false], ['unspecified', null, true]]);
  assert.equal(m.changedEntries.length, 2);
  // Idempotent, and a category switched back on later stays on.
  const again = migrateModes({ categories: m.categories.map((c) => ({ ...c, countInSpending: true })), entries: m.entries });
  assert.deepEqual([again.changedCategories.length, again.changedEntries.length, again.categories[1].countInSpending], [0, 0, true]);
  // An expense saved by this version is left alone.
  const kept = e('2026-11-03', 5, 'food', { mode: 'credit' });
  assert.equal(migrateModes({ categories, entries: [kept] }).entries[0], kept);
});

test('the card-bill category is recognised by name only', () => {
  assert.deepEqual(['CC Payment', 'cc payments', 'Credit card bill', 'Credit card payment', 'Groceries', 'CC'].map((name) => isCardBillCategory({ name })), [true, true, true, true, false, false]);
  assert.equal(countsByDefault({ countInSpending: false }), false);
  assert.equal(countsByDefault({}), true);
});

// ---------- count in spending ----------
test('“count in spending” off leaves an expense out of totals, budgets, to-date comparisons and trends', () => {
  const entries = [e('2026-11-03', 40000), e('2026-11-05', 900000, 'ccp', { excluded: true }), e('2026-10-03', 25000), e('2026-10-06', 500000, 'ccp', { excluded: true })];
  assert.equal(spendBetween(entries, '2026-11-01', '2026-11-30').total, 40000);
  assert.equal(progress({ ccp: 100000, food: 100000 }, spendBetween(entries, '2026-11-01', '2026-11-30').byCat).total.spent, 40000);
  const w = { current: { from: '2026-11-01', to: '2026-11-24' }, previous: { from: '2026-10-01', to: '2026-10-24' } };
  assert.deepEqual(periodToDate(entries, w).total, { cur: 40000, prev: 25000, diff: 15000, pct: 60 });
  const nov = { key: '2026-11', from: '2026-11-01', to: '2026-11-30' };
  const oct = { key: '2026-10', from: '2026-10-01', to: '2026-10-31' };
  assert.deepEqual(fullPeriod(entries, nov, oct).total, { cur: 40000, prev: 25000, diff: 15000, pct: 60 });
  assert.deepEqual(trendOver(entries, [oct, nov]).total, [25000, 40000]);
  assert.equal(trendOver(entries, [oct, nov]).byCat.ccp, undefined);
});

// ---------- split by mode, per pay cycle ----------
test('the split by mode follows pay cycles, leaves uncounted expenses out and adds up', () => {
  const S = { ...DEFAULT_PERIOD_SETTINGS };
  const records = ensureCycles([], S, '2026-11-26', '2026-09-01').records;
  const P = makePeriods({ mode: 'cycle', settings: S, records, today: '2026-11-26' });
  const cur = P.current(); // the November cycle: 29 Oct – 26 Nov
  const prev = P.prev(cur);
  assert.equal(cur.from, '2026-10-29');
  const entries = [
    e('2026-10-28', 11100, 'food', { mode: 'cash' }), // the October cycle
    e('2026-10-29', 30000, 'food', { mode: 'credit' }), // first day of the November cycle
    e('2026-11-10', 50000, 'food', { mode: 'upi' }),
    e('2026-11-12', 20000, 'food', { mode: 'debit' }),
    e('2026-11-15', 99999, 'ccp', { mode: 'upi', excluded: true }), // the card bill: not counted
    e('2026-11-20', 10000, 'food', { mode: 'unspecified' }),
  ];
  const a = modeSplit(entries, cur.from, cur.to);
  assert.deepEqual([a.cash, a.upi, a.credit, a.debit, a.unspecified, a.total], [0, 50000, 30000, 20000, 10000, 110000]);
  assert.deepEqual(a.pct, { cash: 0, upi: 45, credit: 27, debit: 18, unspecified: 9 });
  assert.equal(a.total, spendBetween(entries, cur.from, cur.to).total);
  const b = modeSplit(entries, prev.from, prev.to);
  assert.deepEqual([b.cash, b.total], [11100, 11100]);
  assert.deepEqual(modeSplit([], cur.from, cur.to).pct, { cash: 0, upi: 0, credit: 0, debit: 0, unspecified: 0 });
});

// ---------- bulk set ----------
test('bulk set changes only the chosen expenses, and returns the old records for Undo', () => {
  const list = [e('2026-11-01', 1, 'food', { mode: 'unspecified' }), e('2026-11-02', 2, 'food', { mode: 'unspecified' }), e('2026-11-03', 3, 'food', { mode: 'cash' })];
  const r = bulkSetMode(list, [list[0].id, list[2].id], 'credit', 'i1');
  assert.deepEqual(r.entries.map((x) => [x.mode, x.instrumentId]), [['credit', 'i1'], ['unspecified', null], ['credit', 'i1']]);
  assert.deepEqual(r.before, [list[0], list[2]]);
  assert.equal(r.entries[1], list[1]);
  assert.equal(bulkSetMode(r.entries, [list[0].id], 'credit', 'i1').changed.length, 0); // already set: nothing to write
});

// ---------- instruments ----------
test('the second selector shows only with two or more cards for the mode, and starts on the last one used', () => {
  const inst = [{ id: 'c1', name: 'Credit card 1', mode: 'credit' }, { id: 'c2', name: 'Credit card 2', mode: 'credit' }, { id: 'd1', name: 'Debit card', mode: 'debit' }, { id: 'c3', name: 'Old', mode: 'credit', archived: true }];
  assert.deepEqual(instrumentChoice(inst, 'cash'), { list: [], id: null, show: false });
  const d = instrumentChoice(inst, 'debit');
  assert.deepEqual([d.id, d.show], ['d1', false]);
  const c = instrumentChoice(inst, 'credit', { credit: 'c2' });
  assert.deepEqual([c.list.map((x) => x.id), c.id, c.show], [['c1', 'c2'], 'c2', true]);
  assert.equal(instrumentChoice(inst, 'credit', { credit: 'c3' }).id, 'c1'); // the last one was archived: first active
});

test('card numbers are refused, with a clear message', () => {
  for (const bad of ['4111111111111111', '4111 1111 1111 1111', '4111-1111-1111-1111', 'HDFC 5500 0000 0000 0004', '123456789012']) {
    assert.equal(looksLikeCardNumber(bad), true, bad);
    assert.equal(nameProblem(bad), CARD_NUMBER_MESSAGE);
  }
  for (const ok of ['Credit card 1', 'Card ending 1234', 'Salary account 2', '12345678901']) assert.equal(nameProblem(ok), null, ok);
  assert.equal(nameProblem('  '), 'Enter a name.');
  assert.equal(nameProblem('x'.repeat(41)), 'Keep the name to 40 characters.');
});

// ---------- people ----------
const people = [
  { id: 'p1', name: 'Asha Rao', archived: false },
  { id: 'p2', name: 'Ravi', archived: false },
  { id: 'p3', name: 'Bala', archived: true },
  { id: 'p4', name: 'Sharath', archived: false },
];

test('people search: names starting with the text first (any word), then names containing it; archived left out', () => {
  assert.deepEqual(findPeople(people, '').map((p) => p.name), ['Asha Rao', 'Ravi', 'Sharath']);
  assert.deepEqual(findPeople(people, 'ra').map((p) => p.name), ['Asha Rao', 'Ravi', 'Sharath']); // "Rao" and "Ravi" start with it
  assert.deepEqual(findPeople(people, 'sha').map((p) => p.name), ['Sharath', 'Asha Rao']);
  assert.deepEqual(findPeople(people, 'bal').map((p) => p.name), []);
  assert.deepEqual(findPeople(people, 'bal', { includeArchived: true }).map((p) => p.name), ['Bala']);
});

test('people names: no blanks, no duplicates among active people (any case), renaming yourself is fine', () => {
  assert.equal(personNameProblem(people, ''), 'Enter a name.');
  assert.equal(personNameProblem(people, 'ravi'), 'Ravi is already in your list.');
  assert.equal(personNameProblem(people, 'Ravi', 'p2'), null);
  assert.equal(personNameProblem(people, 'Bala'), null); // only archived: a new Bala is allowed
});

test('merge moves every reference and removes the merged person', () => {
  const loans = [{ id: 'l1', personId: 'p2' }, { id: 'l2', personId: 'p1' }, { id: 'l3', personId: 'p2' }];
  const r = mergePeople(people, 'p2', 'p1', { loans });
  assert.deepEqual(r.people.map((p) => p.id), ['p1', 'p3', 'p4']);
  assert.deepEqual(r.refs.loans, [{ id: 'l1', personId: 'p1' }, { id: 'l3', personId: 'p1' }]);
  assert.throws(() => mergePeople(people, 'p1', 'p1'), /two different/);
  assert.throws(() => mergePeople(people, 'p1', 'nope'), /no longer exists/);
});
