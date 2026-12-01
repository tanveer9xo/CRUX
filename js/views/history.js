// History: one period (month or pay cycle) at a time, or all of them while searching; by category; grouped by day.
import { h, icon, badge, sheet, toast } from '../ui.js';
import { formatINR } from '../money.js';
import { monthOf, todayYmd, dayLabel, isMonth, monthLabel } from '../dates.js';
import { groupByDay } from '../insights.js';
import { state, catById, periods, setEntriesMode, restoreEntries } from '../store.js';
import { MODES, UNSPECIFIED, ALL_MODE_IDS, modeInfo, activeInstruments } from '../modes.js';
import { setQuery, refresh } from '../router.js';
import { entryRow, emptyState, pageHead } from './common.js';
import { periodNav, unitWord } from './cyclesui.js';

export const name = 'history';
export const tab = 'history';
export const title = 'History';

let query = ''; // kept while moving between months; not put in the URL
let selecting = false; // History → Select: tick expenses, then set their payment mode at once
let picked = new Set();

export function render({ query: q }) {
  const P = periods();
  const per = isMonth(q.get('m')) ? P.byKey(q.get('m')) : P.current();
  const month = per.key;
  const cat = q.get('c') && catById(q.get('c')) ? q.get('c') : null;
  const allMonths = q.get('all') === '1';
  const pm = ALL_MODE_IDS.includes(q.get('pm')) ? q.get('pm') : null; // payment-mode filter
  let shown = [];

  const list = h('div', { class: 'history-list' });
  const summary = h('p', { class: 'muted small', 'aria-live': 'polite' });

  const draw = () => {
    const needle = query.trim().toLowerCase();
    // The Unspecified filter covers every cycle: it's for giving older expenses a mode, wherever they are.
    const scopeAll = (allMonths && needle) || pm === 'unspecified';
    const rows = state.entries.filter((e) => (scopeAll || (e.date >= per.from && e.date <= per.to))
      && (!cat || e.categoryId === cat)
      && (!pm || e.mode === pm)
      && (!needle || e.note.toLowerCase().includes(needle) || (catById(e.categoryId)?.name ?? '').toLowerCase().includes(needle)));
    const total = rows.reduce((a, e) => a + (e.excluded ? 0 : e.amount), 0);
    shown = rows;
    for (const id of [...picked]) if (!rows.some((e) => e.id === id)) picked.delete(id);
    summary.textContent = `${rows.length} ${rows.length === 1 ? 'expense' : 'expenses'} · ${formatINR(total)}${scopeAll ? ` · all ${unitWord()}s` : ''}`;
    drawBar();
    const days = groupByDay(rows);
    list.replaceChildren(days.length
      ? h('div', {}, days.map((d) => h('section', { class: 'day' },
        h('h3', { class: 'day-head' }, h('span', {}, dayLabel(d.date), scopeAll ? ` ${d.date.slice(0, 4)}` : ''), h('span', { class: 'num' }, formatINR(d.total))),
        h('ul', { class: 'entry-list' }, d.entries.map((e) => entryRow(e, { select: selecting ? sel : null }))))))
      : needle || cat || pm
        ? emptyState('Nothing matches', needle && !scopeAll ? 'Try searching all months.' : 'Try another category or clear the filter.', null, 'search')
        : emptyState(`No expenses in ${per.kind === 'cycle' ? `the ${monthLabel(month)} cycle` : monthLabel(month)}`, 'Expenses you add show up here, by day.', h('a', { class: 'btn btn-primary', href: '#/add' }, icon('plus'), 'Add an expense'), 'list'));
    scopeBtn.hidden = !needle;
  };

  const search = h('input', {
    type: 'search', class: 'input search-input', placeholder: 'Search notes', 'aria-label': 'Search notes', value: query, enterkeyhint: 'search',
    oninput: () => { query = search.value; draw(); },
  });
  const scopeBtn = h('button', {
    class: 'chip chip-small', type: 'button', 'aria-pressed': String(allMonths),
    onclick: () => setQuery({ all: allMonths ? null : '1' }),
  }, `All ${unitWord()}s`);

  const filters = h('div', { class: 'chips chips-scroll', role: 'group', 'aria-label': 'Filter by category' },
    h('button', { class: 'chip chip-small', type: 'button', 'aria-pressed': String(!cat), onclick: () => setQuery({ c: null }) }, 'All'),
    state.categories.filter((c) => !c.archived || state.entries.some((e) => e.categoryId === c.id)).map((c) =>
      h('button', { class: 'chip chip-small', type: 'button', 'aria-pressed': String(c.id === cat), onclick: () => setQuery({ c: c.id === cat ? null : c.id }) },
        badge(c, 'badge badge-small'), c.name)));

  const unspecified = state.entries.filter((e) => e.mode === 'unspecified').length;
  const modeFilters = h('div', { class: 'chips chips-scroll', role: 'group', 'aria-label': 'Filter by payment mode', id: 'mode-filter' },
    h('button', { class: 'chip chip-small', type: 'button', 'aria-pressed': String(!pm), onclick: () => setQuery({ pm: null }) }, 'All modes'),
    [...MODES, UNSPECIFIED].filter((m) => m.id !== 'unspecified' || unspecified).map((m) => h('button', {
      class: 'chip chip-small', type: 'button', 'aria-pressed': String(m.id === pm), dataset: { pm: m.id }, onclick: () => setQuery({ pm: m.id === pm ? null : m.id }),
    }, icon(m.icon, 'ic ic-sm'), m.label, m.id === 'unspecified' ? h('span', { class: 'muted' }, ` ${unspecified}`) : null)));

  // Select mode: tick rows, then "Set mode" for all of them (with Undo).
  const sel = { checked: (id) => picked.has(id), toggle: (id) => { if (picked.has(id)) picked.delete(id); else picked.add(id); draw(); } };
  const bar = h('div', { class: 'select-bar', id: 'select-bar' });
  function drawBar() {
    bar.replaceChildren(...[...(selecting ? [
      h('span', { class: 'grow strong', 'aria-live': 'polite', id: 'picked-count' }, `${picked.size} selected`),
      h('button', { class: 'btn btn-small', type: 'button', id: 'select-all', onclick: () => { const all = shown.every((e) => picked.has(e.id)); picked = all ? new Set() : new Set(shown.map((e) => e.id)); draw(); } }, shown.length && shown.every((e) => picked.has(e.id)) ? 'None' : 'All'),
      h('button', { class: 'btn btn-small btn-primary', type: 'button', id: 'set-mode', disabled: !picked.size, onclick: () => setModeSheet([...picked]) }, 'Set mode'),
      h('button', { class: 'btn btn-small', type: 'button', id: 'select-done', onclick: () => { selecting = false; picked = new Set(); draw(); } }, 'Done'),
    ] : [
      h('span', { class: 'grow' }),
      pm === 'unspecified' ? h('p', { class: 'muted small grow' }, 'Older expenses have no mode yet: select them and set one.') : null,
      h('button', { class: 'btn btn-small', type: 'button', id: 'select-btn', disabled: !shown.length, onclick: () => { selecting = true; picked = pm === 'unspecified' ? new Set(shown.map((e) => e.id)) : new Set(); draw(); } }, icon('check', 'ic ic-sm'), 'Select'),
    ])].filter(Boolean)); // replaceChildren would print a null as the text "null"
  }

  const page = h('div', { class: 'page history' },
    pageHead('History'),
    periodNav(per, (m) => setQuery({ m }), { maxKey: P.current().key }),
    h('div', { class: 'search-row' }, icon('search', 'ic search-ic'), search, scopeBtn),
    filters,
    modeFilters,
    cat ? h('p', { class: 'filter-note' }, badge(catById(cat), 'badge badge-small'), ` ${catById(cat).name} only`) : null,
    h('div', { class: 'summary-row' }, summary, bar),
    list);
  draw();
  return page;
}

