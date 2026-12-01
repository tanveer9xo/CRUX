// Year in review: income, spending, savings and goals across the twelve months (or pay cycles, named after
// months) of a year. A year still in progress counts up to today; a year with nothing in it says so.
import { h, icon, badge, bar } from '../ui.js';
import { formatINR } from '../money.js';
import { todayYmd, monthLabel, monthName } from '../dates.js';
import { yearReview } from '../yearly.js';
import { state, periods } from '../store.js';
import { setQuery } from '../router.js';
import { pageHead, emptyState } from './common.js';
import { unitWord } from './cyclesui.js';

export const name = 'year';
export const tab = null;
export const title = 'Year';

const money = (v, opts) => formatINR(v, { decimals: 'never', ...opts });

/** The first year with anything in it (expenses, income or goal adds), or this year. */
function firstYear(today) {
  const dates = [...state.entries, ...state.income, ...state.goalAdds].map((x) => x.date);
  return Number((dates.length ? dates.reduce((m, d) => (d < m ? d : m)) : today).slice(0, 4));
}

export function render({ query }) {
  const today = todayYmd();
  const thisYear = Number(today.slice(0, 4));
  const minYear = Math.min(firstYear(today), thisYear);
  const asked = Number(query.get('y'));
  const year = Number.isInteger(asked) && asked >= minYear && asked <= thisYear ? asked : thisYear;
  const P = periods();
  const unit = unitWord();
  const r = yearReview({ year, today, periodByKey: P.byKey, entries: state.entries, income: state.income, goalAdds: state.goalAdds, snapshots: state.snapshots, goals: state.goals, categories: state.categories });

  const nav = h('div', { class: 'month-nav' },
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Previous year, ${year - 1}`, disabled: year - 1 < minYear, onclick: () => setQuery({ y: String(year - 1) }) }, icon('left')),
    h('h2', { class: 'month-nav-label', 'aria-live': 'polite', id: 'year-label' }, String(year)),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Next year, ${year + 1}`, disabled: year + 1 > thisYear, onclick: () => setQuery({ y: String(year + 1) }) }, icon('right')));

  if (r.empty) {
    return h('div', { class: 'page year' }, pageHead('Year'), nav,
      emptyState(`Nothing recorded in ${year}`, 'Income, expenses and goal adds from this year will be summed up here.', null, 'calendar'));
  }

  // Start the table at the first period with anything in it (a year that began before CRUX was used, or before the
  // first entry, would otherwise open with rows of ₹0).
  const firstActive = r.periods.findIndex((p) => p.income || p.spent || p.saved);
  const rows = r.periods.slice(Math.max(0, firstActive));
  const first = rows[0];
  const last = rows.at(-1);
  const n = rows.length;
  const span = n === 1 ? monthName(first.key) : `${monthName(first.key)}–${monthName(last.key)}`;
  const counted = last.period.to > today ? `, the ${monthName(last.key)} ${unit} counted up to today` : '';
  const lede = !r.partial && n === 12
    ? `All of ${year}: 12 ${unit}s.`
    : `${year}${r.partial ? ' so far' : ''}: ${n} ${unit}${n === 1 ? '' : 's'} with data (${span})${counted}.`;
  const top = r.topCategories;
  const topMax = Math.max(1, ...top.map((t) => t.amount));

  return h('div', { class: 'page year' },
    pageHead('Year'),
    nav,
    h('p', { class: 'muted small lede', id: 'year-lede' }, lede),
    h('div', { class: 'year-tiles', id: 'year-tiles' },
      tile('Income', money(r.income), 'year-income'),
      tile('Spent', money(r.spent), 'year-spent'),
      tile('Saved to goals', money(r.saved, { sign: r.saved < 0 }), 'year-saved'),
      tile('Savings rate', r.rate === null ? '—' : `${r.rate}%`, 'year-rate', r.rate === null ? 'No income recorded' : 'Saved ÷ income')),

    r.best ? h('section', { class: 'card', 'aria-labelledby': 'h-best' },
      h('h2', { id: 'h-best' }, `Savings by ${unit}`),
      h('ul', { class: 'year-best plain-list' },
        h('li', { id: 'year-best' }, icon('trending-up', 'ic'), h('span', { class: 'grow' }, 'Best: ', h('strong', {}, periodName(r.best, unit))), h('span', { class: 'num strong' }, money(r.best.saved, { sign: r.best.saved < 0 }))),
        r.worst && r.worst.key !== r.best.key ? h('li', { id: 'year-worst' }, icon('trending-down', 'ic'), h('span', { class: 'grow' }, 'Lowest: ', h('strong', {}, periodName(r.worst, unit))), h('span', { class: 'num strong' }, money(r.worst.saved, { sign: r.worst.saved < 0 }))) : null)) : null,

    top.length ? h('section', { 'aria-labelledby': 'h-top' },
      h('h2', { id: 'h-top' }, 'Top categories'),
      h('div', { class: 'card' }, h('ul', { class: 'prog-list', id: 'year-top' }, top.map((t) => h('li', { class: 'prog-row' },
        h('div', { class: 'prog-top' }, badge(t.category), h('span', { class: 'cmp-name' }, t.category?.name ?? 'Deleted category'),
          h('span', { class: 'num strong' }, money(t.amount)), h('span', { class: 'num muted small' }, ` ${r.spent ? Math.round((t.amount * 100) / r.spent) : 0}%`)),
        bar('ok', (t.amount * 100) / topMax)))))) : null,

    r.goals.length ? h('section', { 'aria-labelledby': 'h-ygoals' },
      h('h2', { id: 'h-ygoals' }, `Goals in ${year}`),
      h('ul', { class: 'entry-list wrap-notes', id: 'year-goals' }, r.goals.map((g) => h('li', {}, h('a', { class: 'entry', href: `#/goal/${g.goal.id}` },
        badge(g.goal),
        h('span', { class: 'entry-text' }, h('span', { class: 'entry-cat' }, g.goal.name),
          h('span', { class: 'entry-note' }, `${money(g.valueStart)} → ${money(g.valueEnd)} · added ${money(g.added, { sign: true })}`)),
        h('span', { class: 'entry-amt num' }, money(g.valueEnd - g.valueStart, { sign: true })),
        icon('right', 'ic chev'))))),
      h('p', { class: 'muted small' }, 'Value at the start of the year → value now (or at year end), from your value updates where there are any.')) : null,

    h('section', { 'aria-labelledby': 'h-ytable' },
      h('h2', { id: 'h-ytable' }, `By ${unit}`),
      h('div', { class: 'card' }, h('table', { class: 'year-table num', id: 'year-table' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, unit === 'cycle' ? 'Cycle' : 'Month'), h('th', { scope: 'col' }, 'Income'), h('th', { scope: 'col' }, 'Spent'), h('th', { scope: 'col' }, 'Saved'))),
        h('tbody', {}, rows.map((p) => h('tr', {},
          h('th', { scope: 'row' }, monthName(p.key)),
          h('td', {}, money(p.income)), h('td', {}, money(p.spent)), h('td', { class: p.saved < 0 ? 'neg' : '' }, money(p.saved, { sign: p.saved < 0 })))))))));
}

const periodName = (row, unit) => (unit === 'cycle' ? `${monthLabel(row.key)} cycle` : monthLabel(row.key));

function tile(label, value, id, sub) {
  return h('div', { class: 'card tile' }, h('p', { class: 'muted small' }, label), h('p', { class: 'tile-amt num', id }, value), sub ? h('p', { class: 'muted small' }, sub) : null);
}
