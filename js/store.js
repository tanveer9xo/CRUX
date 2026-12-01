// App state: everything is loaded into memory at start (a personal tracker is small), and every change is
// written to IndexedDB before the state changes. Views read `state` and call these actions.
import * as db from './db.js';
import { todayYmd, monthOf } from './dates.js';
import { rollover, setBudget as setBudgetPure, budgetsFor } from './budget.js';
import { buildBackup } from './backup.js';
import { byNewest } from './insights.js';
import { SEED_CATEGORIES, SEED_BUDGET, COLORS, SEED_GOALS, withIcon } from './seed.js';
import { hasIcon } from './icons.js';
import { markPaid as billMarkPaid, skipOne as billSkipOne, sweepEnded } from './bills.js';
import { receiveIncome, skipSource as skipIncomeSource } from './income.js';
import { DEFAULT_PERIOD_SETTINGS, ensureCycles, confirmStart, editStart, buildCycles, movedEntries } from './cycles.js';
import { makePeriods, migrationSummary } from './periods.js';
import { migrateModes, isCardBillCategory, isMode, FIRST_MODE, nameProblem, personNameProblem, bulkSetMode, mergePeople as mergePeoplePure, ALL_MODE_IDS } from './modes.js';

export const state = {
  categories: [], // sorted by order
  budgets: {}, // { month: { categoryId: paise } }
  entries: [], // newest first
  goals: [], // sorted by order; archived ones included
  goalAdds: [], // newest first. A separate list from entries: never counted as spending
  bills: [], // archived ones included
  income: [], // newest first. Its own list: never an expense, never a goal add
  incomeSources: [], // recurring monthly income (e.g. Salary); archived ones included
  lastExport: undefined, // ms
  prefill: null, // set by "Mark paid" for the Add screen to pick up once
  periodSettings: { ...DEFAULT_PERIOD_SETTINGS }, // { mode: 'cycle' | 'month', nthLast, holidays, migrationPending }
  cycles: [], // stored pay-cycle starts [{ start, source }]
  cycleBudgets: {}, // pay-cycle budgets by cycle name; state.budgets keeps the calendar-month ones
  snapshots: [], // dated real values of goals and buckets (1.5.0). Never spending, never a goal add
  netItems: [], // extra net-worth items: assets and loans, each with a dated value history
  templates: [], // saved expenses shown as one-tap chips on Add
  instruments: [], // named cards and accounts (nicknames only), each with a mode
  people: [], // names and nicknames, for lending and anything else that needs a person
  lastMode: FIRST_MODE, // payment mode of the last expense added; Add starts on it
  lastInstruments: {}, // { mode: instrumentId } the last instrument used for each mode
};

export { COLORS };

export const uid = () => {
  const b = crypto.getRandomValues(new Uint8Array(9));
  return Array.from(b, (x) => x.toString(36).padStart(2, '0')).join('').slice(0, 16);
};

const sortCats = () => state.categories.sort((a, b) => a.order - b.order);
const sortEntries = () => state.entries.sort(byNewest);
const sortGoals = () => state.goals.sort((a, b) => a.order - b.order);
const sortAdds = () => state.goalAdds.sort(byNewest);
const sortIncome = () => state.income.sort(byNewest);
const upsert = (list, item) => [...list.filter((x) => x.id !== item.id), item];

export const catById = (id) => state.categories.find((c) => c.id === id);
export const activeCategories = () => state.categories.filter((c) => !c.archived);
export const currentMonth = () => monthOf(todayYmd());

export async function init() {
  const [categories, budgetRows, entries, goals, goalAdds, bills, income, incomeSources, cycles, cycleBudgetRows, snapshots, netItems, templates, instruments, people] = await Promise.all(['categories', 'budgets', 'entries', 'goals', 'goalAdds', 'bills', 'income', 'incomeSources', 'cycles', 'cycleBudgets', 'snapshots', 'netItems', 'templates', 'instruments', 'people'].map((s) => db.getAll(s)));
  state.snapshots = snapshots;
  state.netItems = netItems;
  state.templates = templates.sort((a, b) => a.createdAt - b.createdAt);
  state.instruments = instruments.sort((a, b) => a.createdAt - b.createdAt);
  state.people = people;
  state.lastMode = (await db.getMeta('lastMode')) ?? FIRST_MODE;
  state.lastInstruments = (await db.getMeta('lastInstruments')) ?? {};
  state.cycles = cycles;
  state.cycleBudgets = Object.fromEntries(cycleBudgetRows.map((r) => [r.key, r.plan]));
  state.categories = categories;
  state.income = income;
  state.incomeSources = incomeSources;
  state.goals = goals;
  state.goalAdds = goalAdds;
  state.bills = bills;
  state.budgets = Object.fromEntries(budgetRows.map((r) => [r.month, r.plan]));
  state.entries = entries;
  state.lastExport = await db.getMeta('lastExport');
  sortCats();
  sortEntries();
  sortGoals();
  sortAdds();
  sortIncome();
  await migrateIcons();
  await migrateModesHere();
  const fresh = !categories.length && !(await db.getMeta('seeded'));
  if (fresh) await seed();
  // Budget period: new installs start on pay cycles; an existing install stays on calendar months until it has seen
  // the one-time migration summary and chosen (Home and Settings offer it).
  const ps = await db.getMeta('periodSettings');
  if (ps) state.periodSettings = { ...DEFAULT_PERIOD_SETTINGS, ...ps };
  else {
    state.periodSettings = fresh ? { ...DEFAULT_PERIOD_SETTINGS } : { ...DEFAULT_PERIOD_SETTINGS, mode: 'month', migrationPending: true };
    await db.setMeta('periodSettings', state.periodSettings);
  }
  // Goals are seeded once per device, including on an upgrade from 1.0.x (which only adds them; nothing is removed).
  if (!(await db.getMeta('goalsSeeded'))) await seedGoals();
  await ensureCurrentMonth();
}

