import { test } from 'node:test';
import assert from 'node:assert/strict';
import { yearReview } from '../js/yearly.js';
import { makePeriods } from '../js/periods.js';
import { DEFAULT_PERIOD_SETTINGS, ensureCycles } from '../js/cycles.js';
import { spendBetween, monthSpend, monthToDate, progress } from '../js/insights.js';

let n = 0;
const e = (date, amount, categoryId = 'food', extra = {}) => ({ id: `e${n++}`, date, amount, categoryId, createdAt: n, ...extra });
const inc = (date, amount) => ({ id: `i${n++}`, date, amount, source: 'Salary', note: '' });
const ga = (goalId, date, amount) => ({ id: `a${n++}`, goalId, date, amount, bucketId: null });
const cats = [{ id: 'food', name: 'Groceries' }, { id: 'rent', name: 'Rent' }];
const goals = [{ id: 'g', name: 'Emergency fund', target: 0, buckets: [], archived: false }];

test('a partial calendar year: totals, rate, top categories, best and worst months, goal progress', () => {
  const P = makePeriods({ mode: 'month', today: '2026-04-20' });
  const r = yearReview({
    year: 2026, today: '2026-04-20', periodByKey: P.byKey, categories: cats, goals, snapshots: [],
    entries: [e('2026-01-10', 30000), e('2026-02-10', 50000, 'rent'), e('2026-03-10', 20000), e('2026-04-10', 10000), e('2025-12-31', 99999), e('2026-04-25', 77777)],
    income: [inc('2026-01-01', 100000), inc('2026-02-01', 100000), inc('2026-03-01', 100000), inc('2026-04-01', 100000)],
    goalAdds: [ga('g', '2025-12-15', 5000), ga('g', '2026-01-15', 10000), ga('g', '2026-02-15', 40000), ga('g', '2026-03-15', -5000)],
  });
  assert.equal(r.periods.length, 4); // January to April: the rest of the year hasn't started
  assert.ok(r.partial);
  assert.deepEqual([r.income, r.spent, r.saved, r.rate], [400000, 110000, 45000, 11]); // 25 Apr is after today: not counted
  assert.deepEqual(r.topCategories.map((c) => [c.category.name, c.amount]), [['Groceries', 60000], ['Rent', 50000]]);
  assert.deepEqual([r.best.key, r.best.saved, r.worst.key, r.worst.saved], ['2026-02', 40000, '2026-03', -5000]);
  assert.deepEqual(r.goals.map((x) => [x.goal.name, x.added, x.valueStart, x.valueEnd]), [['Emergency fund', 45000, 5000, 50000]]);
});

test('a year with no data says so; nothing divides by zero', () => {
  const P = makePeriods({ mode: 'month', today: '2026-04-20' });
  const r = yearReview({ year: 2025, today: '2026-04-20', periodByKey: P.byKey, categories: cats, goals, snapshots: [], entries: [], income: [], goalAdds: [] });
  assert.deepEqual([r.empty, r.periods.length, r.rate, r.best, r.worst, r.goals.length], [true, 12, null, null, null, 0]);
  const future = yearReview({ year: 2027, today: '2026-04-20', periodByKey: P.byKey, categories: cats, goals, snapshots: [], entries: [], income: [], goalAdds: [] });
  assert.deepEqual([future.empty, future.periods.length], [true, 0]);
});

test('in pay-cycle mode the year groups by cycle name: twelve cycles, the first starting in late December', () => {
  const S = DEFAULT_PERIOD_SETTINGS;
  const records = ensureCycles([], S, '2027-01-20', '2026-11-01').records;
  const P = makePeriods({ mode: 'cycle', settings: S, records, today: '2027-01-20' });
  const r = yearReview({ year: 2027, today: '2027-01-20', periodByKey: P.byKey, categories: cats, goals, snapshots: [], entries: [e('2026-12-31', 1000), e('2026-12-29', 7000)], income: [], goalAdds: [] });
  assert.equal(r.periods.length, 1);
  assert.deepEqual([r.periods[0].key, r.periods[0].period.from], ['2027-01', '2026-12-30']); // the January cycle starts 30 Dec 2026
  assert.equal(r.spent, 1000); // 31 Dec counts in the January cycle; 29 Dec in December's
  const y26 = yearReview({ year: 2026, today: '2027-01-20', periodByKey: P.byKey, categories: cats, goals, snapshots: [], entries: [], income: [], goalAdds: [] });
  assert.equal(y26.periods.length, 12);
});

test('an expense excluded from spending (a card bill) counts in no total, comparison or budget bar', () => {
  const entries = [e('2026-11-03', 40000), e('2026-11-05', 900000, 'rent', { excluded: true }), e('2026-10-03', 25000)];
  assert.equal(spendBetween(entries, '2026-11-01', '2026-11-30').total, 40000);
  assert.equal(monthSpend(entries, '2026-11').total, 40000);
  assert.deepEqual(monthToDate(entries, '2026-11-24').total, { cur: 40000, prev: 25000, diff: 15000, pct: 60 });
  assert.equal(progress({ rent: 100000 }, monthSpend(entries, '2026-11').byCat).rows[0].spent, 0);
});
