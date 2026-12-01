// Pieces shared by several screens.
import { h, icon, badge, sheet } from '../ui.js';
import { formatINR } from '../money.js';
import { monthLabel, addMonths, dayLabel } from '../dates.js';
import { catById, instrumentById } from '../store.js';
import { modeInfo, isCardBillCategory } from '../modes.js';
import { go } from '../router.js';

/** ‹ November 2026 › — `min`/`max` (month keys) disable the arrows at the ends. */
export function monthNav(month, onChange, { min, max } = {}) {
  const prev = addMonths(month, -1);
  const next = addMonths(month, 1);
  return h('div', { class: 'month-nav' },
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Previous month, ${monthLabel(prev)}`, disabled: !!min && prev < min, onclick: () => onChange(prev) }, icon('left')),
    h('h2', { class: 'month-nav-label', 'aria-live': 'polite' }, monthLabel(month)),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Next month, ${monthLabel(next)}`, disabled: !!max && next > max, onclick: () => onChange(next) }, icon('right')));
}

/** One expense as a tappable row that opens it for editing. */
export function entryRow(e, { showDate = false, select = null } = {}) {
  const cat = catById(e.categoryId);
  const name = cat?.name ?? 'Deleted category';
  const m = modeInfo(e.mode);
  const inst = e.instrumentId ? instrumentById(e.instrumentId)?.name : null;
  const paid = inst ? `${m.label} (${inst})` : m.label;
  const sub = [showDate ? dayLabel(e.date) : null, paid, e.note || null].filter(Boolean).join(' · ');
  const flag = e.excluded ? (isCardBillCategory(cat) ? 'Card bill: not counted as spending' : 'Not counted as spending') : null;
  const label = `${formatINR(e.amount)}, ${name}, ${sub}${flag ? `. ${flag}` : ''}`;
  const inner = [
    select ? h('input', { type: 'checkbox', class: 'entry-check', checked: select.checked(e.id), tabindex: '-1', 'aria-hidden': 'true' }) : badge(cat),
    h('span', { class: 'entry-text' }, h('span', { class: 'entry-cat' }, name),
      h('span', { class: 'entry-note' }, icon(m.icon, 'ic mode-ic'), sub),
      flag ? h('span', { class: 'entry-flag' }, flag) : null),
    h('span', { class: 'entry-amt num' }, formatINR(e.amount)),
    select ? null : icon('right', 'ic chev'),
  ];
  // In select mode (History → Select) a tap ticks the row instead of opening it.
  return h('li', {}, select
    ? h('button', { class: `entry${e.excluded ? ' entry-excluded' : ''}`, type: 'button', role: 'checkbox', 'aria-checked': String(select.checked(e.id)), 'aria-label': label, dataset: { id: e.id }, onclick: () => select.toggle(e.id) }, ...inner)
    : h('button', { class: `entry${e.excluded ? ' entry-excluded' : ''}`, type: 'button', onclick: () => go(`#/entry/${e.id}`), 'aria-label': `${label}. Edit`, dataset: { id: e.id } }, ...inner));
}

/** An "up 12%" style change pill. More spending reads as amber, less as green; always with an arrow and words. */
export function deltaPill(pct, diff) {
  if (pct === null) return h('span', { class: 'pill pill-new', title: 'Nothing to compare with last month' }, 'New');
  if (diff === 0) return h('span', { class: 'pill pill-flat' }, 'Same');
  const up = diff > 0;
  return h('span', { class: `pill ${up ? 'pill-up' : 'pill-down'}`, 'aria-label': `${Math.abs(pct)}% ${up ? 'more' : 'less'}` },
    icon(up ? 'arrow-up' : 'arrow-down'), `${Math.abs(pct)}%`);
}

/** A friendly empty state: an icon, what's missing, and (where there is one) the single next action. */
export function emptyState(title, text, action, iconName = 'info') {
  return h('div', { class: 'empty' }, icon(iconName, 'ic empty-icon'), h('p', { class: 'empty-title' }, title), text && h('p', { class: 'muted' }, text), action);
}

const MENU = [
  ['#/month', 'Month plan', 'month', 'Income minus budgets and goals, leftover, allocate'],
  ['#/income', 'Income', 'income', 'What came in, and recurring income like salary'],
  ['#/insights', 'Insights', 'chart', 'Spending against last month, trends, budget progress'],
  ['#/networth', 'Net worth', 'scale', 'Goals’ current values, assets and loans, 6-month trend'],
  ['#/year', 'Year', 'calendar', 'Income, spending and savings for the year'],
  ['#/plan', 'Plan', 'plan', 'Categories and monthly budgets'],
  ['#/settings', 'Settings', 'gear', 'Backup, install, updates, reset'],
];

/** The menu that holds the screens that aren't on the tab bar (Goals and Bills got those slots). */
export function openMenu() {
  sheet('More', (close) => h('nav', { class: 'menu-list', 'aria-label': 'More screens' },
    MENU.map(([href, label, ic, desc]) => h('a', {
      class: `menu-item${location.hash.split('?')[0] === href ? ' current' : ''}`, href,
      onclick: (e) => { e.preventDefault(); close(); go(href); },
    }, icon(ic), h('span', { class: 'menu-text' }, h('strong', {}, label), h('span', { class: 'muted small' }, desc))))));
}

export const menuButton = () => h('button', { class: 'icon-btn', type: 'button', id: 'menu-btn', 'aria-label': 'More: Insights, Plan, Settings', onclick: openMenu }, icon('menu'));

export const pageHead = (title, ...extra) => h('header', { class: 'page-head' }, h('h1', {}, title), h('div', { class: 'head-actions' }, ...extra, menuButton()));
