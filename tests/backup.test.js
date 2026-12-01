import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildBackup, parseBackup, needsBackupReminder } from '../js/backup.js';

const DAY = 86_400_000;
const sample = () => ({
  categories: [
    { id: 'food', name: 'Groceries', icon: 'shopping-basket', emoji: '🛒', color: '#3DDC97', order: 0, archived: false, createdAt: 1, countInSpending: true },
    { id: 'ccp', name: 'CC Payment', icon: 'credit-card', emoji: '', color: '#6B8FD6', order: 1, archived: false, createdAt: 1, countInSpending: false },
  ],
  budgets: { '2026-11': { food: 800000 } },
  entries: [
    { id: 'e1', amount: 25050, categoryId: 'food', date: '2026-11-24', note: 'veg', mode: 'credit', instrumentId: 'i1', excluded: false, createdAt: 2, updatedAt: 2 },
    { id: 'e2', amount: 900000, categoryId: 'ccp', date: '2026-11-25', note: 'card bill', mode: 'upi', instrumentId: null, excluded: true, createdAt: 3, updatedAt: 3 },
  ],
  goals: [{
    id: 'g1', name: 'Emergency fund', icon: 'shield', color: '#4FA9C4', emoji: '🛟', target: 5000000, targetDate: '2027-12-31', monthlyPlan: 200000,
    buckets: [{ id: 'b1', name: 'Savings account' }, { id: 'b2', name: 'FD' }], archived: false, order: 0, createdAt: 3,
  }, { id: 'g2', name: 'Long-term investments', icon: 'piggy-bank', color: '#6B8FD6', emoji: '📈', target: 0, targetDate: null, monthlyPlan: 0, buckets: [], archived: true, order: 1, createdAt: 4 }],
  goalAdds: [
    { id: 'a1', goalId: 'g1', amount: 300000, date: '2026-11-02', note: 'bonus', bucketId: 'b2', createdAt: 5 },
    { id: 'a2', goalId: 'g1', amount: -50000, date: '2026-11-10', note: 'repair', bucketId: 'b1', createdAt: 6 },
    { id: 'a3', goalId: 'g2', amount: 100000, date: '2026-11-12', note: '', bucketId: null, createdAt: 7 },
  ],
  income: [
    { id: 'in1', sourceId: 'src1', source: 'Salary', amount: 5000000, date: '2026-11-01', note: '', createdAt: 10 },
    { id: 'in2', sourceId: null, source: 'Bonus', amount: 1250050, date: '2026-11-15', note: 'diwali', createdAt: 11 },
  ],
  incomeSources: [{ id: 'src1', name: 'Salary', amount: 5000000, nextDate: '2026-12-31', anchorDay: 31, lastDay: true, note: '', archived: false, createdAt: 12 }],
  periodSettings: { mode: 'cycle', nthLast: 2, holidays: ['2026-12-25'] },
  cycles: [{ start: '2026-10-29', source: 'rule' }, { start: '2026-11-27', source: 'confirmed' }],
  cycleBudgets: { '2026-11': { food: 800000 }, '2026-12': { food: 900000 } },
  snapshots: [
    { id: 's1', goalId: 'g1', bucketId: 'b2', value: 310000, date: '2026-11-20', createdAt: 20 },
    { id: 's2', goalId: 'g2', bucketId: null, value: 95000, date: '2026-11-21', createdAt: 21 },
  ],
  netItems: [{ id: 'n1', name: 'Home loan', kind: 'loan', history: [{ date: '2026-10-01', value: 250000000 }, { date: '2026-11-01', value: 248000000 }], archived: false, createdAt: 22 }],
  templates: [{ id: 't1', amount: 12000, categoryId: 'food', note: 'milk', mode: 'cash', instrumentId: null, createdAt: 23 }],
  instruments: [
    { id: 'i1', name: 'Credit card 1', mode: 'credit', archived: false, createdAt: 24 },
    { id: 'i2', name: 'Old debit', mode: 'debit', archived: true, createdAt: 25 },
  ],
  people: [{ id: 'p1', name: 'Asha', archived: false, createdAt: 26 }, { id: 'p2', name: '<b>Ravi</b>', archived: true, createdAt: 27 }],
  bills: [{
    id: 'bill1', name: 'Bike EMI', type: 'emi', amount: 350000, recurrence: 'monthly', dueDate: '2026-12-05', anchorDay: 5, warnDays: 3,
    endDate: null, installmentsLeft: 7, note: '', categoryId: 'food', logExpense: true, lastDay: false, archived: false, archivedReason: null, createdAt: 8,
  }, {
    id: 'bill2', name: 'Card', type: 'cc', amount: null, recurrence: 'monthly', dueDate: '2026-11-30', anchorDay: 31, lastDay: true, warnDays: 5,
    endDate: '2027-12-31', installmentsLeft: null, note: 'HDFC', categoryId: null, logExpense: false, archived: false, archivedReason: null, createdAt: 9,
  }],
});