function starterGoals(now) {
  return SEED_GOALS.map(({ name, icon, emoji, color }, i) => ({ id: uid(), name, icon, emoji, color, target: 0, targetDate: null, monthlyPlan: 0, buckets: [], archived: false, order: i, createdAt: now }));
}

async function seedGoals() {
  const now = Date.now();
  const goals = starterGoals(now);
  await db.write([...goals.map((g) => ({ store: 'goals', put: g })), { store: 'meta', put: { key: 'goalsSeeded', value: now } }]);
  state.goals = goals;
}

/**
 * 1.3.0: categories and goals that only had an emoji get an icon key (by name; unmatched → "tag"), and goals a colour.
 * The emoji stays in each record, and existing colours are untouched. Idempotent: runs on every start, writes only
 * what changed, in one transaction.
 */
async function migrateIcons() {
  const cats = state.categories.map((c, i) => withIcon(c, { valid: hasIcon, index: i }));
  const goals = state.goals.map((g, i) => withIcon(g, { valid: hasIcon, index: i }));
  const ops = [
    ...cats.filter((c, i) => c !== state.categories[i]).map((c) => ({ store: 'categories', put: c })),
    ...goals.filter((g, i) => g !== state.goals[i]).map((g) => ({ store: 'goals', put: g })),
  ];
  if (!ops.length) return 0;
  await db.write(ops);
  state.categories = cats;
  state.goals = goals;
  return ops.length;
}

/**
 * 1.5.0: expenses from before get mode "Unspecified" (not guessed) and "count in spending" from their category;
 * categories get countInSpending (off for CC Payment). Idempotent: only records missing the fields are written, once,
 * in one transaction, so a category switched back on later stays on.
 */
async function migrateModesHere() {
  const m = migrateModes({ categories: state.categories, entries: state.entries });
  const ops = [...m.changedCategories.map((c) => ({ store: 'categories', put: c })), ...m.changedEntries.map((e) => ({ store: 'entries', put: e }))];
  if (!ops.length) return 0;
  await db.write(ops);
  state.categories = m.categories;
  state.entries = m.entries;
  return ops.length;
}

function starterData(month) {
  const now = Date.now();
  const cats = SEED_CATEGORIES.map(({ name, icon, emoji, color }, i) => ({ id: uid(), name, icon, emoji, color, order: i, archived: false, createdAt: now, countInSpending: !isCardBillCategory({ name }) }));
  const plan = Object.fromEntries(cats.map((c) => [c.id, SEED_BUDGET]));
  return { now, cats, plan };
}

async function seed() {
  const month = currentMonth();
  const { now, cats, plan } = starterData(month);
  await db.write([...cats.map((c) => ({ store: 'categories', put: c })), { store: 'budgets', put: { month, plan } }, { store: 'meta', put: { key: 'seeded', value: now } }]);
  state.categories = cats;
  state.budgets = { [month]: plan };
}

/** Month rollover: give the current month its own copy of the plan, so later edits can't change the past. */
// ---- budget periods (calendar months or pay cycles) ----
export const cycleMode = () => state.periodSettings.mode === 'cycle' && state.cycles.length > 0;

/** The period API for today (js/periods.js): current(), prev(p), next(p), toDate(p), daysLeft(p), byKey(key)… */
export const periods = (today = todayYmd()) => makePeriods({ mode: cycleMode() ? 'cycle' : 'month', settings: state.periodSettings, records: state.cycles, today });
export const currentPeriod = () => periods().current();

const activeBudgets = () => (cycleMode() ? state.cycleBudgets : state.budgets);
const earliestDate = () => [...state.entries, ...state.income, ...state.goalAdds].reduce((m, x) => (x.date < m ? x.date : m), todayYmd());

async function saveCycles(records) {
  const keep = new Set(records.map((r) => r.start));
  const ops = [...state.cycles.filter((c) => !keep.has(c.start)).map((c) => ({ store: 'cycles', del: c.start })), ...records.map((r) => ({ store: 'cycles', put: r }))];
  if (ops.length) await db.write(ops);
  state.cycles = records;
}

/**
 * Rollover for the current period: in cycle mode, add the rule's cycles up to today (and back to the earliest data),
 * then give the current period its own copy of the budgets so later edits can't change the past.
 */
export async function ensureCurrentMonth() {
  if (state.periodSettings.mode === 'cycle') {
    const r = ensureCycles(state.cycles, state.periodSettings, todayYmd(), earliestDate());
    if (r.added.length) await saveCycles(r.records);
  }
  const key = currentPeriod().key;
  if (cycleMode()) {
    if (!Object.keys(state.cycleBudgets).length && Object.keys(state.budgets).length) await copyCalendarBudgets();
    const r = rollover(state.cycleBudgets, key);
    if (!r.created) return false;
    await db.put('cycleBudgets', { key, plan: r.budgets[key] });
    state.cycleBudgets = r.budgets;
    return true;
  }
  const r = rollover(state.budgets, key);
  if (!r.created) return false;
  await db.put('budgets', { month: key, plan: r.budgets[key] });
  state.budgets = r.budgets;
  return true;
}

