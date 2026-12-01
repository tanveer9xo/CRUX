// Quick add / edit. Three taps: + (opens with the amount field focused), a category chip, Save; or +, a template, Save.
// The payment mode starts on the last one used, so it needs no tap.
import { h, icon, toast, confirmDialog, badge, sheet } from '../ui.js';
import { parseAmount, paiseToInput, formatINR } from '../money.js';
import { todayYmd, addDays, isYmd } from '../dates.js';
import { state, saveEntry, deleteEntry, restoreEntry, activeCategories, catById, restoreBill, activeTemplates, saveTemplate, deleteTemplate, restoreTemplate, pastNotes, noteMode, instrumentById } from '../store.js';
import { MODES, isMode, modeInfo, instrumentChoice, countsByDefault, isCardBillCategory } from '../modes.js';
import { dayLabel } from '../dates.js';
import { go, goBack, refresh } from '../router.js';
import { requestPersistence } from '../pwa.js';
import { emptyState } from './common.js';

export const name = 'add';
export const tab = 'add';
export const isEditor = true;
export let title = 'Add';
let focusAmount = true;

export function render({ params }) {
  const editing = params.id ? state.entries.find((e) => e.id === params.id) : null;
  // "Mark paid" on a bill that logs expenses lands here once, with the amount and category filled in.
  const pre = !editing ? state.prefill : null;
  state.prefill = null;
  focusAmount = !(pre && pre.amount);
  title = editing ? 'Edit' : pre ? 'Log payment' : 'Add';
  if (params.id && !editing) {
    return h('div', { class: 'page' }, emptyState('This expense no longer exists', null, h('a', { class: 'btn', href: '#/' }, 'Home')));
  }

  const cats = activeCategories();
  if (editing && !cats.some((c) => c.id === editing.categoryId) && catById(editing.categoryId)) cats.push(catById(editing.categoryId));
  if (!cats.length) {
    return h('div', { class: 'page' }, emptyState('No categories', 'Add a category in Plan first.', h('a', { class: 'btn', href: '#/plan' }, 'Open Plan')));
  }

  let selected = editing?.categoryId ?? (pre?.categoryId && catById(pre.categoryId) && !catById(pre.categoryId).archived ? pre.categoryId : null);
  const today = todayYmd();
  const err = h('p', { class: 'form-error', role: 'alert' });

  const amount = h('input', {
    id: 'amount', class: 'amount-input num', type: 'text', inputmode: 'decimal', enterkeyhint: 'done',
    autocomplete: 'off', placeholder: '0', 'aria-label': 'Amount in rupees', 'aria-describedby': 'amount-err',
    value: editing ? paiseToInput(editing.amount) : pre?.amount ? paiseToInput(pre.amount) : '',
    oninput: () => { amount.value = amount.value.replace(/[^\d.,]/g, ''); err.textContent = ''; },
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } },
  });
  err.id = 'amount-err';

  const chips = h('div', { class: 'chips cat-grid', role: 'radiogroup', 'aria-label': 'Category' },
    cats.map((c) => h('button', {
      class: 'chip', type: 'button', role: 'radio', 'aria-checked': String(c.id === selected), dataset: { id: c.id },
      onclick: () => { pickCat(c.id); err.textContent = ''; },
    }, badge(c, 'badge badge-small'), h('span', { class: 'chip-label' }, c.name.split('/').flatMap((part, i) => (i ? ['/', h('wbr'), part] : [part]))), icon('check', 'ic ic-sm chip-check'))));

  const date = h('input', { id: 'date', type: 'date', class: 'input', value: editing?.date ?? today, required: true, onchange: () => syncDay() });
  const dayBtns = [['Today', today], ['Yesterday', addDays(today, -1)]].map(([label, d]) =>
    h('button', { class: 'chip chip-small', type: 'button', 'aria-pressed': 'false', onclick: () => { date.value = d; syncDay(); } }, label));
  const syncDay = () => dayBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(date.value === [today, addDays(today, -1)][i])));
  syncDay();

  // Note autocomplete: the browser's own suggestions from past notes (a <datalist>; nothing leaves the device). Picking
  // a past note also brings back the mode it was paid with, unless a mode was already chosen here.
  const notes = h('datalist', { id: 'note-list' }, pastNotes().map((n) => h('option', { value: n })));
  const note = h('input', {
    id: 'note', type: 'text', class: 'input', maxlength: '200', placeholder: 'Note (optional)', list: 'note-list', autocomplete: 'off', value: editing?.note ?? pre?.note ?? '', enterkeyhint: 'done',
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } },
    oninput: () => { const m = !modeTouched && !editing ? noteMode(note.value) : null; if (m) setMode(m.mode, m.instrumentId); },
  });

  // Payment mode: four chips under the categories, starting on the last mode used, so it needs no tap. An edited
  // expense keeps its own (an older one may be Unspecified until a mode is picked).
  let mode = editing?.mode ?? state.lastMode;
  let instrumentId = editing ? editing.instrumentId ?? null : undefined; // undefined: the default for the mode
  let modeTouched = false;
  const modeBtns = MODES.map((m) => h('button', {
    class: 'chip chip-small mode-chip', type: 'button', role: 'radio', 'aria-checked': String(m.id === mode), 'aria-label': m.label, dataset: { mode: m.id },
    onclick: () => { modeTouched = true; setMode(m.id); },
  }, icon(m.icon, 'ic ic-sm'), h('span', {}, m.short)));
  const modeRow = h('div', { class: 'mode-row', role: 'radiogroup', 'aria-label': 'Paid by', id: 'mode' }, modeBtns);
  const modeNote = h('p', { class: 'muted small', id: 'mode-note' });
  // A second, small selector only when the mode has two or more named cards or accounts (Settings → Payment methods).
  const instRow = h('div', { class: 'chips inst-row', role: 'radiogroup', 'aria-label': 'Card or account', id: 'instrument' });
  const drawInst = () => {
    const c = instrumentChoice(state.instruments, mode, state.lastInstruments);
    const own = editing?.instrumentId && editing.mode === mode ? instrumentById(editing.instrumentId) : null;
    const list = own && !c.list.includes(own) ? [...c.list, own] : c.list;
    if (instrumentId === undefined || (instrumentId !== null && !list.some((x) => x.id === instrumentId))) instrumentId = c.id;
    instRow.hidden = list.length < 2;
    instRow.replaceChildren(...list.map((x) => h('button', {
      class: 'chip chip-small', type: 'button', role: 'radio', 'aria-checked': String(x.id === instrumentId), dataset: { inst: x.id },
      onclick: () => { instrumentId = x.id; modeTouched = true; drawInst(); },
    }, x.name)));
    modeNote.textContent = mode === 'unspecified' ? 'Payment mode: unspecified. Pick one to set it.' : '';
  };
  const setMode = (id, inst) => {
    mode = id;
    instrumentId = inst ?? undefined; // undefined: the mode's default (its only card, or the last one used)
    modeBtns.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === id)));
    drawInst();
  };
  drawInst();

  // Count in spending: on unless the category says otherwise (CC Payment: off), or the expense was saved without it.
  let countTouched = !!editing;
  const counted = h('input', { type: 'checkbox', id: 'counted', checked: editing ? !editing.excluded : true, onchange: () => { countTouched = true; drawCount(); } });
  const countHint = h('span', { class: 'muted small block', id: 'count-hint' });
  const drawCount = () => {
    const cat = catById(selected);
    countHint.textContent = counted.checked ? 'Counts toward budgets, totals and trends' : isCardBillCategory(cat) ? 'Card bill: not counted as spending (its purchases are logged one by one)' : 'Not counted as spending';
  };
  const asTemplate = editing ? null : h('input', { type: 'checkbox', id: 'as-template' });

  const pickCat = (id) => {
    selected = id;
    chips.querySelectorAll('.chip').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.id === id)));
    if (!countTouched) counted.checked = countsByDefault(catById(id));
    drawCount();
  };
  if (selected && !editing) counted.checked = countsByDefault(catById(selected));
  drawCount();
  // One-tap templates (new expenses only): fill everything, so the next tap is Save.
  const templates = editing || pre ? [] : activeTemplates();
  const tplRow = templates.length ? h('div', { class: 'chips chips-scroll tpl-row', role: 'group', 'aria-label': 'Templates', id: 'templates' },
    templates.map((t) => h('button', {
      class: 'chip chip-small tpl', type: 'button', dataset: { tpl: t.id },
      onclick: (e) => {
        amount.value = paiseToInput(t.amount);
        pickCat(t.categoryId);
        note.value = t.note;
        if (isMode(t.mode)) { modeTouched = true; setMode(t.mode, t.instrumentId); }
        err.textContent = '';
        tplRow.querySelectorAll('.tpl').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
      },
    }, badge(catById(t.categoryId), 'badge badge-small'), h('span', { class: 'num' }, formatINR(t.amount)), ` ${t.note || catById(t.categoryId).name}`)),
    h('button', { class: 'chip chip-small', type: 'button', id: 'tpl-manage', onclick: manageTemplates }, icon('edit', 'ic ic-sm'), 'Edit')) : null;

  let saving = false;
  async function save() {
    if (saving) return;
    const paise = parseAmount(amount.value);
    if (!paise) { err.textContent = 'Enter an amount above ₹0.'; amount.focus(); return; }
    if (!selected) { err.textContent = 'Pick a category.'; return; }
    if (!isYmd(date.value)) { err.textContent = 'Pick a date.'; return; }
    saving = true;
    try {
      const entry = await saveEntry({ id: editing?.id, amount: paise, categoryId: selected, date: date.value, note: note.value, mode, instrumentId: instrumentId ?? null, excluded: !counted.checked });
      const tpl = asTemplate?.checked ? await saveTemplate(entry) : null;
      if (state.entries.length === 1) requestPersistence();
      goBack();
      toast(`${editing ? 'Updated' : 'Saved'} ${formatINR(entry.amount)} · ${catById(entry.categoryId)?.name}${entry.excluded ? ' · not counted' : ''}${tpl ? ' · template saved' : asTemplate?.checked ? ' · template already exists' : ''}`);
    } catch (e) {
      saving = false;
      err.textContent = `Couldn’t save: ${e.message}`;
    }
  }

  async function remove() {
    const ok = await confirmDialog({ title: 'Delete this expense?', body: `${formatINR(editing.amount)} · ${catById(editing.categoryId)?.name ?? ''}`, ok: 'Delete', danger: true });
    if (!ok) return;
    const gone = await deleteEntry(editing.id);
    goBack();
    toast(`Deleted ${formatINR(gone.amount)}`, { action: 'Undo', onAction: async () => { await restoreEntry(gone); refresh(); toast('Restored'); } });
  }

  return h('div', { class: 'page add' },
    h('header', { class: 'page-head' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Cancel', onclick: goBack }, icon('x')),
      h('h1', {}, editing ? 'Edit expense' : 'Add expense'),
      editing ? h('button', { class: 'icon-btn danger', type: 'button', 'aria-label': 'Delete expense', onclick: remove }, icon('trash')) : h('span', { class: 'icon-btn-spacer' })),
    pre ? h('div', { class: 'note paying', id: 'paying', role: 'status' },
      h('p', {}, h('strong', {}, `${pre.billName} marked paid.`), pre.after.archived ? ' It’s finished and archived.' : ` Next due ${dayLabel(pre.after.dueDate)}.`),
      h('p', { class: 'muted small' }, 'Save to log the expense, or close this screen to skip logging.'),
      h('button', { class: 'btn btn-small', type: 'button', id: 'undo-paid', onclick: async () => { await restoreBill(pre.before); goBack(); toast('Marked paid undone'); } }, 'Undo mark paid')) : null,
    h('form', { class: 'add-form', novalidate: true, onsubmit: (e) => { e.preventDefault(); save(); } },
      tplRow,
      h('label', { class: 'amount-wrap', for: 'amount' }, h('span', { class: 'rupee', 'aria-hidden': 'true' }, '₹'), amount),
      err,
      chips,
      modeRow, instRow, modeNote,
      h('div', { class: 'field-row' }, h('label', { class: 'sr-only', for: 'date' }, 'Date'), date, ...dayBtns),
      h('label', { class: 'sr-only', for: 'note' }, 'Note'), note, notes,
      h('div', { class: 'add-options' },
        h('label', { class: 'toggle', for: 'counted' }, counted, h('span', {}, 'Count in spending', countHint)),
        asTemplate ? h('label', { class: 'toggle', for: 'as-template' }, asTemplate, h('span', {}, 'Save as a template')) : null),
      h('button', { class: 'btn btn-primary btn-big', type: 'submit' }, icon('check'), editing ? 'Save changes' : 'Save')));
}

