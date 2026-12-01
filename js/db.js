// IndexedDB access. One database, "crux" (VANE shares this github.io origin, so every name CRUX
// stores under starts with "crux": this database, localStorage keys, and the service worker's caches).
//   categories  { id, name, emoji, color, order, archived, createdAt }
//   budgets     { month: "YYYY-MM", plan: { categoryId: paise } }
//   entries     { id, amount (paise), categoryId, date "YYYY-MM-DD", note, createdAt, updatedAt }
//   goals       { id, name, emoji, target, targetDate, monthlyPlan, buckets: [{ id, name }], archived, order, createdAt }
//   goalAdds    { id, goalId, amount (signed paise), date, note, bucketId, createdAt }   (kept apart from expenses)
//   bills       { id, name, type, amount, recurrence, dueDate, anchorDay, warnDays, endDate, installmentsLeft, note,
//                 categoryId, logExpense, archived, archivedReason, createdAt }
//   income      { id, sourceId, source, amount (paise > 0), date, note, createdAt }   (kept apart from expenses and goal adds)
//   incomeSources { id, name, amount, nextDate, anchorDay, lastDay, note, archived, createdAt }   (recurring monthly income)
//   cycles      { start, source: "rule" | "confirmed" }   (pay-cycle starts; past ones never change)
//   cycleBudgets { key: cycle name "YYYY-MM", plan }   (pay-cycle budgets; "budgets" keeps the calendar-month ones)
//   snapshots   { id, goalId, bucketId|null, value (paise), date, createdAt }   (real goal/bucket values; not spending)
//   netItems    { id, name, kind: 'asset'|'loan', history: [{ date, value }], archived, createdAt }
//   templates   { id, amount, categoryId, note, mode, instrumentId, createdAt }
//   instruments { id, name, mode, archived, createdAt }   (a nickname for a card or account: never its number)
//   people      { id, name, archived, createdAt }
//   entries also carry mode ('cash'|'upi'|'credit'|'debit'|'unspecified'), instrumentId and excluded ("count in
//   spending" off); categories carry countInSpending (the default for new expenses). See js/modes.js.
//   meta        { key, value }   (lastExport, seeded, goalsSeeded, periodSettings, appLock, lockFails)
import { SCHEMA_VERSION } from './version.js';

export const DB_NAME = 'crux';
const STORES = ['categories', 'budgets', 'entries', 'meta', 'goals', 'goalAdds', 'bills', 'income', 'incomeSources', 'cycles', 'cycleBudgets', 'snapshots', 'netItems', 'templates', 'instruments', 'people'];
const DATA_STORES = ['categories', 'budgets', 'entries', 'cycles', 'cycleBudgets'];
const GOAL_STORES = ['goals', 'goalAdds', 'bills'];
const INCOME_STORES = ['income', 'incomeSources'];
const VALUE_STORES = ['snapshots', 'netItems', 'templates', 'instruments', 'people'];
let dbp = null;

const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error ?? new Error('Transaction aborted')); });

export function openDB() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, SCHEMA_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('categories')) db.createObjectStore('categories', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('budgets')) db.createObjectStore('budgets', { keyPath: 'month' });
      if (!db.objectStoreNames.contains('entries')) db.createObjectStore('entries', { keyPath: 'id' }).createIndex('date', 'date');
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      // Version 2 (1.1.0). Upgrading from 1.0.x only adds these stores; existing data is not touched.
      if (!db.objectStoreNames.contains('goals')) db.createObjectStore('goals', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('goalAdds')) db.createObjectStore('goalAdds', { keyPath: 'id' }).createIndex('goalId', 'goalId');
      if (!db.objectStoreNames.contains('bills')) db.createObjectStore('bills', { keyPath: 'id' });
      // Version 3 (1.2.0): income. Upgrading from 1.0.x or 1.1.x only adds these stores; nothing existing is touched.
      if (!db.objectStoreNames.contains('income')) db.createObjectStore('income', { keyPath: 'id' }).createIndex('date', 'date');
      if (!db.objectStoreNames.contains('incomeSources')) db.createObjectStore('incomeSources', { keyPath: 'id' });
      // Version 4 (1.4.0): pay cycles. Only adds stores; calendar-month budgets stay where they are.
      if (!db.objectStoreNames.contains('cycles')) db.createObjectStore('cycles', { keyPath: 'start' });
      if (!db.objectStoreNames.contains('cycleBudgets')) db.createObjectStore('cycleBudgets', { keyPath: 'key' });
      // Version 5 (1.5.0): goal value snapshots, net-worth items and expense templates. Only adds stores.
      if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots', { keyPath: 'id' }).createIndex('goalId', 'goalId');
      if (!db.objectStoreNames.contains('netItems')) db.createObjectStore('netItems', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('templates')) db.createObjectStore('templates', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('instruments')) db.createObjectStore('instruments', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('people')) db.createObjectStore('people', { keyPath: 'id' });
    };
    r.onsuccess = () => {
      const db = r.result;
      db.onversionchange = () => db.close(); // a newer tab is upgrading: let it
      resolve(db);
    };
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('CRUX is open in another tab with an older version. Close it and reload.'));
  });
  return dbp;
}