const bad = (mutate) => {
  const b = buildBackup(sample());
  mutate(b);
  return parseBackup(JSON.stringify(b));
};

test('a backup round-trips exactly, goals and bills included', () => {
  const file = JSON.stringify(buildBackup(sample(), new Date('2026-11-24T10:00:00Z')));
  const r = parseBackup(file);
  assert.ok(r.ok, r.error);
  assert.deepEqual(r.data, sample());
  assert.equal(r.hasGoalData, true);
  assert.deepEqual(r.counts, { categories: 2, entries: 2, months: 1, goals: 2, goalAdds: 3, bills: 2, income: 2, incomeSources: 1, cycles: 2, snapshots: 2, netItems: 1, templates: 1, instruments: 2, people: 2 });
  assert.equal(r.exportedAt, '2026-11-24T10:00:00.000Z');
  assert.equal(JSON.parse(file).schema, 5);
  assert.equal(r.hasValueData, true);
  assert.equal(r.hasCycleData, true);
  assert.equal(r.hasIncomeData, true);
});

test('negative goal adds (withdrawals) and a null amount on a bill survive the round trip', () => {
  const r = parseBackup(JSON.stringify(buildBackup(sample())));
  assert.equal(r.data.goalAdds[1].amount, -50000);
  assert.equal(r.data.bills[1].amount, null);
});

test('a backup exported from 1.0.2 still imports cleanly (no goals or bills in it)', () => {
  const text = readFileSync(new URL('./fixtures/backup-1.0.2.json', import.meta.url), 'utf8');
  const r = parseBackup(text);
  assert.ok(r.ok, r.error);
  assert.equal(r.hasGoalData, false); // so the app keeps the goals and bills already on the device
  assert.deepEqual(r.counts, { categories: 3, entries: 3, months: 2, goals: 0, goalAdds: 0, bills: 0, income: 0, incomeSources: 0, cycles: 0, snapshots: 0, netItems: 0, templates: 0, instruments: 0, people: 0 });
  assert.equal(r.hasIncomeData, false);
  assert.deepEqual(r.data.goals, []);
  assert.equal(r.data.entries[0].amount, 125050);
  assert.equal(r.data.categories[2].archived, true);
});

test('imports are rejected whole when anything is wrong', () => {
  assert.equal(parseBackup('not json').ok, false);
  assert.equal(parseBackup('{"app":"vane"}').ok, false); // another app's backup
  assert.equal(bad((b) => { b.entries[0].amount = 250.5; }).ok, false); // float rupees, not paise
  assert.equal(bad((b) => { b.entries[0].amount = -100; }).ok, false);
  assert.equal(bad((b) => { b.entries[0].amount = 0; }).ok, false);
  assert.equal(bad((b) => { b.entries[0].date = '2026-02-30'; }).ok, false);
  assert.equal(bad((b) => { b.entries[0].categoryId = 'nope'; }).ok, false);
  assert.equal(bad((b) => { b.budgets['2026-11'].food = 1.5; }).ok, false);
  assert.equal(bad((b) => { b.budgets['2026-13'] = {}; }).ok, false);
  assert.equal(bad((b) => { b.categories.push({ ...b.categories[0] }); }).ok, false); // duplicate id
  assert.equal(bad((b) => { b.categories[0].id = '<img src=x>'; }).ok, false);
  assert.equal(bad((b) => { b.schema = 99; }).ok, false); // from a newer app
});

