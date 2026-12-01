import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goalValue, slotValue, latestSnapshot, itemValue, netWorth, netWorthHistory, goalEta, STALE_DAYS } from '../js/values.js';

let n = 0;
const add = (goalId, date, amount, bucketId = null) => ({ id: `a${n++}`, goalId, date, amount, bucketId, note: '', createdAt: n });
const snap = (goalId, date, value, bucketId = null) => ({ id: `s${n++}`, goalId, date, value, bucketId, createdAt: n });
const goal = (over = {}) => ({ id: 'g', name: 'Fund', target: 0, targetDate: null, monthlyPlan: 0, buckets: [], archived: false, order: 0, ...over });

test('with no snapshot yet, the current value is what was put in, and there is no gain', () => {
  const v = goalValue(goal(), [add('g', '2026-09-01', 100000), add('g', '2026-10-01', -20000)], [], '9999-12-31', '2026-11-26');
  assert.deepEqual([v.contributed, v.value, v.gain, v.gainPct, v.hasValue, v.stale], [80000, 80000, 0, 0, false, false]);
});

test('a snapshot sets the value; gain or loss in ₹ and % (one decimal)', () => {
  const adds = [add('g', '2026-09-01', 100000), add('g', '2026-10-01', 100000)];
  const up = goalValue(goal(), adds, [snap('g', '2026-11-01', 208400)], '9999-12-31', '2026-11-26');
  assert.deepEqual([up.contributed, up.value, up.gain, up.gainPct], [200000, 208400, 8400, 4.2]);
  const down = goalValue(goal(), adds, [snap('g', '2026-11-01', 190000)], '9999-12-31', '2026-11-26');
  assert.deepEqual([down.gain, down.gainPct], [-10000, -5]);
});

test('money added after the snapshot counts on top of it', () => {
  const adds = [add('g', '2026-09-01', 100000), add('g', '2026-11-10', 50000), add('g', '2026-11-12', -5000)];
  const v = goalValue(goal(), adds, [snap('g', '2026-11-01', 110000)], '9999-12-31', '2026-11-26');
  assert.equal(v.value, 155000); // 110000 + 50000 − 5000
  assert.equal(v.contributed, 145000);
  assert.equal(v.gain, 10000);
  // An add on the snapshot's own day is assumed to be in the snapshot.
  assert.equal(slotValue({ goalId: 'g', bucketId: null, goalAdds: [add('g', '2026-11-01', 999)], snapshots: [snap('g', '2026-11-01', 5000)] }).value, 5000);
});

test('each bucket has its own value; the goal adds them up', () => {
  const g = goal({ buckets: [{ id: 'fd', name: 'FD' }, { id: 'mf', name: 'Mutual fund' }] });
  const adds = [add('g', '2026-09-01', 100000, 'fd'), add('g', '2026-09-01', 100000, 'mf')];
  const v = goalValue(g, adds, [snap('g', '2026-11-01', 107000, 'fd'), snap('g', '2026-11-01', 93000, 'mf')], '9999-12-31', '2026-11-26');
  assert.deepEqual(v.slots.map((s) => [s.bucketId, s.value]), [['fd', 107000], ['mf', 93000]]);
  assert.deepEqual([v.value, v.gain], [200000, 0]);
  // A bucket without a snapshot is worth what went into it.
  const half = goalValue(g, adds, [snap('g', '2026-11-01', 120000, 'fd')], '9999-12-31', '2026-11-26');
  assert.equal(half.value, 220000);
});

test('the latest snapshot wins; a later one on the same day replaces an earlier one', () => {
  const s = [snap('g', '2026-10-01', 1), snap('g', '2026-11-01', 2), snap('g', '2026-11-01', 3), snap('g', '2026-09-01', 4)];
  assert.equal(latestSnapshot(s, 'g', null).value, 3);
  assert.equal(latestSnapshot(s, 'g', null, '2026-10-15').value, 1);
  assert.equal(latestSnapshot(s, 'g', null, '2026-08-01'), null);
});