/** The plan for a period key (a month, or a cycle's name month). */
export const planFor = (key) => budgetsFor(activeBudgets(), key);

/** "Salary received" / "Start new cycle now": the next cycle starts on `date` (confirmed). Returns an error or null. */
export async function startCycle(date) {
  const r = confirmStart(state.cycles, date, state.periodSettings);
  if (r.error) return r.error;
  await saveCycles(r.records);
  await ensureCurrentMonth();
  return null;
}

/** Preview of moving a cycle start: { error, moved: [{ entry, from, to }] } without changing anything. */
export function previewCycleEdit(from, to) {
  const r = editStart(state.cycles, from, to, state.periodSettings);
  if (r.error) return { error: r.error, moved: [] };
  return { error: null, moved: movedEntries(state.entries, buildCycles(state.cycles, state.periodSettings), buildCycles(r.records, state.periodSettings)) };
}

export async function editCycle(from, to) {
  const r = editStart(state.cycles, from, to, state.periodSettings);
  if (r.error) return r.error;
  await saveCycles(r.records);
  await ensureCurrentMonth();
  return null;
}

/** Change the rule (Nth-last working day, holidays). Past cycles keep their stored starts. */
export async function updatePeriodSettings(patch) {
  state.periodSettings = { ...state.periodSettings, ...patch };
  await db.setMeta('periodSettings', state.periodSettings);
  await ensureCurrentMonth();
}

/** What switching to pay cycles would do (shown before it is applied). */
export const cycleMigrationPreview = () => migrationSummary({ budgets: state.budgets, entries: state.entries, income: state.income, goalAdds: state.goalAdds, settings: state.periodSettings, today: todayYmd() });

/**
 * Switch to pay cycles. The first time: create cycles from the earliest data by the rule and copy each calendar
 * month's budgets onto the cycle of the same name (the calendar budgets stay in "budgets", so switching back restores
 * them). Later switches reuse the stored cycles and cycle budgets.
 */
export async function useCycles() {
  if (!state.cycles.length) {
    const r = ensureCycles([], state.periodSettings, todayYmd(), earliestDate());
    await saveCycles(r.records);
  }
  if (!Object.keys(state.cycleBudgets).length) await copyCalendarBudgets();
  await updatePeriodSettings({ mode: 'cycle', migrationPending: false });
}

/** Each calendar month's budgets onto the cycle with the same name; later cycles carry the last one forward. */
async function copyCalendarBudgets() {
  const copy = Object.fromEntries(Object.entries(state.budgets).map(([k, plan]) => [k, { ...plan }]));
  if (Object.keys(copy).length) await db.write(Object.entries(copy).map(([key, plan]) => ({ store: 'cycleBudgets', put: { key, plan } })));
  state.cycleBudgets = copy;
}

/** Switch to calendar months: today's behaviour exactly, with the calendar-month budgets as they were. */
export const useCalendarMonths = () => updatePeriodSettings({ mode: 'month', migrationPending: false });

// ---- entries ----
/**
 * Save an expense. `mode` (cash, upi, credit, debit, or unspecified) defaults to the expense's own, or for a new one
 * the last mode used; `instrumentId` must be an instrument of that mode (or null); `excluded` ("count in spending"
 * off) defaults to the expense's own, or the category's setting.
 */
export async function saveEntry({ id, amount, categoryId, date, note, mode, instrumentId, excluded }) {
  const now = Date.now();
  const old = id ? state.entries.find((e) => e.id === id) : null;
  const m = ALL_MODE_IDS.includes(mode) ? mode : (old?.mode ?? state.lastMode);
  const inst = instrumentId === undefined ? (old && old.mode === m ? old.instrumentId ?? null : null) : instrumentId;
  if (inst !== null && state.instruments.find((x) => x.id === inst)?.mode !== m) throw new Error('That card or account is for a different payment mode.');
  const entry = {
    id: old?.id ?? uid(), amount, categoryId, date, note: (note ?? '').trim().slice(0, 200), mode: m, instrumentId: inst,
    excluded: excluded ?? old?.excluded ?? catById(categoryId)?.countInSpending === false, createdAt: old?.createdAt ?? now, updatedAt: now,
  };
  // A new expense remembers its mode and instrument for the next one; editing an old one doesn't change the default.
  const meta = [];
  if (!old && isMode(m)) {
    if (m !== state.lastMode) meta.push({ store: 'meta', put: { key: 'lastMode', value: m } });
    if (inst && state.lastInstruments[m] !== inst) meta.push({ store: 'meta', put: { key: 'lastInstruments', value: { ...state.lastInstruments, [m]: inst } } });
  }
  await db.write([{ store: 'entries', put: entry }, ...meta]);
  if (!old && isMode(m)) {
    state.lastMode = m;
    if (inst) state.lastInstruments = { ...state.lastInstruments, [m]: inst };
  }
  state.entries = [...state.entries.filter((e) => e.id !== entry.id), entry];
  sortEntries();
  return entry;
}