test('damaged goals, goal adds and bills are rejected whole', () => {
  assert.equal(bad((b) => { delete b.goals; }).ok, false); // a schema-2 file must carry them
  assert.equal(bad((b) => { b.goals[0].target = 1.5; }).ok, false);
  assert.equal(bad((b) => { b.goals[0].target = -5; }).ok, false);
  assert.equal(bad((b) => { b.goals[0].targetDate = '2027-02-30'; }).ok, false);
  assert.equal(bad((b) => { b.goals[1].id = 'g1'; }).ok, false); // duplicate goal id
  assert.equal(bad((b) => { b.goals[0].buckets[1].id = 'b1'; }).ok, false); // duplicate bucket id
  assert.equal(bad((b) => { b.goalAdds[0].goalId = 'ghost'; }).ok, false);
  assert.equal(bad((b) => { b.goalAdds[0].amount = 0; }).ok, false);
  assert.equal(bad((b) => { b.goalAdds[0].amount = 10.5; }).ok, false);
  assert.equal(bad((b) => { b.goalAdds[0].date = 'yesterday'; }).ok, false);
  assert.equal(bad((b) => { b.goalAdds[0].bucketId = 'b9'; }).ok, false); // bucket not in that goal
  assert.equal(bad((b) => { b.goalAdds[2].bucketId = 'b1'; }).ok, false); // bucket of another goal
  assert.equal(bad((b) => { b.bills[0].type = 'loan'; }).ok, false);
  assert.equal(bad((b) => { b.bills[0].recurrence = 'weekly'; }).ok, false);
  assert.equal(bad((b) => { b.bills[0].dueDate = '2026-04-31'; }).ok, false);
  assert.equal(bad((b) => { b.bills[0].amount = -1; }).ok, false);
  assert.equal(bad((b) => { b.bills[0].installmentsLeft = -2; }).ok, false);
  assert.equal(bad((b) => { b.bills[0].installmentsLeft = 2.5; }).ok, false);
  assert.equal(bad((b) => { b.bills[0].warnDays = -1; }).ok, false);
  assert.equal(bad((b) => { b.bills[0].categoryId = 'ghost'; }).ok, false);
  assert.equal(bad((b) => { b.bills.push({ ...b.bills[0] }); }).ok, false); // duplicate bill id
});

test('a backup from a goals-aware build with nothing in them is fine', () => {
  const b = buildBackup({ ...sample(), entries: sample().entries.map((e) => ({ ...e, instrumentId: null })), goals: [], goalAdds: [], bills: [], income: [], incomeSources: [], cycles: [], cycleBudgets: {}, snapshots: [], netItems: [], templates: [], instruments: [], people: [] });
  const r = parseBackup(JSON.stringify(b));
  assert.ok(r.ok, r.error);
  assert.deepEqual(r.counts, { categories: 2, entries: 2, months: 1, goals: 0, goalAdds: 0, bills: 0, income: 0, incomeSources: 0, cycles: 0, snapshots: 0, netItems: 0, templates: 0, instruments: 0, people: 0 });
});

test('imported text fields are trimmed to size and colours are checked', () => {
  const b = buildBackup(sample());
  b.entries[0].note = 'x'.repeat(5000);
  b.categories[0].color = 'red; background:url(x)';
  b.goalAdds[0].note = 'y'.repeat(5000);
  b.bills[0].name = 'z'.repeat(500);
  b.goals[0].name = 'w'.repeat(500);
  const r = parseBackup(JSON.stringify(b));
  assert.equal(r.data.entries[0].note.length, 200);
  assert.equal(r.data.goalAdds[0].note.length, 200);
  assert.equal(r.data.bills[0].name.length, 60);
  assert.equal(r.data.goals[0].name.length, 40);
  assert.equal(r.data.categories[0].color, '#7C8796');
});

test('a missing anchor day is rebuilt from the due date', () => {
  const b = buildBackup(sample());
  delete b.bills[0].anchorDay;
  assert.equal(parseBackup(JSON.stringify(b)).data.bills[0].anchorDay, 5);
});

test('backup reminder after 14 days, only when there is data', () => {
  const now = Date.UTC(2026, 10, 24);
  assert.equal(needsBackupReminder(undefined, now, false), false);
  assert.equal(needsBackupReminder(undefined, now, true), true); // never exported
  assert.equal(needsBackupReminder(now - 14 * DAY, now, true), false);
  assert.equal(needsBackupReminder(now - 14 * DAY - 1, now, true), true);
  assert.equal(needsBackupReminder(now - 2 * DAY, now, true), false);
});