test(`a value older than ${STALE_DAYS} days is stale`, () => {
  const s = [snap('g', '2026-10-01', 1000)];
  const at = (today) => goalValue(goal(), [], s, '9999-12-31', today);
  assert.equal(at('2026-11-05').stale, false); // 35 days
  assert.equal(at('2026-11-06').stale, true); // 36 days
  assert.equal(at('2026-11-06').daysSince, 36);
  assert.equal(goalValue(goal(), [add('g', '2026-01-01', 5)], [], '9999-12-31', '2026-11-26').stale, false); // no value yet: not "stale"
});

test('net worth: goal values plus assets minus loans, as of a date, carrying the last known value forward', () => {
  const goals = [goal({ id: 'a' }), goal({ id: 'b' }), goal({ id: 'old', archived: true })];
  const goalAdds = [add('a', '2026-08-01', 100000), add('b', '2026-09-15', 50000), add('old', '2026-08-01', 999999)];
  const snapshots = [snap('a', '2026-09-30', 105000)];
  const items = [
    { id: 'car', name: 'Car', kind: 'asset', history: [{ date: '2026-08-01', value: 300000 }, { date: '2026-10-15', value: 280000 }], archived: false },
    { id: 'loan', name: 'Bike loan', kind: 'loan', history: [{ date: '2026-09-01', value: 120000 }], archived: false },
  ];
  const at = (asOf) => netWorth({ goals, goalAdds, snapshots, items, asOf });
  assert.deepEqual(at('2026-08-31'), { total: 400000, goals: 100000, assets: 300000, loans: 0, updated: '2026-08-01' });
  assert.equal(at('2026-09-30').total, 105000 + 50000 + 300000 - 120000);
  assert.equal(at('2026-10-31').total, 105000 + 50000 + 280000 - 120000); // October has no new snapshot: carried forward
  assert.equal(at('2026-10-31').updated, '2026-10-15');
  assert.equal(itemValue(items[1], '2026-08-31'), 0); // before the loan existed
  assert.equal(itemValue(items[1]), -120000);
});

test('net worth history per period (cycle), the current one as of today', () => {
  const periods = [{ key: '2026-09', from: '2026-08-28', to: '2026-09-28' }, { key: '2026-10', from: '2026-09-29', to: '2026-10-28' }, { key: '2026-11', from: '2026-10-29', to: '2026-11-26' }];
  const h = netWorthHistory({ goals: [goal()], goalAdds: [add('g', '2026-09-01', 1000), add('g', '2026-11-20', 500)], snapshots: [snap('g', '2026-10-10', 1200)], items: [], periods, today: '2026-11-21' });
  assert.deepEqual(h.map((r) => [r.key, r.asOf, r.total]), [['2026-09', '2026-09-28', 1000], ['2026-10', '2026-10-28', 1200], ['2026-11', '2026-11-21', 1700]]);
});

test('net worth: the running period counts everything recorded, so its point matches the total (and the Goals screen)', () => {
  const periods = [{ key: '2026-10', from: '2026-09-29', to: '2026-10-28' }, { key: '2026-11', from: '2026-10-29', to: '2026-11-26' }];
  const adds = [add('g', '2026-10-05', 1000), add('g', '2026-11-25', 300)]; // the second is dated after "today"
  const h = netWorthHistory({ goals: [goal()], goalAdds: adds, snapshots: [], items: [], periods, today: '2026-11-21' });
  const total = netWorth({ goals: [goal()], goalAdds: adds, snapshots: [], items: [] }).total;
  assert.deepEqual([h[0].total, h[1].total, total, goalValue(goal(), adds, []).value], [1000, 1300, 1300, 1300]);
  assert.equal(h[1].asOf, '2026-11-21');
});

