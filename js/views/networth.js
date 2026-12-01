// Net worth: every goal's current value, plus optional assets and loans you add here. Values are only as fresh as
// their last update, and the screen says so. The trend is built from snapshots, carrying the last known value
// forward through periods that have none. Nothing here is spending.
import { h, icon, sheet, toast, badge, svgEl } from '../ui.js';
import { parseAmount, paiseToInput, formatINR, formatCompact } from '../money.js';
import { todayYmd, isYmd, dayLabel, monthLabel, monthName } from '../dates.js';
import { goalValue, itemValue, netWorth, netWorthHistory, STALE_DAYS } from '../values.js';
import { state, periods, saveNetItem, deleteNetItem, restoreNetItem } from '../store.js';
import { refresh } from '../router.js';
import { pageHead, emptyState } from './common.js';
import { unitWord } from './cyclesui.js';

export const name = 'networth';
export const tab = null;
export const title = 'Net worth';

const money = (v, opts) => formatINR(v, { decimals: 'never', ...opts });

export function render() {
  const today = todayYmd();
  const P = periods();
  const cur = P.current();
  const goals = state.goals.filter((g) => !g.archived);
  const items = state.netItems.filter((x) => !x.archived);
  // Same basis as the Goals screen: everything recorded (see netWorthHistory).
  const nw = netWorth({ goals, goalAdds: state.goalAdds, snapshots: state.snapshots, items });
  const hist = netWorthHistory({ goals, goalAdds: state.goalAdds, snapshots: state.snapshots, items, periods: P.ending(cur, 6), today });
  const anything = goals.length || items.length;
  const unit = unitWord();

  return h('div', { class: 'page networth' },
    pageHead('Net worth'),
    h('section', { class: 'card hero nw-hero', 'aria-labelledby': 'nw-total-label' },
      h('p', { class: 'muted small', id: 'nw-total-label' }, 'Net worth'),
      h('p', { class: 'hero-amt num', id: 'nw-total' }, money(nw.total)),
      h('p', { class: 'muted small', id: 'nw-asof' }, nw.updated
        ? `As of the last update (${dayLabel(nw.updated)}). Goals without a recorded value count what was put in.`
        : 'No values recorded yet: goals count what was put in. Update a goal’s current value to make this real.'),
      h('ul', { class: 'nw-parts' },
        h('li', {}, h('span', { class: 'muted' }, 'Goals'), h('span', { class: 'num strong' }, money(nw.goals))),
        h('li', {}, h('span', { class: 'muted' }, 'Other assets'), h('span', { class: 'num strong' }, money(nw.assets))),
        h('li', {}, h('span', { class: 'muted' }, 'Loans'), h('span', { class: 'num strong' }, nw.loans ? money(-nw.loans, { sign: true }) : money(0))))),

    anything ? h('section', { 'aria-labelledby': 'h-nw-trend' },
      h('h2', { id: 'h-nw-trend' }, `Last 6 ${unit}s`),
      h('div', { class: 'card' }, lineChart(hist, `Net worth, last 6 ${unit}s`)),
      h('p', { class: 'muted small' }, `Each point is the value at the end of that ${unit} (today, for this one), using the latest update before it.`)) : null,

    h('section', { 'aria-labelledby': 'h-nw-goals' },
      h('h2', { id: 'h-nw-goals' }, 'Goals'),
      goals.length ? h('ul', { class: 'entry-list' }, goals.map((g) => {
        const v = goalValue(g, state.goalAdds, state.snapshots, '9999-12-31', today);
        return h('li', {}, h('a', { class: 'entry', href: `#/goal/${g.id}` },
          badge(g),
          h('span', { class: 'entry-text' }, h('span', { class: 'entry-cat' }, g.name),
            h('span', { class: `entry-note${v.stale ? ' stale-text' : ''}` }, v.hasValue ? `Value as of ${dayLabel(v.updated)}${v.stale ? ` · over ${STALE_DAYS} days old` : ''}` : 'No value yet · what was put in')),
          h('span', { class: 'entry-amt num' }, money(v.value)),
          icon('right', 'ic chev')));
      })) : emptyState('No goals', 'Goals and their values make up most of net worth.', h('a', { class: 'btn', href: '#/goals' }, 'Open Goals'), 'target')),

    h('section', { 'aria-labelledby': 'h-nw-items' },
      h('h2', { id: 'h-nw-items' }, 'Other assets and loans'),
      items.length ? h('ul', { class: 'entry-list', id: 'nw-items' }, items.map((it) => {
        const last = it.history.at(-1);
        const v = itemValue(it);
        return h('li', {}, h('button', { class: 'entry', type: 'button', onclick: () => itemSheet(it), 'aria-label': `${it.name}, ${it.kind}, ${money(Math.abs(v))}. Update` },
          h('span', { class: `badge nw-kind nw-${it.kind}`, 'aria-hidden': 'true' }, icon(it.kind === 'loan' ? 'minus' : 'plus')),
          h('span', { class: 'entry-text' }, h('span', { class: 'entry-cat' }, it.name), h('span', { class: 'entry-note' }, `${it.kind === 'loan' ? 'Loan' : 'Asset'} · as of ${dayLabel(last.date)}`)),
          h('span', { class: 'entry-amt num' }, money(v, { sign: v < 0 })),
          icon('right', 'ic chev')));
      })) : h('p', { class: 'muted small' }, 'Optional: a savings account, a car, a home loan… Each has a name and a value you update now and then.'),
      h('button', { class: 'btn btn-wide', type: 'button', id: 'nw-add', onclick: () => itemSheet(null) }, icon('plus'), 'Add an asset or loan')));
}