export async function deleteEntry(id) {
  const entry = state.entries.find((e) => e.id === id);
  if (!entry) return null;
  await db.write([{ store: 'entries', del: id }]);
  state.entries = state.entries.filter((e) => e.id !== id);
  return entry;
}

export async function restoreEntry(entry) {
  await db.put('entries', entry);
  state.entries = [...state.entries.filter((e) => e.id !== entry.id), entry];
  sortEntries();
}

/** Set the payment mode (and instrument) of several expenses at once. Returns the records as they were, for Undo. */
export async function setEntriesMode(ids, mode, instrumentId = null) {
  if (!ALL_MODE_IDS.includes(mode)) throw new Error('Unknown payment mode.');
  if (instrumentId !== null && state.instruments.find((x) => x.id === instrumentId)?.mode !== mode) throw new Error('That card or account is for a different payment mode.');
  const r = bulkSetMode(state.entries, ids, mode, instrumentId);
  if (r.changed.length) await db.write(r.changed.map((e) => ({ store: 'entries', put: e })));
  state.entries = r.entries;
  sortEntries();
  return r.before;
}

/** Put expenses back exactly as they were (Undo of a bulk change). */
export async function restoreEntries(list) {
  if (!list.length) return;
  await db.write(list.map((e) => ({ store: 'entries', put: e })));
  const byId = new Map(list.map((e) => [e.id, e]));
  state.entries = state.entries.map((e) => byId.get(e.id) ?? e);
  sortEntries();
}

// ---- plan ----
async function commitBudgets(next, changedFrom) {
  const cyc = cycleMode();
  const ops = Object.keys(next).filter((m) => m >= changedFrom).map((k) => (cyc ? { store: 'cycleBudgets', put: { key: k, plan: next[k] } } : { store: 'budgets', put: { month: k, plan: next[k] } }));
  await db.write(ops);
  if (cyc) state.cycleBudgets = next;
  else state.budgets = next;
}

/** Set a category's budget from this period (month or cycle) onward; earlier periods keep theirs. */
export const setBudget = (key, categoryId, paise) => commitBudgets(setBudgetPure(activeBudgets(), key, categoryId, paise), key);

export async function addCategory({ name, icon, color, budget, countInSpending = true }, month) {
  const cat = { id: uid(), name, icon: icon ?? 'tag', emoji: '', color, order: Math.max(-1, ...state.categories.map((c) => c.order)) + 1, archived: false, createdAt: Date.now(), countInSpending };
  await db.put('categories', cat);
  state.categories.push(cat);
  sortCats();
  await setBudget(month, cat.id, budget);
  return cat;
}

export async function updateCategory(id, patch) {
  const cat = { ...catById(id), ...patch };
  await db.put('categories', cat);
  state.categories = state.categories.map((c) => (c.id === id ? cat : c));
  sortCats();
}

/**
 * Turn "count in spending" on or off for a category: the default for its new expenses. With `applyExisting`, its
 * existing expenses follow too (in one transaction). Returns the number of expenses changed.
 */
export async function setCategoryCounting(id, counts, { applyExisting = false } = {}) {
  const cat = { ...catById(id), countInSpending: counts };
  const changed = applyExisting ? state.entries.filter((e) => e.categoryId === id && e.excluded === counts).map((e) => ({ ...e, excluded: !counts })) : [];
  await db.write([{ store: 'categories', put: cat }, ...changed.map((e) => ({ store: 'entries', put: e }))]);
  state.categories = state.categories.map((c) => (c.id === id ? cat : c));
  const byId = new Map(changed.map((e) => [e.id, e]));
  state.entries = state.entries.map((e) => byId.get(e.id) ?? e);
  return changed.length;
}