// ---------- ETA ----------
const done = [['2026-07', '2026-06-29', '2026-07-29'], ['2026-08', '2026-07-30', '2026-08-27'], ['2026-09', '2026-08-28', '2026-09-28'], ['2026-10', '2026-09-29', '2026-10-28']].map(([key, from, to]) => ({ key, from, to }));
const nextKeys = (k) => Array.from({ length: k }, (_, i) => { const m = 11 + i + 1; return `${2026 + Math.floor((m - 1) / 12)}-${String(((m - 1) % 12) + 1).padStart(2, '0')}`; });

test('ETA: the average add over the last 3 completed periods sets the pace', () => {
  const g = goal({ target: 1000000, targetDate: '2027-06-30' });
  const adds = [add('g', '2026-07-05', 999999), add('g', '2026-08-05', 100000), add('g', '2026-09-05', 100000), add('g', '2026-10-05', 100000)];
  // Value 700000 (say), remaining 300000 at 100000 a period → 3 periods after November: February 2027.
  const r = goalEta({ goal: g, value: 700000, goalAdds: adds, completed: done, nextKeys });
  assert.deepEqual([r.state, r.pace, r.periods, r.periodsNeeded, r.etaKey, r.vsTarget], ['ok', 100000, 3, 3, '2027-02', 'before']);
  assert.equal(goalEta({ goal: { ...g, targetDate: '2027-02-15' }, value: 700000, goalAdds: adds, completed: done, nextKeys }).vsTarget, 'on');
  assert.equal(goalEta({ goal: { ...g, targetDate: '2026-12-31' }, value: 700000, goalAdds: adds, completed: done, nextKeys }).vsTarget, 'after');
  assert.equal(goalEta({ goal: { ...g, targetDate: null }, value: 700000, goalAdds: adds, completed: done, nextKeys }).vsTarget, null);
});

test('ETA with fewer than 3 periods of history uses what there is; under 2 is "not enough data yet"', () => {
  const g = goal({ target: 1000000 });
  const two = [add('g', '2026-09-05', 100000), add('g', '2026-10-05', 300000)];
  const r = goalEta({ goal: g, value: 400000, goalAdds: two, completed: done, nextKeys });
  assert.deepEqual([r.state, r.periods, r.pace, r.periodsNeeded], ['ok', 2, 200000, 3]);
  assert.deepEqual(goalEta({ goal: g, value: 1, goalAdds: [add('g', '2026-10-05', 100000)], completed: done, nextKeys }), { state: 'not-enough-data', periods: 1 });
  assert.deepEqual(goalEta({ goal: g, value: 0, goalAdds: [], completed: done, nextKeys }), { state: 'not-enough-data', periods: 0 });
  // Adds only in the current (incomplete) period don't make history yet.
  assert.equal(goalEta({ goal: g, value: 5, goalAdds: [add('g', '2026-11-05', 5)], completed: done, nextKeys }).state, 'not-enough-data');
});

test('ETA with zero or negative pace, a goal already reached, and a goal without a target', () => {
  const g = goal({ target: 1000000 });
  const flat = [add('g', '2026-08-05', 100000), add('g', '2026-09-05', -100000), add('g', '2026-10-05', 0.0 + 0)];
  assert.equal(goalEta({ goal: g, value: 0, goalAdds: flat.filter((a) => a.amount !== 0), completed: done, nextKeys }).state, 'no-pace');
  const down = [add('g', '2026-08-05', 100000), add('g', '2026-09-05', -300000), add('g', '2026-10-05', 50000)];
  assert.equal(goalEta({ goal: g, value: 0, goalAdds: down, completed: done, nextKeys }).state, 'no-pace');
  assert.deepEqual(goalEta({ goal: g, value: 1000000, goalAdds: down, completed: done, nextKeys }), { state: 'reached' });
  assert.deepEqual(goalEta({ goal: goal(), value: 5, goalAdds: down, completed: done, nextKeys }), { state: 'no-target' });
});