export async function getAll(store) {
  const db = await openDB();
  return req2p(db.transaction(store).objectStore(store).getAll());
}

export async function put(store, value) {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value);
  return done(tx);
}

/** Several writes across stores in one transaction: all or nothing. ops: [{ store, put } | { store, del }] */
export async function write(ops) {
  const db = await openDB();
  const tx = db.transaction([...new Set(ops.map((o) => o.store))], 'readwrite');
  for (const o of ops) {
    const s = tx.objectStore(o.store);
    if ('del' in o) s.delete(o.del);
    else s.put(o.put);
  }
  return done(tx);
}

export async function getMeta(key) {
  const db = await openDB();
  return (await req2p(db.transaction('meta').objectStore('meta').get(key)))?.value;
}

export const setMeta = (key, value) => put('meta', { key, value });

/**
 * Replace all data in one transaction on the "crux" database (import / erase / reset). Meta keys survive
 * unless `clearMeta` is set (reset). `keepGoalData` leaves goals, goal adds and bills alone, and `keepIncomeData` leaves
 * income and recurring sources alone (importing an older backup that has none). Only this database's own stores are
 * touched.
 */
export async function replaceAll(data, meta = {}, { clearMeta = false, keepGoalData = false, keepIncomeData = false } = {}) {
  const { categories = [], budgets = {}, entries = [], goals = [], goalAdds = [], bills = [], income = [], incomeSources = [], cycles = [], cycleBudgets = {}, snapshots = [], netItems = [], templates = [], instruments = [], people = [] } = data;
  const db = await openDB();
  const tx = db.transaction(STORES, 'readwrite');
  // Snapshots, net-worth items and templates are always rewritten: importData passes the ones to keep from an older file.
  const wipe = [...DATA_STORES, ...VALUE_STORES, ...(keepGoalData ? [] : GOAL_STORES), ...(keepIncomeData ? [] : INCOME_STORES), ...(clearMeta ? ['meta'] : [])];
  for (const s of wipe) tx.objectStore(s).clear();
  for (const c of categories) tx.objectStore('categories').put(c);
  for (const [month, plan] of Object.entries(budgets)) tx.objectStore('budgets').put({ month, plan });
  for (const e of entries) tx.objectStore('entries').put(e);
  for (const c of cycles) tx.objectStore('cycles').put(c);
  for (const x of snapshots) tx.objectStore('snapshots').put(x);
  for (const x of netItems) tx.objectStore('netItems').put(x);
  for (const x of templates) tx.objectStore('templates').put(x);
  for (const x of instruments) tx.objectStore('instruments').put(x);
  for (const x of people) tx.objectStore('people').put(x);
  for (const [key, plan] of Object.entries(cycleBudgets)) tx.objectStore('cycleBudgets').put({ key, plan });
  if (!keepGoalData) {
    for (const g of goals) tx.objectStore('goals').put(g);
    for (const a of goalAdds) tx.objectStore('goalAdds').put(a);
  }
  // With keepGoalData, `bills` holds only bills that must be rewritten (see importData: links to categories that are gone).
  for (const b of bills) tx.objectStore('bills').put(b);
  if (!keepIncomeData) {
    for (const i of income) tx.objectStore('income').put(i);
    for (const s of incomeSources) tx.objectStore('incomeSources').put(s);
  }
  for (const [key, value] of Object.entries(meta)) tx.objectStore('meta').put({ key, value });
  return done(tx);
}