test('“last day of month” survives the round trip; a file without it (1.1.0) means a fixed due day', () => {
  const r = parseBackup(JSON.stringify(buildBackup(sample())));
  assert.deepEqual(r.data.bills.map((b) => [b.lastDay, b.anchorDay]), [[false, 5], [true, 31]]);
  const old = buildBackup(sample());
  for (const b of old.bills) delete b.lastDay;
  const o = parseBackup(JSON.stringify(old));
  assert.ok(o.ok);
  assert.deepEqual(o.data.bills.map((b) => [b.lastDay, b.anchorDay]), [[false, 5], [false, 31]]);
});

test('a last-day bill always imports with anchor 31, whatever the file says', () => {
  const b = buildBackup(sample());
  b.bills[1].anchorDay = 12;
  assert.equal(parseBackup(JSON.stringify(b)).data.bills[1].anchorDay, 31);
});

test('a backup from the previous version (1.1.1, schema 2) still imports cleanly, with goals and bills and no income', () => {
  const r = parseBackup(readFileSync(new URL('./fixtures/backup-1.1.1.json', import.meta.url), 'utf8'));
  assert.ok(r.ok, r.error);
  assert.deepEqual([r.hasGoalData, r.hasIncomeData], [true, false]); // so the app keeps the income already on the device
  assert.deepEqual(r.counts, { categories: 2, entries: 1, months: 1, goals: 2, goalAdds: 2, bills: 2, income: 0, incomeSources: 0, cycles: 0, snapshots: 0, netItems: 0, templates: 0, instruments: 0, people: 0 });
  assert.deepEqual(r.data.income, []);
  assert.equal(r.data.goals[0].order, 0); // goal priority (order) is carried
  assert.equal(r.data.bills[1].lastDay, true);
  assert.equal(r.data.goalAdds[1].amount, -50000);
});

test('goal priority (the order) survives a round trip in the exported order', () => {
  const b = buildBackup(sample());
  b.goals[0].order = 5;
  b.goals[1].order = 2;
  const r = parseBackup(JSON.stringify(b));
  assert.deepEqual(r.data.goals.map((g) => [g.id, g.order]), [['g1', 5], ['g2', 2]]);
});

test('damaged income and recurring income are rejected whole', () => {
  assert.equal(bad((b) => { delete b.income; }).ok, false); // a schema-3 file must carry income
  assert.equal(bad((b) => { delete b.incomeSources; }).ok, false);
  assert.equal(bad((b) => { b.income[0].amount = 0; }).ok, false);
  assert.equal(bad((b) => { b.income[0].amount = -5; }).ok, false); // income is never negative
  assert.equal(bad((b) => { b.income[0].amount = 12.5; }).ok, false);
  assert.equal(bad((b) => { b.income[0].date = '2026-02-30'; }).ok, false);
  assert.equal(bad((b) => { b.income[0].source = '  '; }).ok, false);
  assert.equal(bad((b) => { b.income[0].sourceId = 'ghost'; }).ok, false);
  assert.equal(bad((b) => { b.income[1].id = 'in1'; }).ok, false); // duplicate id
  assert.equal(bad((b) => { b.incomeSources[0].nextDate = 'soon'; }).ok, false);
  assert.equal(bad((b) => { b.incomeSources[0].amount = -1; }).ok, false);
  assert.equal(bad((b) => { b.incomeSources.push({ ...b.incomeSources[0] }); }).ok, false); // duplicate source id
});

test('income text is trimmed to size; a last-day source always imports with anchor 31; a missing anchor is rebuilt', () => {
  const b = buildBackup(sample());
  b.income[0].note = 'n'.repeat(5000);
  b.income[0].source = 's'.repeat(500);
  b.incomeSources[0].anchorDay = 12;
  const r = parseBackup(JSON.stringify(b));
  assert.equal(r.data.income[0].note.length, 200);
  assert.equal(r.data.income[0].source.length, 40);
  assert.equal(r.data.incomeSources[0].anchorDay, 31);
  const c = buildBackup(sample());
  c.incomeSources[0].lastDay = false;
  delete c.incomeSources[0].anchorDay;
  assert.equal(parseBackup(JSON.stringify(c)).data.incomeSources[0].anchorDay, 31); // from nextDate 2026-12-31
});