export function after(main) {
  main.querySelector('.chips-scroll [aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}

/** Set the payment mode (and card or account) of the selected expenses, with Undo. */
function setModeSheet(ids) {
  let mode = null;
  let inst = null;
  sheet(`Set mode for ${ids.length} ${ids.length === 1 ? 'expense' : 'expenses'}`, (close) => {
    const err = h('p', { class: 'form-error', role: 'alert' });
    const modes = h('div', { class: 'mode-row', role: 'radiogroup', 'aria-label': 'Payment mode', id: 'bulk-mode' });
    const insts = h('div', { class: 'chips inst-row', role: 'radiogroup', 'aria-label': 'Card or account', id: 'bulk-inst' });
    const draw = () => {
      modes.replaceChildren(...[...MODES, UNSPECIFIED].map((m) => h('button', {
        class: 'chip chip-small mode-chip', type: 'button', role: 'radio', 'aria-checked': String(m.id === mode), 'aria-label': m.label, dataset: { mode: m.id },
        onclick: () => { mode = m.id; inst = null; const l = activeInstruments(state.instruments, mode); if (l.length === 1) inst = l[0].id; err.textContent = ''; draw(); },
      }, icon(m.icon, 'ic ic-sm'), h('span', {}, m.short))));
      const list = mode && mode !== 'unspecified' ? activeInstruments(state.instruments, mode) : [];
      insts.hidden = list.length < 2;
      insts.replaceChildren(...list.map((x) => h('button', { class: 'chip chip-small', type: 'button', role: 'radio', 'aria-checked': String(x.id === inst), dataset: { inst: x.id }, onclick: () => { inst = x.id; draw(); } }, x.name)));
    };
    draw();
    return h('div', { class: 'sheet-body' },
      modes, insts, err,
      h('button', { class: 'btn btn-primary btn-big', type: 'button', id: 'bulk-save', onclick: async () => {
        if (!mode) { err.textContent = 'Pick a payment mode.'; return; }
        const before = await setEntriesMode(ids, mode, inst);
        close();
        selecting = false;
        picked = new Set();
        refresh();
        toast(`Set ${ids.length} ${ids.length === 1 ? 'expense' : 'expenses'} to ${modeInfo(mode).label}`, { action: 'Undo', onAction: async () => { await restoreEntries(before); refresh(); toast('Restored'); } });
      } }, icon('check'), 'Set mode'));
  });
}
