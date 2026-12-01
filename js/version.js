// Bump APP_VERSION on every release, together with VERSION in sw.js (a test checks they match).
// The service worker's cache is named after it, so a bump makes every installed copy fetch the new files.
export const APP_VERSION = '1.5.0';

// Shape of the stored data and of backup files. Bump only when that shape changes.
export const SCHEMA_VERSION = 5; // 5: snapshots, netItems, templates, instruments, people; expense mode/instrument/excluded, category countInSpending (1.5.0). 4: cycles and cycleBudgets stores, period settings (1.4.0). 3: income and incomeSources stores (1.2.0). 2: goals, goalAdds, bills (1.1.x). 1: categories, budgets, entries, meta (1.0.x).