/** Add or update an asset or loan. Updating keeps its history: a new value on a date is a new point. */
function itemSheet(item) {
  let kind = item?.kind ?? 'asset';
  sheet(item ? item.name : 'Add an asset or loan', (close) => {
    const err = h('p', { class: 'form-error', role: 'alert' });
    const nameIn = h('input', { class: 'input', id: 'nw-name', type: 'text', maxlength: '40', placeholder: 'Name (e.g. Savings account)', value: item?.name ?? '', autofocus: !item, 'aria-label': 'Name' });
    const valueIn = h('input', {
      class: 'input amount-small num', id: 'nw-value', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0', autofocus: !!item,
      value: item ? paiseToInput(item.history.at(-1).value) : '', 'aria-label': 'Value in rupees',
      oninput: () => { valueIn.value = valueIn.value.replace(/[^\d.,]/g, ''); err.textContent = ''; },
    });
    const dateIn = h('input', { class: 'input', id: 'nw-date', type: 'date', value: todayYmd(), max: todayYmd(), 'aria-label': 'Value date' });
    const seg = h('div', { class: 'segmented seg2', role: 'radiogroup', 'aria-label': 'Asset or loan' });
    const drawSeg = () => seg.replaceChildren(...[['asset', 'Asset (+)'], ['loan', 'Loan (−)']].map(([k, label]) => h('button', {
      class: 'seg', type: 'button', role: 'radio', id: `nw-${k}`, 'aria-checked': String(kind === k), onclick: () => { kind = k; drawSeg(); },
    }, label)));
    drawSeg();
    const save = async () => {
      const nm = nameIn.value.trim();
      if (!nm) { err.textContent = 'Give it a name.'; nameIn.focus(); return; }
      const p = parseAmount(valueIn.value);
      if (p === null || p < 0 || valueIn.value.trim() === '') { err.textContent = 'Enter a value (₹0 or more).'; valueIn.focus(); return; }
      if (!isYmd(dateIn.value) || dateIn.value > todayYmd()) { err.textContent = 'Pick a date up to today.'; return; }
      await saveNetItem({ id: item?.id, name: nm, kind, value: p, date: dateIn.value });
      close();
      refresh();
      toast(`${item ? 'Updated' : 'Added'} ${nm}: ${formatINR(p)}`);
    };
    return h('form', { class: 'sheet-body', novalidate: true, onsubmit: (e) => { e.preventDefault(); save(); } },
      seg, nameIn,
      h('label', { class: 'amount-wrap amount-wrap-small', for: 'nw-value' }, h('span', { class: 'rupee', 'aria-hidden': 'true' }, '₹'), valueIn),
      err,
      h('div', { class: 'field-row' }, h('label', { for: 'nw-date', class: 'muted small' }, 'As of'), dateIn),
      item && item.history.length > 1 ? h('p', { class: 'muted small' }, `Earlier: ${item.history.slice(0, -1).slice(-3).reverse().map((x) => `${formatINR(x.value)} on ${dayLabel(x.date)}`).join(' · ')}`) : null,
      h('button', { class: 'btn btn-primary btn-big', type: 'submit', id: 'nw-save' }, icon('check'), item ? 'Save new value' : 'Add'),
      item ? h('button', {
        class: 'btn btn-ghost-danger', type: 'button', id: 'nw-delete',
        onclick: async () => {
          const gone = await deleteNetItem(item.id);
          close();
          refresh();
          toast(`Deleted ${gone.name}`, { action: 'Undo', onAction: async () => { await restoreNetItem(gone); refresh(); } });
        },
      }, icon('trash'), 'Delete') : null);
  });
}