/** Templates: a list with delete (and Undo). Templates are made from the Add screen ("Save as a template"). */
function manageTemplates() {
  sheet('Templates', (close) => {
    const list = h('ul', { class: 'tpl-list' });
    const draw = () => list.replaceChildren(...(state.templates.length ? state.templates.map((t) => h('li', { class: 'tpl-item' },
      badge(catById(t.categoryId), 'badge badge-small'),
      h('div', { class: 'grow' }, h('p', { class: 'strong' }, t.note || catById(t.categoryId)?.name || 'Template'), h('p', { class: 'muted small' }, `${formatINR(t.amount)} · ${catById(t.categoryId)?.name ?? ''} · ${modeInfo(t.mode).label}${t.instrumentId && instrumentById(t.instrumentId) ? ` (${instrumentById(t.instrumentId).name})` : ''}`)),
      h('button', { class: 'icon-btn danger', type: 'button', 'aria-label': `Delete template ${t.note || ''}`.trim(), onclick: async () => {
        const gone = await deleteTemplate(t.id);
        draw();
        toast('Template deleted', { action: 'Undo', onAction: async () => { await restoreTemplate(gone); draw(); refresh(); } });
        refresh();
      } }, icon('trash')))) : [h('li', { class: 'muted' }, 'No templates. Tick “Save as a template” when you add an expense.')]));
    draw();
    return h('div', { class: 'sheet-body' }, list, h('button', { class: 'btn btn-wide', type: 'button', onclick: close }, 'Done'));
  });
}

/** Focus the amount right away (same tap as the + button, so iOS opens the number keyboard). */
export function after(main, r) {
  if (r.params.id || !focusAmount) return;
  main.querySelector('#amount')?.focus();
}
