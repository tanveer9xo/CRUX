// Payment modes, named payment instruments, "count in spending", and people. Pure: tests/modes.test.js.
//   entry:      { …, mode: 'cash'|'upi'|'credit'|'debit'|'unspecified', instrumentId: id|null, excluded: boolean }
//               excluded = "count in spending" is off (a card bill whose purchases are already logged, say).
//   category:   { …, countInSpending: boolean }  the default for new expenses in it (CC Payment: off)
//   instrument: { id, name, mode, archived, createdAt }  a nickname for a card or account, never its number
//   person:     { id, name, archived, createdAt }        just a name or nickname

export const MODES = [
  { id: 'cash', label: 'Cash', short: 'Cash', icon: 'banknote' },
  { id: 'upi', label: 'UPI', short: 'UPI', icon: 'smartphone' },
  { id: 'credit', label: 'Credit card', short: 'Credit', icon: 'credit-card' },
  { id: 'debit', label: 'Debit card', short: 'Debit', icon: 'wallet' },
];
export const UNSPECIFIED = { id: 'unspecified', label: 'Unspecified', short: 'Unspecified', icon: 'circle-help' };
export const MODE_IDS = MODES.map((m) => m.id);
export const ALL_MODE_IDS = [...MODE_IDS, UNSPECIFIED.id];
export const isMode = (id) => MODE_IDS.includes(id);
export const modeInfo = (id) => MODES.find((m) => m.id === id) ?? UNSPECIFIED;
/** The mode a new expense starts on before any has been saved. */
export const FIRST_MODE = 'upi';

// ---------- card numbers are never stored ----------
/** True for text with 12 or more digits in it (spaces and dashes between them don't hide it). */
export const looksLikeCardNumber = (text) => (String(text ?? '').match(/\d/g)?.length ?? 0) >= 12;
export const CARD_NUMBER_MESSAGE = 'That looks like a card or account number. Use a nickname such as “Credit card 1”: CRUX never stores card numbers.';

/** Problem with an instrument or person name, or null. */
export function nameProblem(name, { what = 'name' } = {}) {
  const n = String(name ?? '').trim();
  if (!n) return `Enter a ${what}.`;
  if (n.length > 40) return `Keep the ${what} to 40 characters.`;
  if (looksLikeCardNumber(n)) return CARD_NUMBER_MESSAGE;
  return null;
}

// ---------- count in spending ----------
/** The card-bill category that starter data and upgrades set to "not counted" (its purchases are logged one by one). */
export const isCardBillCategory = (cat) => !!cat && /^(cc|credit card) (payment|bill)s?$/i.test(String(cat.name).trim());
export const countsByDefault = (cat) => cat?.countInSpending !== false;

/**
 * 1.5.0 upgrade (an install or an older backup): every category gets countInSpending (off for the card-bill category,
 * on for the rest), and every expense without a mode gets mode "unspecified" (not guessed), no instrument, and
 * excluded = its category doesn't count. Returns new arrays; records that are already up to date are kept as they are.
 */
export function migrateModes({ categories, entries }) {
  const cats = categories.map((c) => (typeof c.countInSpending === 'boolean' ? c : { ...c, countInSpending: !isCardBillCategory(c) }));
  const byId = new Map(cats.map((c) => [c.id, c]));
  const out = entries.map((e) => (ALL_MODE_IDS.includes(e.mode) && typeof e.excluded === 'boolean' ? e : {
    ...e,
    mode: ALL_MODE_IDS.includes(e.mode) ? e.mode : 'unspecified',
    instrumentId: e.instrumentId ?? null,
    excluded: typeof e.excluded === 'boolean' ? e.excluded : !countsByDefault(byId.get(e.categoryId)),
  }));
  return {
    categories: cats,
    entries: out,
    changedCategories: cats.filter((c, i) => c !== categories[i]),
    changedEntries: out.filter((e, i) => e !== entries[i]),
  };
}