/**
 * A single-series line chart (no legend: the heading names it). 2px line, 8px markers, the latest value labelled;
 * tap or hover a point to read it. A zero line appears when values cross it. A hidden table carries every value.
 */
function lineChart(hist, label) {
  const W = 300;
  const H = 150;
  const top = 22;
  const bottom = 20;
  const side = 20;
  const vals = hist.map((x) => x.total);
  let lo = Math.min(0, ...vals);
  let hi = Math.max(0, ...vals);
  if (hi === lo) hi = lo + 100;
  const y = (v) => top + (1 - (v - lo) / (hi - lo)) * (H - top - bottom);
  const x = (i) => side + (i * (W - 2 * side)) / Math.max(1, hist.length - 1);
  const readout = h('p', { class: 'chart-readout num', 'aria-hidden': 'true' }, `${monthLabel(hist.at(-1).key, { short: true })}: ${formatINR(vals.at(-1), { decimals: 'never' })}`);
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart line-chart', role: 'img', 'aria-label': label });
  svg.append(svgEl('line', { x1: 0, x2: W, y1: y(0) + 0.5, y2: y(0) + 0.5, class: 'axis' }));
  svg.append(svgEl('polyline', { points: hist.map((_, i) => `${x(i)},${y(vals[i])}`).join(' '), class: 'nw-line', fill: 'none' }));
  const guide = svgEl('line', { x1: x(hist.length - 1), x2: x(hist.length - 1), y1: top - 6, y2: H - bottom, class: 'guide' });
  svg.append(guide);
  const dots = [];
  hist.forEach((p, i) => {
    const dot = svgEl('circle', { cx: x(i), cy: y(vals[i]), r: 4, class: 'nw-dot' });
    dots.push(dot);
    const hit = svgEl('rect', { x: x(i) - (W - 2 * side) / (2 * Math.max(1, hist.length - 1)), y: 0, width: (W - 2 * side) / Math.max(1, hist.length - 1), height: H, fill: 'transparent', class: 'hit' });
    const pick = () => {
      readout.textContent = `${monthLabel(p.key, { short: true })}: ${formatINR(vals[i], { decimals: 'never' })}${p.updated ? ` · values as of ${dayLabel(p.updated)}` : ''}`;
      guide.setAttribute('x1', x(i));
      guide.setAttribute('x2', x(i));
      dots.forEach((d, j) => d.classList.toggle('on', j === i));
    };
    hit.addEventListener('pointerenter', pick);
    hit.addEventListener('click', pick);
    svg.append(dot, hit, svgEl('text', { x: x(i), y: H - 4, class: 'tick', 'text-anchor': 'middle' }, monthName(p.key)));
  });
  dots.at(-1).classList.add('on');
  svg.append(svgEl('text', { x: x(hist.length - 1), y: y(vals.at(-1)) - 9, class: 'val', 'text-anchor': 'end' }, formatCompact(vals.at(-1))));
  const table = h('div', { class: 'sr-only' }, h('table', {}, h('caption', {}, label),
    h('tbody', {}, hist.map((p, i) => h('tr', {}, h('th', { scope: 'row' }, monthLabel(p.key)), h('td', {}, formatINR(vals[i])))))));
  return h('div', { class: 'chart-wrap' }, readout, svg, table);
}

