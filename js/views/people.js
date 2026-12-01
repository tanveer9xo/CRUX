// People: a list of names (nicknames are fine) for lending and anything else that needs a person. Add, rename,
// archive (hidden from pickers, history kept) and merge two into one. Names are only ever shown as text.
// personPicker() is the chooser other screens use: search, autocomplete as you type, and "Add new".
import { h, icon, sheet, toast, confirmDialog } from '../ui.js';
import { state, addPerson, renamePerson, setPersonArchived, mergePeople, personById } from '../store.js';
import { findPeople, personNameProblem } from '../modes.js';
import { refresh, go } from '../router.js';
import { emptyState } from './common.js';

export const name = 'people';
export const tab = null;
export const title = 'People';

let search = ''; // kept while the screen redraws

export function render() {
  const list = h('ul', { class: 'plain-list', id: 'people-list' });
  const archivedBox = h('div', {});
  const err = h('p', { class: 'form-error', role: 'alert', id: 'people-err' });
  const input = h('input', {
    type: 'search', class: 'input search-input', id: 'people-search', placeholder: 'Search or add a name', 'aria-label': 'Search or add a name',
    value: search, autocomplete: 'off', enterkeyhint: 'done', maxlength: '40',
    oninput: () => { search = input.value; err.textContent = ''; draw(); },
    onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } },
  });
  const addBtn = h('button', { class: 'btn btn-primary btn-small', type: 'button', id: 'people-add', onclick: () => add() }, icon('plus', 'ic ic-sm'), 'Add');

  async function add() {
    const n = input.value.trim();
    const bad = personNameProblem(state.people, n);
    if (bad) { err.textContent = bad; input.focus(); return; }
    const p = await addPerson(n);
    search = '';
    refresh();
    toast(`Added ${p.name}`);
  }

  function draw() {
    const shown = findPeople(state.people, search);
    const typed = search.trim();
    addBtn.disabled = !typed;
    addBtn.lastChild.textContent = typed && !shown.some((p) => p.name.toLowerCase() === typed.toLowerCase()) ? `Add “${typed.length > 14 ? `${typed.slice(0, 13)}…` : typed}”` : 'Add';
    list.replaceChildren(...shown.map((p) => h('li', { class: 'plain-row person-row', dataset: { id: p.id } },
      h('span', { class: 'avatar', 'aria-hidden': 'true' }, initials(p.name)),
      h('span', { class: 'grow person-name' }, p.name),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Edit ${p.name}`, onclick: () => personSheet(p) }, icon('edit')))));
    if (!shown.length) list.replaceChildren(h('li', {}, emptyState(typed ? `No one called “${typed}”` : 'No people yet', typed ? 'Tap Add to add them.' : 'Add the names you lend to or share costs with. A nickname is enough.', null, 'users')));
    const archived = state.people.filter((p) => p.archived);
    archivedBox.replaceChildren(archived.length ? h('details', { class: 'archived' }, h('summary', {}, `Archived (${archived.length})`),
      h('ul', { class: 'plain-list' }, archived.map((p) => h('li', { class: 'plain-row' }, h('span', { class: 'grow person-name' }, p.name),
        h('button', { class: 'btn btn-small', type: 'button', onclick: async () => {
          try { await setPersonArchived(p.id, false); refresh(); toast(`${p.name} is back`); } catch (e) { toast(e.message); }
        } }, 'Restore'))))) : '');
  }
  draw();

  return h('div', { class: 'page people' },
    h('header', { class: 'page-head' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Back to Settings', onclick: () => go('#/settings') }, icon('left')),
      h('h1', {}, 'People'),
      h('span', { class: 'icon-btn-spacer' })),
    h('p', { class: 'muted small lede' }, 'Names only, as you’d say them. Renaming updates everywhere; archiving hides a name but keeps its history.'),
    h('div', { class: 'search-row people-add' }, icon('search', 'ic search-ic'), input, addBtn),
    err,
    h('section', { class: 'card' }, list),
    archivedBox);
}

/** Up to two initials from the words that start with a letter or digit ("Sam (college)" → "S"); "?" if none. */
const initials = (n) => n.trim().split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w)).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase() || '?';

/** Rename, archive or merge one person. */
function personSheet(p) {
  sheet(p.name, (close) => {
    const err = h('p', { class: 'form-error', role: 'alert', id: 'person-err' });
    const nameIn = h('input', { class: 'input', id: 'person-name', maxlength: '40', value: p.name, autocomplete: 'off', autofocus: true, 'aria-label': 'Name', oninput: () => { err.textContent = ''; } });
    const save = async () => {
      try {
        const r = await renamePerson(p.id, nameIn.value);
        close();
        refresh();
        toast(`Renamed to ${r.name}`);
      } catch (e) { err.textContent = e.message; nameIn.focus(); }
    };
    return h('form', { class: 'sheet-body', novalidate: true, onsubmit: (e) => { e.preventDefault(); save(); } },
      nameIn, err,
      h('button', { class: 'btn btn-primary btn-big', type: 'submit', id: 'person-save' }, icon('check'), 'Save name'),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn', type: 'button', id: 'person-merge', onclick: () => {
          close();
          personPicker({
            title: `Merge ${p.name} into…`, exclude: [p.id], allowAdd: false,
            onPick: async (into) => {
              const ok = await confirmDialog({
                title: `Merge ${p.name} into ${into.name}?`,
                body: [`Everything recorded with ${p.name} moves to ${into.name}, and ${p.name} is removed from the list.`, 'This can’t be undone.'],
                ok: 'Merge', danger: true,
              });
              if (!ok) return;
              await mergePeople(p.id, into.id);
              refresh();
              toast(`Merged ${p.name} into ${into.name}`);
            },
          });
        } }, 'Merge into…'),
        h('button', { class: 'btn btn-ghost-danger', type: 'button', id: 'person-archive', onclick: async () => {
          await setPersonArchived(p.id, true);
          close();
          refresh();
          toast(`${p.name} archived`, { action: 'Undo', onAction: async () => { await setPersonArchived(p.id, false); refresh(); } });
        } }, icon('archive'), 'Archive')));
  });
}

/**
 * Choose a person: a list with search that narrows as you type (autocomplete), plus "Add new" for a name that isn't
 * there yet. Archived people aren't offered. Calls onPick(person) with the chosen (or newly added) person.
 */
export function personPicker({ title: heading = 'Choose a person', onPick, exclude = [], allowAdd = true } = {}) {
  sheet(heading, (close) => {
    const err = h('p', { class: 'form-error', role: 'alert' });
    const list = h('ul', { class: 'plain-list picker-list', id: 'person-picker-list', role: 'listbox', 'aria-label': 'People' });
    const input = h('input', {
      type: 'search', class: 'input', id: 'person-picker-search', placeholder: allowAdd ? 'Type a name' : 'Search', autocomplete: 'off', autofocus: true, maxlength: '40', 'aria-label': 'Search people',
      oninput: () => { err.textContent = ''; draw(); },
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); const first = list.querySelector('button'); first?.click(); } },
    });
    const pick = (p) => { close(); onPick(p); };
    const draw = () => {
      const typed = input.value.trim();
      const found = findPeople(state.people, typed).filter((p) => !exclude.includes(p.id)).slice(0, 30);
      const exact = found.some((p) => p.name.toLowerCase() === typed.toLowerCase());
      list.replaceChildren(
        ...found.map((p) => h('li', {}, h('button', { class: 'pick-row', type: 'button', role: 'option', dataset: { id: p.id }, onclick: () => pick(personById(p.id)) },
          h('span', { class: 'avatar', 'aria-hidden': 'true' }, initials(p.name)), h('span', { class: 'grow' }, p.name)))),
        ...(allowAdd && typed && !exact ? [h('li', {}, h('button', { class: 'pick-row pick-add', type: 'button', id: 'person-picker-add', onclick: async () => {
          const bad = personNameProblem(state.people, typed);
          if (bad) { err.textContent = bad; return; }
          pick(await addPerson(typed));
        } }, icon('plus', 'ic'), h('span', { class: 'grow' }, `Add new: ${typed}`)))] : []),
        ...(!found.length && !(allowAdd && typed) ? [h('li', { class: 'muted small' }, typed ? 'No one matches.' : 'No people yet.')] : []));
    };
    draw();
    return h('div', { class: 'sheet-body' }, input, err, list);
  });
}