/** Set one mode (and instrument) on the chosen expenses. Returns { entries, changed: [new records], before: [old ones] }. */
export function bulkSetMode(entries, ids, mode, instrumentId = null) {
  const want = new Set(ids);
  const before = [];
  const changed = [];
  const next = entries.map((e) => {
    if (!want.has(e.id) || (e.mode === mode && (e.instrumentId ?? null) === instrumentId)) return e;
    const n = { ...e, mode, instrumentId };
    before.push(e);
    changed.push(n);
    return n;
  });
  return { entries: next, changed, before };
}

// ---------- instruments ----------
export const activeInstruments = (instruments, mode) => instruments.filter((i) => !i.archived && (!mode || i.mode === mode));
/**
 * Which instrument a new expense in this mode uses: none when the mode has no named instrument, the only one when it
 * has one, and otherwise the last one used for the mode (if still active) or the first. `show` says whether Add needs
 * the second selector (only with two or more).
 */
export function instrumentChoice(instruments, mode, lastByMode = {}) {
  const list = activeInstruments(instruments, mode);
  if (!list.length) return { list, id: null, show: false };
  if (list.length === 1) return { list, id: list[0].id, show: false };
  const last = list.find((i) => i.id === lastByMode[mode]);
  return { list, id: (last ?? list[0]).id, show: true };
}

// ---------- the split by mode ----------
/** Spending by mode between two days (inclusive), expenses not counted in spending left out. */
export function modeSplit(entries, from, to) {
  const out = { cash: 0, upi: 0, credit: 0, debit: 0, unspecified: 0 };
  for (const e of entries) {
    if (e.date < from || e.date > to || e.excluded) continue;
    const k = ALL_MODE_IDS.includes(e.mode) ? e.mode : 'unspecified';
    out[k] += e.amount;
  }
  const total = ALL_MODE_IDS.reduce((t, k) => t + out[k], 0);
  return { ...out, total, pct: Object.fromEntries(ALL_MODE_IDS.map((k) => [k, total ? Math.round((out[k] * 100) / total) : 0])) };
}

// ---------- people ----------
const fold = (s) => String(s ?? '').trim().toLowerCase();
export const samePersonName = (a, b) => fold(a) === fold(b);

/** People matching what's typed, for search and autocomplete: names starting with it first, then containing it. */
export function findPeople(people, query, { includeArchived = false } = {}) {
  const q = fold(query);
  const pool = people.filter((p) => includeArchived || !p.archived);
  const byName = (a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
  if (!q) return [...pool].sort(byName);
  const starts = pool.filter((p) => fold(p.name).startsWith(q) || fold(p.name).split(/\s+/).some((w) => w.startsWith(q))).sort(byName);
  const has = pool.filter((p) => !starts.includes(p) && fold(p.name).includes(q)).sort(byName);
  return [...starts, ...has];
}

/** Problem with a new name for a person (another active person with the same name, ignoring case), or null. */
export function personNameProblem(people, name, selfId = null) {
  const bad = nameProblem(name);
  if (bad) return bad;
  const clash = people.find((p) => !p.archived && p.id !== selfId && samePersonName(p.name, name));
  return clash ? `${clash.name} is already in your list.` : null;
}

/**
 * Merge `fromId` into `intoId`: every record in `refs` ({ storeName: [records with personId] }) that points at `from`
 * moves to `into`, and `from` is removed. Returns { people, refs: { storeName: [changed records] } }.
 */
export function mergePeople(people, fromId, intoId, refs = {}) {
  if (fromId === intoId) throw new Error('Pick two different people to merge.');
  if (!people.some((p) => p.id === fromId) || !people.some((p) => p.id === intoId)) throw new Error('One of those people no longer exists.');
  const moved = Object.fromEntries(Object.entries(refs).map(([k, list]) => [k, list.filter((r) => r.personId === fromId).map((r) => ({ ...r, personId: intoId }))]));
  return { people: people.filter((p) => p.id !== fromId), refs: moved };
}