test('backups from before icons (1.0.2, 1.1.1) get the same icon mapping on import; the emoji is kept', () => {
  const a = parseBackup(readFileSync(new URL('./fixtures/backup-1.0.2.json', import.meta.url), 'utf8'));
  assert.deepEqual(a.data.categories.map((c) => [c.name, c.icon, c.emoji, c.color]), [['Rent', 'home', '🏠', '#3987E5'], ['Groceries', 'shopping-basket', '🛒', '#199E70'], ['Old category', 'tag', '📦', '#7C8796']]);
  const b = parseBackup(readFileSync(new URL('./fixtures/backup-1.1.1.json', import.meta.url), 'utf8'));
  assert.deepEqual(b.data.goals.map((g) => [g.name, g.icon, g.emoji]), [['Emergency fund', 'shield', '🛟'], ['Wedding fund', 'gem', '💍']]);
  assert.ok(b.data.goals.every((g) => /^#[0-9A-F]{6}$/i.test(g.color)));
});

test('an exported icon key is kept, and an unknown one is replaced by the default for the name', () => {
  const r = parseBackup(JSON.stringify(buildBackup(sample())));
  assert.equal(r.data.goals[1].icon, 'piggy-bank'); // a user's own choice survives (not reset to trending-up)
  const b = buildBackup(sample());
  b.categories[0].icon = 'not-an-icon';
  assert.equal(parseBackup(JSON.stringify(b)).data.categories[0].icon, 'shopping-basket');
});

test('a backup from the previous version (schema 3, no cycles) imports in calendar-month mode', () => {
  const b = buildBackup(sample());
  b.schema = 3;
  delete b.periodSettings; delete b.cycles; delete b.cycleBudgets;
  const r = parseBackup(JSON.stringify(b));
  assert.ok(r.ok, r.error);
  assert.equal(r.hasCycleData, false);
  assert.deepEqual(r.data.periodSettings, { mode: 'month', nthLast: 2, holidays: [] });
  assert.deepEqual([r.data.cycles, r.data.cycleBudgets], [[], {}]);
  assert.equal(r.data.income.length, 2); // and the rest of a schema-3 file still comes through
});

test('pay-cycle settings, starts and budgets round-trip; damaged ones are refused whole', () => {
  const r = parseBackup(JSON.stringify(buildBackup(sample())));
  assert.deepEqual([r.data.periodSettings, r.data.cycles, r.data.cycleBudgets], [sample().periodSettings, sample().cycles, sample().cycleBudgets]);
  assert.equal(bad((b) => { b.periodSettings.mode = 'weekly'; }).ok, false);
  assert.equal(bad((b) => { b.periodSettings.nthLast = 0; }).ok, false);
  assert.equal(bad((b) => { b.periodSettings.holidays = ['2026-02-30']; }).ok, false);
  assert.equal(bad((b) => { b.cycles[1].source = 'guess'; }).ok, false);
  assert.equal(bad((b) => { b.cycles[1].start = '2026-10-29'; }).ok, false); // two cycles starting the same day
  assert.equal(bad((b) => { b.cycles.push({ start: '2026-11-30', source: 'confirmed' }); }).ok, false); // a second "November"
  assert.equal(bad((b) => { b.cycleBudgets['2026-11'].ghost = 5; }).ok, false);
  assert.equal(bad((b) => { b.cycleBudgets['2026-11'].food = 1.5; }).ok, false);
  assert.equal(bad((b) => { delete b.cycles; }).ok, false);
});

// ---------- 1.5.0: payment methods, goal values, net-worth items, templates ----------
test('expenses in older backups import with mode Unspecified; the CC Payment category is not counted, and its expenses neither', () => {
  const old = parseBackup(readFileSync(new URL('./fixtures/backup-1.0.2.json', import.meta.url), 'utf8'));
  assert.ok(old.ok && old.data.entries.every((e) => e.mode === 'unspecified' && e.instrumentId === null && e.excluded === false));
  assert.ok(old.data.categories.every((c) => c.countInSpending === true));
  assert.equal(old.hasValueData, false);
  assert.deepEqual([old.data.snapshots, old.data.netItems, old.data.templates, old.data.instruments, old.data.people], [[], [], [], [], []]);
  const b = buildBackup(sample());
  b.schema = 4;
  for (const k of ['snapshots', 'netItems', 'templates', 'instruments', 'people']) delete b[k];
  for (const e of b.entries) { delete e.mode; delete e.instrumentId; delete e.excluded; }
  for (const c of b.categories) delete c.countInSpending;
  const r4 = parseBackup(JSON.stringify(b));
  assert.ok(r4.ok, r4.error);
  assert.deepEqual(r4.data.categories.map((c) => [c.name, c.countInSpending]), [['Groceries', true], ['CC Payment', false]]);
  assert.deepEqual(r4.data.entries.map((e) => [e.mode, e.excluded]), [['unspecified', false], ['unspecified', true]]);
});

test('this version keeps each mode, card or account and the count-in-spending flags exactly', () => {
  const r = parseBackup(JSON.stringify(buildBackup(sample())));
  assert.deepEqual(r.data.entries.map((e) => [e.mode, e.instrumentId, e.excluded]), [['credit', 'i1', false], ['upi', null, true]]);
  // An unknown mode can't break the app: it becomes Unspecified.
  assert.equal(bad((b) => { b.entries[0].mode = 'cheque'; b.entries[0].instrumentId = null; }).data.entries[0].mode, 'unspecified');
});

test('card numbers are never imported, and names come in as plain text', () => {
  const r = bad((b) => { b.instruments[0].name = 'HDFC 4111 1111 1111 1111'; });
  assert.equal(r.ok, false);
  assert.match(r.error, /card number/);
  assert.equal(bad((b) => { b.instruments[0].name = 'Card 1234'; }).ok, true); // a few digits are fine
  const p = parseBackup(JSON.stringify(buildBackup(sample())));
  assert.equal(p.data.people[1].name, '<b>Ravi</b>'); // kept literally: the app renders names as text
});

test('a schema 4 backup (1.4.0) still imports: no values, items or templates in it', () => {
  const b = buildBackup(sample());
  b.schema = 4;
  for (const k of ['snapshots', 'netItems', 'templates', 'instruments', 'people']) delete b[k];
  const r = parseBackup(JSON.stringify(b));
  assert.ok(r.ok, r.error);
  assert.equal(r.hasValueData, false);
  assert.equal(r.hasCycleData, true);
  assert.deepEqual([r.counts.snapshots, r.counts.netItems, r.counts.templates, r.counts.instruments, r.counts.people], [0, 0, 0, 0, 0]);
});

test('damaged goal values, net-worth items and templates are refused whole', () => {
  const cases = [
    (b) => { delete b.snapshots; },
    (b) => { b.snapshots[0].goalId = 'nope'; },
    (b) => { b.snapshots[0].bucketId = 'b9'; },
    (b) => { b.snapshots[0].value = -1; },
    (b) => { b.snapshots[0].value = 1.5; },
    (b) => { b.snapshots[0].date = '2026-13-01'; },
    (b) => { b.snapshots[1].id = 's1'; },
    (b) => { b.netItems[0].kind = 'debt'; },
    (b) => { b.netItems[0].name = '  '; },
    (b) => { b.netItems[0].history = []; },
    (b) => { b.netItems[0].history[0].value = -5; },
    (b) => { b.templates[0].categoryId = 'gone'; },
    (b) => { b.templates[0].amount = 0; },
    (b) => { b.templates[0].mode = 'cheque'; },
    (b) => { b.templates[0].instrumentId = 'i1'; }, // a credit card on a cash template
    (b) => { delete b.instruments; },
    (b) => { b.instruments[0].mode = 'unspecified'; },
    (b) => { b.instruments[0].name = ''; },
    (b) => { b.instruments[1].id = 'i1'; },
    (b) => { b.entries[0].instrumentId = 'nope'; },
    (b) => { b.entries[0].instrumentId = 'i2'; }, // a debit card on a credit-card expense
    (b) => { delete b.categories[0].countInSpending; },
    (b) => { delete b.people; },
    (b) => { b.people[0].name = ' '; },
    (b) => { b.people[1].id = 'p1'; },
    (b) => { b.templates[0].id = '<x>'; },
  ];
  for (const [i, c] of cases.entries()) {
    const r = bad(c);
    assert.equal(r.ok, false, `case ${i}`);
    assert.ok(r.error, `case ${i}`);
  }
});

test('net-worth history is sorted by date on import, and names are trimmed', () => {
  const r = bad((b) => { b.netItems[0].history.reverse(); b.netItems[0].name = '  Home loan  '; });
  assert.ok(r.ok, r.error);
  assert.deepEqual(r.data.netItems[0].history.map((x) => x.date), ['2026-10-01', '2026-11-01']);
  assert.equal(r.data.netItems[0].name, 'Home loan');
});
