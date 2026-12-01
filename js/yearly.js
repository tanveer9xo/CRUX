// The yearly review, grouped by period name (calendar months, or pay cycles named after a month: a year always has
// twelve). Pure: tests/yearly.test.js. Excluded expenses don't count as spending; goal adds and income are their own.
import { spendBetween } from './insights.js';
import { receivedBetween, goalNetBetween, savingsRate } from './income.js';
import { goalValue } from './values.js';

/**
 * { year, periods: [{ key, period, income, spent, saved, rate }], income, spent, saved, rate, topCategories, best, worst,
 *   goals: [{ goal, added, valueStart, valueEnd }], partial, empty }
 * `periodByKey(key)` gives a period for "YYYY-MM"; only periods that have started by `today` are included.
 */
export function yearReview({ year, today, periodByKey, entries, income, goalAdds, snapshots, goals, categories }) {
  const keys = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const periods = keys.map((k) => periodByKey(k)).filter((p) => p.from <= today);
  const rows = periods.map((p) => {
    const to = p.to < today ? p.to : today;
    const inc = receivedBetween(income, p.from, to);
    const saved = goalNetBetween(goalAdds, p.from, to);
    return { key: p.key, period: p, income: inc, spent: spendBetween(entries, p.from, to).total, saved, rate: savingsRate(saved, inc) };
  });
  const sum = (k) => rows.reduce((t, r) => t + r[k], 0);
  const from = periods[0]?.from;
  const to = periods.length ? (periods.at(-1).to < today ? periods.at(-1).to : today) : null;
  const byCat = from ? spendBetween(entries, from, to).byCat : {};
  const name = Object.fromEntries(categories.map((c) => [c.id, c]));
  const topCategories = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, amount]) => ({ category: name[id], categoryId: id, amount }));
  const withActivity = rows.filter((r) => r.income || r.spent || r.saved);
  const best = withActivity.length ? withActivity.reduce((a, b) => (b.saved > a.saved ? b : a)) : null;
  const worst = withActivity.length > 1 ? withActivity.reduce((a, b) => (b.saved < a.saved ? b : a)) : null;
  const dayBefore = from ? new Date(Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8) - 1)).toISOString().slice(0, 10) : null;
  const goalRows = from ? goals.filter((g) => !g.archived || goalAdds.some((a) => a.goalId === g.id && a.date >= from && a.date <= to)).map((g) => ({
    goal: g,
    added: goalAdds.filter((a) => a.goalId === g.id && a.date >= from && a.date <= to).reduce((t, a) => t + a.amount, 0),
    valueStart: goalValue(g, goalAdds, snapshots, dayBefore).value,
    valueEnd: goalValue(g, goalAdds, snapshots, to).value,
  })).filter((r) => r.added || r.valueStart || r.valueEnd) : [];
  const totalIncome = sum('income');
  return {
    year, periods: rows, income: totalIncome, spent: sum('spent'), saved: sum('saved'), rate: savingsRate(sum('saved'), totalIncome),
    topCategories, best, worst, goals: goalRows,
    partial: periods.length < 12 || (periods.at(-1)?.to ?? '') > today,
    empty: !withActivity.length,
  };
}