/** Swap a category with its neighbour among active categories. dir: -1 up, +1 down. */
export async function moveCategory(id, dir) {
  const list = activeCategories();
  const i = list.findIndex((c) => c.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  const a = { ...list[i], order: list[j].order };
  const b = { ...list[j], order: list[i].order };
  if (a.order === b.order) b.order += dir; // repair duplicate orders
  await db.write([{ store: 'categories', put: a }, { store: 'categories', put: b }]);
  state.categories = state.categories.map((c) => (c.id === a.id ? a : c.id === b.id ? b : c));
  sortCats();
}

/** Archive: leaves the plan from `month` onward; past months and its entries stay as they were. */
export async function archiveCategory(id, month) {
  await setBudget(month, id, null);
  await updateCategory(id, { archived: true });
}

/** Bring an archived category back into the plan from `month`, with its last known budget. */
export async function restoreCategory(id, month) {
  const map = activeBudgets();
  const months = Object.keys(map).sort().reverse();
  const last = months.map((m) => map[m][id]).find((v) => v !== undefined) ?? 0;
  await updateCategory(id, { archived: false, order: Math.max(...state.categories.map((c) => c.order)) + 1 });
  await setBudget(month, id, last);
}

// ---- goals ----
export const goalById = (id) => state.goals.find((g) => g.id === id);
export const activeGoals = () => state.goals.filter((g) => !g.archived);

export async function saveGoal(goal) {
  const g = { ...goal, id: goal.id ?? uid(), order: goal.order ?? Math.max(-1, ...state.goals.map((x) => x.order)) + 1, createdAt: goal.createdAt ?? Date.now() };
  await db.put('goals', g);
  state.goals = upsert(state.goals, g);
  sortGoals();
  return g;
}

export async function saveGoalAdd(add) {
  const a = { ...add, id: add.id ?? uid(), createdAt: add.createdAt ?? Date.now() };
  await db.put('goalAdds', a);
  state.goalAdds = upsert(state.goalAdds, a);
  sortAdds();
  return a;
}

export async function deleteGoalAdd(id) {
  const a = state.goalAdds.find((x) => x.id === id);
  if (!a) return null;
  await db.write([{ store: 'goalAdds', del: id }]);
  state.goalAdds = state.goalAdds.filter((x) => x.id !== id);
  return a;
}

export async function restoreGoalAdd(a) {
  await db.put('goalAdds', a);
  state.goalAdds = upsert(state.goalAdds, a);
  sortAdds();
}

/** Goal priority is the order goals are listed in. Swap with the neighbour among active goals (dir -1 up, +1 down). */
export async function moveGoal(id, dir) {
  const list = state.goals.filter((g) => !g.archived).sort((a, b) => a.order - b.order);
  const i = list.findIndex((g) => g.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  const a = { ...list[i], order: list[j].order };
  const b = { ...list[j], order: list[i].order };
  if (a.order === b.order) b.order += dir; // repair duplicate orders
  await db.write([{ store: 'goals', put: a }, { store: 'goals', put: b }]);
  state.goals = state.goals.map((g) => (g.id === a.id ? a : g.id === b.id ? b : g));
  sortGoals();
}

/** Several goal adds in one transaction (the allocate sheet): all are saved or none. */
export async function saveGoalAdds(adds) {
  const now = Date.now();
  const rows = adds.map((a, i) => ({ ...a, id: a.id ?? uid(), createdAt: a.createdAt ?? now + i }));
  await db.write(rows.map((a) => ({ store: 'goalAdds', put: a })));
  for (const a of rows) state.goalAdds = upsert(state.goalAdds, a);
  sortAdds();
  return rows;
}

export async function deleteGoalAdds(ids) {
  await db.write(ids.map((id) => ({ store: 'goalAdds', del: id })));
  state.goalAdds = state.goalAdds.filter((a) => !ids.includes(a.id));
}

// ---- income ----
export const sourceById = (id) => state.incomeSources.find((s) => s.id === id);

export async function saveIncome(entry) {
  const e = { ...entry, id: entry.id ?? uid(), sourceId: entry.sourceId ?? null, createdAt: entry.createdAt ?? Date.now() };
  await db.put('income', e);
  state.income = upsert(state.income, e);
  sortIncome();
  return e;
}

export async function deleteIncome(id) {
  const e = state.income.find((x) => x.id === id);
  if (!e) return null;
  await db.write([{ store: 'income', del: id }]);
  state.income = state.income.filter((x) => x.id !== id);
  return e;
}

export async function restoreIncome(e) {
  await db.put('income', e);
  state.income = upsert(state.income, e);
  sortIncome();
}

export async function saveSource(src) {
  const s = { ...src, id: src.id ?? uid(), createdAt: src.createdAt ?? Date.now() };
  await db.put('incomeSources', s);
  state.incomeSources = upsert(state.incomeSources, s);
  return s;
}

/** Confirm a recurring income received (see income.js): logs the entry and moves the source on, in one transaction. */
export async function receiveSource(id, { amount, date } = {}) {
  const before = sourceById(id);
  const r = receiveIncome(before, { today: date ?? todayYmd(), amount });
  // In pay-cycle mode a salary is expected on the next cycle's start, not on a fixed day of the month.
  if (before.startsCycle && cycleMode()) r.source.nextDate = periods().next(periods().current()).from;
  const entry = { ...r.entry, id: uid(), createdAt: Date.now() };
  await db.write([{ store: 'incomeSources', put: r.source }, { store: 'income', put: entry }]);
  state.incomeSources = upsert(state.incomeSources, r.source);
  state.income = upsert(state.income, entry);
  sortIncome();
  return { before, after: r.source, entry };
}

/** Undo a confirmation: the source goes back to how it was and the entry is removed. */
export async function undoReceive({ before, entry }) {
  await db.write([{ store: 'incomeSources', put: before }, { store: 'income', del: entry.id }]);
  state.incomeSources = upsert(state.incomeSources, before);
  state.income = state.income.filter((x) => x.id !== entry.id);
}

export async function skipSource(id) {
  const before = sourceById(id);
  const after = skipIncomeSource(before);
  await saveSource(after);
  return { before, after };
}

// ---- bills ----
export const billById = (id) => state.bills.find((b) => b.id === id);

export async function saveBill(bill) {
  const b = { ...bill, id: bill.id ?? uid(), createdAt: bill.createdAt ?? Date.now() };
  await db.put('bills', b);
  state.bills = upsert(state.bills, b);
  return b;
}

/** Mark paid (see bills.js): returns { before, after, expense, archivedReason }; `before` is what Undo restores. */
export async function markBillPaid(id) {
  const before = billById(id);
  const r = billMarkPaid(before);
  await saveBill(r.bill);
  return { before, after: r.bill, expense: r.expense, archivedReason: r.archivedReason };
}

export async function skipBill(id) {
  const before = billById(id);
  const r = billSkipOne(before);
  await saveBill(r.bill);
  return { before, after: r.bill, archivedReason: r.archivedReason };
}

export const restoreBill = (before) => saveBill(before);

/** Archive bills that have run out (no instalments left, or past their end date). Returns [{ before, after }] for Undo. */
export async function sweepEndedBills() {
  const swept = sweepEnded(state.bills);
  if (!swept.length) return [];
  await db.write(swept.map((s) => ({ store: 'bills', put: s.after })));
  for (const s of swept) state.bills = upsert(state.bills, s.after);
  return swept;
}

export async function restoreBills(swept) {
  await db.write(swept.map((s) => ({ store: 'bills', put: s.before })));
  for (const s of swept) state.bills = upsert(state.bills, s.before);
}

// ---- goal values (snapshots), net worth, templates (1.5.0) ----
/** Record a goal's (or one bucket's) real value on a date. Replaces an earlier value for the same slot and day. */
export async function saveSnapshot({ goalId, bucketId = null, value, date }) {
  const same = state.snapshots.find((s) => s.goalId === goalId && (s.bucketId ?? null) === bucketId && s.date === date);
  const snap = { id: same?.id ?? uid(), goalId, bucketId, value, date, createdAt: Date.now() };
  await db.put('snapshots', snap);
  state.snapshots = upsert(state.snapshots, snap);
  return { snap, replaced: same ?? null };
}

export async function deleteSnapshot(id) {
  const s = state.snapshots.find((x) => x.id === id);
  if (!s) return null;
  await db.write([{ store: 'snapshots', del: id }]);
  state.snapshots = state.snapshots.filter((x) => x.id !== id);
  return s;
}

export async function restoreSnapshot(s, replacedBy) {
  await db.write([...(replacedBy && replacedBy.id !== s.id ? [{ store: 'snapshots', del: replacedBy.id }] : []), { store: 'snapshots', put: s }]);
  state.snapshots = upsert(state.snapshots.filter((x) => !replacedBy || x.id !== replacedBy.id), s);
}

export const netItemById = (id) => state.netItems.find((x) => x.id === id);

/** Add or update a net-worth item. A new value on a date replaces that date's value in its history. */
export async function saveNetItem({ id, name, kind, value, date }) {
  const old = id ? netItemById(id) : null;
  const history = [...(old?.history ?? []).filter((x) => x.date !== date), { date, value }].sort((a, b) => (a.date < b.date ? -1 : 1));
  const item = { id: old?.id ?? uid(), name: name.trim().slice(0, 40), kind, history, archived: false, createdAt: old?.createdAt ?? Date.now() };
  await db.put('netItems', item);
  state.netItems = upsert(state.netItems, item);
  return item;
}

export async function deleteNetItem(id) {
  const it = netItemById(id);
  if (!it) return null;
  await db.write([{ store: 'netItems', del: id }]);
  state.netItems = state.netItems.filter((x) => x.id !== id);
  return it;
}

export async function restoreNetItem(it) {
  await db.put('netItems', it);
  state.netItems = upsert(state.netItems, it);
}

/** Save an expense's amount, category, note, mode and instrument as a template. Null when the same one already exists. */
export async function saveTemplate({ amount, categoryId, note, mode, instrumentId = null }) {
  const t = { id: uid(), amount, categoryId, note: (note ?? '').trim().slice(0, 200), mode: ALL_MODE_IDS.includes(mode) ? mode : 'unspecified', instrumentId: instrumentId ?? null, createdAt: Date.now() };
  if (state.templates.some((x) => x.amount === t.amount && x.categoryId === t.categoryId && x.note === t.note && x.mode === t.mode && (x.instrumentId ?? null) === t.instrumentId)) return null;
  await db.put('templates', t);
  state.templates = [...state.templates, t];
  return t;
}

export async function deleteTemplate(id) {
  const t = state.templates.find((x) => x.id === id);
  if (!t) return null;
  await db.write([{ store: 'templates', del: id }]);
  state.templates = state.templates.filter((x) => x.id !== id);
  return t;
}

export async function restoreTemplate(t) {
  await db.put('templates', t);
  state.templates = upsert(state.templates, t).sort((a, b) => a.createdAt - b.createdAt);
}

/** Templates whose category is still active, in the order they were made. */
export const activeTemplates = () => state.templates.filter((t) => catById(t.categoryId) && !catById(t.categoryId).archived);

/** Distinct past notes, most recent first, for autocomplete on Add. */
export function pastNotes(limit = 50) {
  const seen = new Set();
  const out = [];
  for (const e of state.entries) {
    const n = e.note.trim();
    if (!n || seen.has(n.toLowerCase())) continue;
    seen.add(n.toLowerCase());
    out.push(n);
    if (out.length >= limit) break;
  }
  return out;
}

/** The mode and instrument last used with a note (for note autocomplete), or null. Entries are newest first. */
export function noteMode(note) {
  const n = String(note ?? '').trim().toLowerCase();
  if (!n) return null;
  const e = state.entries.find((x) => x.note.trim().toLowerCase() === n && x.mode !== 'unspecified');
  return e ? { mode: e.mode, instrumentId: e.instrumentId ?? null } : null;
}

// ---- payment instruments (nicknames only) ----
export const instrumentById = (id) => state.instruments.find((x) => x.id === id);

/** Add or rename a card or account. Throws with a message for an empty name, a duplicate or anything like a card number. */
export async function saveInstrument({ id, name, mode }) {
  const bad = nameProblem(name, { what: 'nickname' });
  if (bad) throw new Error(bad);
  if (!isMode(mode)) throw new Error('Pick a payment mode.');
  const old = id ? instrumentById(id) : null;
  if (state.instruments.some((x) => !x.archived && x.id !== id && x.name.trim().toLowerCase() === name.trim().toLowerCase())) throw new Error(`You already have “${name.trim()}”.`);
  // An instrument's mode can only change while no expense uses it (each expense's instrument must match its mode).
  if (old && old.mode !== mode && state.entries.some((e) => e.instrumentId === id)) throw new Error('Expenses already use this one, so its mode can’t change. Archive it and add a new one instead.');
  const x = { id: old?.id ?? uid(), name: name.trim(), mode, archived: old?.archived ?? false, createdAt: old?.createdAt ?? Date.now() };
  await db.put('instruments', x);
  state.instruments = upsert(state.instruments, x).sort((a, b) => a.createdAt - b.createdAt);
  return x;
}

/** Archive (hide from Add; expenses keep it) or restore a card or account. */
export async function setInstrumentArchived(id, archived) {
  const x = { ...instrumentById(id), archived };
  await db.put('instruments', x);
  state.instruments = upsert(state.instruments, x).sort((a, b) => a.createdAt - b.createdAt);
  return x;
}

// ---- people ----
export const personById = (id) => state.people.find((p) => p.id === id);

export async function addPerson(name) {
  const bad = personNameProblem(state.people, name);
  if (bad) throw new Error(bad);
  const p = { id: uid(), name: name.trim(), archived: false, createdAt: Date.now() };
  await db.put('people', p);
  state.people = [...state.people, p];
  return p;
}

/** Rename a person. Records point at people by id, so the new name shows everywhere at once. */
export async function renamePerson(id, name) {
  const bad = personNameProblem(state.people, name, id);
  if (bad) throw new Error(bad);
  const p = { ...personById(id), name: name.trim() };
  await db.put('people', p);
  state.people = upsert(state.people, p);
  return p;
}

/** Archive hides a person from pickers; anything recorded with them keeps them. */
export async function setPersonArchived(id, archived) {
  if (!archived && personNameProblem(state.people, personById(id).name, id)) throw new Error(`Someone called ${personById(id).name} is already in your list. Rename one first.`);
  const p = { ...personById(id), archived };
  await db.put('people', p);
  state.people = upsert(state.people, p);
  return p;
}

/** Stores whose records point at a person (personId). None yet: Lent will add its store here. */
const PERSON_REF_STORES = [];

/** Merge `fromId` into `intoId`: everything recorded with `from` moves to `into`, and `from` is removed. One transaction. */
export async function mergePeople(fromId, intoId) {
  const refs = Object.fromEntries(PERSON_REF_STORES.map((s) => [s, state[s] ?? []]));
  const r = mergePeoplePure(state.people, fromId, intoId, refs);
  await db.write([{ store: 'people', del: fromId }, ...Object.entries(r.refs).flatMap(([s, list]) => list.map((x) => ({ store: s, put: x })))]);
  for (const [s, list] of Object.entries(r.refs)) { const byId = new Map(list.map((x) => [x.id, x])); state[s] = state[s].map((x) => byId.get(x.id) ?? x); }
  state.people = r.people;
}

/** What Reset and Erase will remove, for the confirmation text. */
export const dataCounts = () => ({
  entries: state.entries.length,
  income: state.income.length,
  goalAdds: state.goalAdds.length,
  snapshots: state.snapshots.length,
  netItems: state.netItems.length,
  templates: state.templates.length,
  instruments: state.instruments.length,
  people: state.people.length,
  bills: state.bills.length,
  goals: state.goals.length,
  categories: state.categories.length,
});

// ---- backup ----
export function exportData(now = new Date()) {
  const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt);
  return buildBackup({
    categories: state.categories,
    budgets: state.budgets,
    entries: [...state.entries].sort(byDate),
    goals: state.goals,
    goalAdds: [...state.goalAdds].sort(byDate),
    bills: state.bills,
    income: [...state.income].sort(byDate),
    incomeSources: state.incomeSources,
    periodSettings: { mode: state.periodSettings.mode, nthLast: state.periodSettings.nthLast, holidays: state.periodSettings.holidays },
    cycles: state.cycles,
    cycleBudgets: state.cycleBudgets,
    snapshots: [...state.snapshots].sort(byDate),
    netItems: state.netItems,
    templates: state.templates,
    instruments: state.instruments,
    people: state.people,
  }, now);
}

export async function markExported(ms = Date.now()) {
  await db.setMeta('lastExport', ms);
  state.lastExport = ms;
}

/**
 * Replace everything with validated backup data (from parseBackup). A backup from 1.0.x has no goals or bills
 * (`keepGoalData`): the goals, goal adds and bills on this device are then left exactly as they are.
 */
export async function importData(data, { keepGoalData = false, keepIncomeData = false, hasValueData = true } = {}) {
  // Kept bills may link to a category the imported file doesn't have: unlink those, so the next export stays valid.
  const catIds = new Set(data.categories.map((c) => c.id));
  const relinked = keepGoalData ? state.bills.filter((b) => b.categoryId && !catIds.has(b.categoryId)).map((b) => ({ ...b, categoryId: null })) : [];
  // A backup from before 1.5.0 has no goal values, net-worth items or templates: the ones on this device stay, as
  // long as what they point at (a goal and bucket, a category) is still there after the import.
  if (!hasValueData) data = { ...data, ...keptValueData(data, keepGoalData) };
  await db.replaceAll(keepGoalData ? { ...data, bills: relinked } : data, { seeded: Date.now(), goalsSeeded: Date.now() }, { keepGoalData, keepIncomeData });
  state.snapshots = [...data.snapshots];
  state.netItems = [...data.netItems];
  state.templates = [...data.templates].sort((a, b) => a.createdAt - b.createdAt);
  state.instruments = [...data.instruments].sort((a, b) => a.createdAt - b.createdAt);
  state.people = [...data.people];
  for (const b of relinked) state.bills = upsert(state.bills, b);
  state.categories = [...data.categories];
  state.budgets = { ...data.budgets };
  state.entries = [...data.entries];
  if (!keepGoalData) {
    state.goals = [...data.goals];
    state.goalAdds = [...data.goalAdds];
    state.bills = [...data.bills];
  }
  if (!keepIncomeData) {
    state.income = [...data.income];
    state.incomeSources = [...data.incomeSources];
  }
  // Cycles come with the file (none in an older backup, which then opens in calendar-month mode).
  state.cycles = [...(data.cycles ?? [])];
  state.cycleBudgets = { ...(data.cycleBudgets ?? {}) };
  state.periodSettings = { ...DEFAULT_PERIOD_SETTINGS, ...(data.periodSettings ?? { mode: 'month' }), migrationPending: false };
  await db.setMeta('periodSettings', state.periodSettings);
  sortCats();
  sortEntries();
  sortGoals();
  sortAdds();
  sortIncome();
  await ensureCurrentMonth();
}

/** For an import of an older backup: this device's values, items and templates that still link up afterwards. */
export function keptValueData(data, keepGoalData) {
  const goals = keepGoalData ? state.goals : data.goals;
  const catIds = new Set(data.categories.map((c) => c.id));
  const linked = (s) => {
    const g = goals.find((x) => x.id === s.goalId);
    return !!g && (s.bucketId === null || g.buckets.some((b) => b.id === s.bucketId));
  };
  return { snapshots: state.snapshots.filter(linked), netItems: state.netItems, templates: state.templates.filter((t) => catIds.has(t.categoryId)), instruments: state.instruments, people: state.people };
}

/** Remove CRUX's own localStorage keys (names starting "crux") and nothing else: VANE shares this origin. */
function clearCruxLocalStorage() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('crux') && k !== 'crux-theme') localStorage.removeItem(k); // keeps the chosen theme
  } catch { /* storage blocked */ }
}

