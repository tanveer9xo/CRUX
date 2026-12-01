// Goal values, net worth and goal ETA. Pure: tests/values.test.js.
//   snapshot: { id, goalId, bucketId|null, value (paise, ≥ 0), date }   (what a goal or bucket was really worth that day)
//   netItem:  { id, name, kind: 'asset' | 'loan', history: [{ date, value (paise ≥ 0) }], archived }
// A goal's "slots" are its buckets plus the unassigned part (bucketId null). A slot's current value is its latest
// snapshot plus any money added or withdrawn after that snapshot's date; with no snapshot, it's what was put in.
// Snapshots, like goal adds, are never spending: nothing here is read by the spending maths.
import { daysBetween } from './dates.js';

export const STALE_DAYS = 35;
const slotOf = (x) => x.bucketId ?? null;
const sameSlot = (a, b) => (a ?? null) === (b ?? null);

export const slotsOf = (goal) => [...goal.buckets.map((b) => b.id), null];

/** The latest snapshot for a goal's slot on or before `asOf`, or null. Same-day ties: the one recorded last. */
export function latestSnapshot(snapshots, goalId, bucketId, asOf = '9999-12-31') {
  let best = null;
  for (const s of snapshots) {
    if (s.goalId !== goalId || !sameSlot(slotOf(s), bucketId) || s.date > asOf) continue;
    if (!best || s.date > best.date || (s.date === best.date && (s.createdAt ?? 0) >= (best.createdAt ?? 0))) best = s;
  }
  return best;
}

/** Value of one slot on a date: latest snapshot (≤ date) plus adds after it; or the adds up to that date. */
export function slotValue({ goalId, bucketId, goalAdds, snapshots, asOf = '9999-12-31' }) {
  const adds = goalAdds.filter((a) => a.goalId === goalId && sameSlot(slotOf(a), bucketId) && a.date <= asOf);
  const snap = latestSnapshot(snapshots, goalId, bucketId, asOf);
  const contributed = adds.reduce((t, a) => t + a.amount, 0);
  if (!snap) return { value: contributed, contributed, snapshot: null };
  const after = adds.filter((a) => a.date > snap.date).reduce((t, a) => t + a.amount, 0);
  return { value: snap.value + after, contributed, snapshot: snap };
}

/**
 * A goal's value: { contributed, value, gain, gainPct (one decimal, null when nothing was put in), slots, updated (latest
 * snapshot date or null), stale (latest snapshot older than 35 days), hasValue (any snapshot at all) }.
 */
export function goalValue(goal, goalAdds, snapshots, asOf = '9999-12-31', today = asOf) {
  const slots = slotsOf(goal).map((bucketId) => ({ bucketId, ...slotValue({ goalId: goal.id, bucketId, goalAdds, snapshots, asOf }) }));
  const contributed = slots.reduce((t, s) => t + s.contributed, 0);
  const value = slots.reduce((t, s) => t + s.value, 0);
  const dates = slots.map((s) => s.snapshot?.date).filter(Boolean).sort();
  const updated = dates.at(-1) ?? null;
  const gain = value - contributed;
  return {
    contributed, value, gain,
    gainPct: contributed > 0 ? Math.sign(gain) * Math.round(Math.abs(gain * 1000) / contributed) / 10 : null,
    slots: slots.filter((s) => s.bucketId !== null || s.contributed !== 0 || s.snapshot || !goal.buckets.length),
    updated,
    hasValue: !!updated,
    stale: !!updated && today !== '9999-12-31' && daysBetween(updated, today) > STALE_DAYS,
    daysSince: updated && today !== '9999-12-31' ? daysBetween(updated, today) : null,
  };
}

/** An extra item's value on a date (its latest history entry on or before it), signed: assets +, loans −. 0 before it existed. */
export function itemValue(item, asOf = '9999-12-31') {
  let v = null;
  for (const h of item.history) if (h.date <= asOf && (!v || h.date >= v.date)) v = h;
  if (!v) return 0;
  return item.kind === 'loan' ? -v.value : v.value;
}

/** Net worth on a date: every active goal's value plus assets minus loans. { total, goals, assets, loans, updated }. */
export function netWorth({ goals, goalAdds, snapshots, items, asOf = '9999-12-31' }) {
  let g = 0;
  let assets = 0;
  let loans = 0;
  const dates = [];
  for (const goal of goals) {
    if (goal.archived) continue;
    const v = goalValue(goal, goalAdds, snapshots, asOf);
    g += v.value;
    if (v.updated) dates.push(v.updated);
  }
  for (const it of items) {
    if (it.archived) continue;
    const v = itemValue(it, asOf);
    if (v > 0) assets += v; else loans -= v;
    const last = it.history.filter((h) => h.date <= asOf).map((h) => h.date).sort().at(-1);
    if (last) dates.push(last);
  }
  return { total: g + assets - loans, goals: g, assets, loans, updated: dates.sort().at(-1) ?? null };
}

/**
 * Net worth at the end of each period, oldest first: values carry forward. The period still running ends "now": it
 * counts everything recorded, as the Goals screen does (a goal add dated later this cycle included), so the last point
 * always matches the total shown above the chart.
 */
export function netWorthHistory({ goals, goalAdds, snapshots, items, periods, today }) {
  return periods.map((p) => {
    const ended = p.to < today;
    return { key: p.key, period: p, asOf: ended ? p.to : today, ...netWorth({ goals, goalAdds, snapshots, items, asOf: ended ? p.to : undefined }) };
  });
}

/**
 * When a goal with a target will be reached at its recent pace.
 *   pace: average net add per period over the last 3 completed periods (fewer if the goal is younger), from `periods`
 *         (completed periods, oldest first, each { key, from, to }), counting only periods since the first add.
 *   state: 'reached' | 'no-target' | 'not-enough-data' (under 2 periods of adds) | 'no-pace' (zero or negative pace)
 *          | 'ok' with { pace, periodsNeeded, etaKey (the period name, "YYYY-MM"), vsTarget: 'before' | 'on' | 'after' | null }
 * `nextKeys(n)` returns the names of the n periods after the current one (so ETA lands on a real cycle name).
 */
export function goalEta({ goal, value, goalAdds, completed, nextKeys }) {
  if (!(goal.target > 0)) return { state: 'no-target' };
  const remaining = goal.target - value;
  if (remaining <= 0) return { state: 'reached' };
  const own = goalAdds.filter((a) => a.goalId === goal.id);
  if (!own.length) return { state: 'not-enough-data', periods: 0 };
  const first = own.reduce((m, a) => (a.date < m ? a.date : m), own[0].date);
  const since = completed.filter((p) => p.to >= first);
  const used = since.slice(-3);
  if (used.length < 2) return { state: 'not-enough-data', periods: used.length };
  const total = own.filter((a) => a.date >= used[0].from && a.date <= used.at(-1).to).reduce((t, a) => t + a.amount, 0);
  const pace = Math.floor(total / used.length);
  if (pace <= 0) return { state: 'no-pace', pace, periods: used.length };
  const periodsNeeded = Math.ceil(remaining / pace);
  const etaKey = nextKeys(periodsNeeded).at(-1);
  const targetKey = goal.targetDate ? goal.targetDate.slice(0, 7) : null;
  return {
    state: 'ok', pace, periods: used.length, periodsNeeded, etaKey,
    vsTarget: targetKey ? (etaKey < targetKey ? 'before' : etaKey === targetKey ? 'on' : 'after') : null,
  };
}
