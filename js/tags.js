// Označavanje osoba na strani albuma: pretraga po imenu i izabrane osobe.
import { h, fullName } from './ui.js';

const fold = s => s.toLowerCase().replaceAll('đ', 'dj').normalize('NFD').replace(/\p{M}/gu, '');

export function tagField({ tagged, people, person, kin, face, onchange }) {
  let ids = [...tagged], found = [];
  const chosen = h('div', { class: 'tagged' }), list = h('div', { class: 'found' });
  const input = h('input', { type: 'text', autocomplete: 'off', placeholder: 'Upiši ime', oninput: search, onkeydown: e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (found[0]) add(found[0].id);
  } });
  const set = next => { ids = next; onchange(ids); draw(); };
  function add(id) { set([...ids, id]); input.value = ''; search(); input.focus(); }

  function search() {
    const words = fold(input.value).split(/\s+/).filter(Boolean);
    found = words.length ? people.filter(p => (p.first || p.last) && !ids.includes(p.id)
      && words.every(w => fold(fullName(p)).split(/\s+/).some(n => n.startsWith(w)))).slice(0, 6) : [];
    list.replaceChildren(...(found.length || !words.length ? found.map(p =>
      h('button', { type: 'button', onclick: () => add(p.id) }, face(p), h('span', {}, fullName(p), h('small', {}, [kin(p.id), p.birth && `${p.birth}.`].filter(Boolean).join(', ')))))
      : [h('p', { class: 'quiet', role: 'status' }, 'Nema druge osobe sa tim imenom.')]));
  }
  function draw() {
    chosen.hidden = !ids.length;
    chosen.replaceChildren(h('div', {}, ids.map(id => h('button', { type: 'button', class: 'who-chip', 'aria-label': `Skloni oznaku: ${fullName(person(id))}`,
      onclick: () => { set(ids.filter(x => x !== id)); search(); input.focus(); } }, face(person(id)), fullName(person(id)), h('b', {}, '×')))));
  }
  draw();
  return h('div', { class: 'tags' }, h('label', {}, 'Označi još nekoga', input), list, chosen, h('small', {}, 'Strana će se videti i u albumima označenih osoba.'));
}