/**
 * Wipe CRUX's data (expenses, budgets, categories, goals, goal adds, bills, income and recurring income) and put the starter categories and
 * goals back (₹0 budgets and targets, nothing logged), in one transaction on the "crux" database. Also removes
 * crux-prefixed localStorage keys. Never touches other databases, keys or caches.
 */
export async function resetToStarter() {
  const month = currentMonth();
  const { now, cats, plan } = starterData(month);
  const goals = starterGoals(now);
  const appLock = await db.getMeta('appLock'); // a device setting, not data: the lock stays on after a reset
  const periodSettings = { ...state.periodSettings, migrationPending: false }; // also a preference: kept
  await db.replaceAll({ categories: cats, budgets: { [month]: plan }, entries: [], goals, goalAdds: [], bills: [], income: [], incomeSources: [], snapshots: [], netItems: [], templates: [], instruments: [], people: [] }, { seeded: now, goalsSeeded: now, periodSettings, ...(appLock ? { appLock } : {}) }, { clearMeta: true });
  clearCruxLocalStorage();
  state.categories = cats;
  state.budgets = { [month]: plan };
  state.entries = [];
  state.goals = goals;
  state.goalAdds = [];
  state.bills = [];
  state.income = [];
  state.incomeSources = [];
  state.cycles = [];
  state.cycleBudgets = {};
  state.snapshots = [];
  state.netItems = [];
  state.templates = [];
  state.instruments = [];
  state.people = [];
  state.lastMode = FIRST_MODE;
  state.lastInstruments = {};
  state.periodSettings = periodSettings;
  state.lastExport = undefined;
  await ensureCurrentMonth(); // fresh cycles from today (in cycle mode) and the current period's budgets
}

export async function eraseAll() {
  await db.replaceAll({ categories: [], budgets: {}, entries: [], goals: [], goalAdds: [], bills: [], income: [], incomeSources: [], snapshots: [], netItems: [], templates: [], instruments: [], people: [] }, { seeded: Date.now(), goalsSeeded: Date.now(), lastExport: null, appLock: null, lockFails: null, lastMode: null, lastInstruments: null });
  state.snapshots = [];
  state.netItems = [];
  state.templates = [];
  state.instruments = [];
  state.people = [];
  state.lastMode = FIRST_MODE;
  state.lastInstruments = {};
  state.categories = [];
  state.budgets = {};
  state.entries = [];
  state.goals = [];
  state.goalAdds = [];
  state.bills = [];
  state.income = [];
  state.incomeSources = [];
  state.cycles = [];
  state.cycleBudgets = {};
  state.lastExport = null;
}
