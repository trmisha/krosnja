// Nova porodica od dela postojeće: izbor osoba u krošnji i u spisku.
import { h, fullName } from './ui.js';
import { index, neighbours, pathsFrom } from './kin.js';

// Samo izabrane osobe, bez veza ka onima koji ostaju.
export const subset = (people, ids) => people.filter(p => ids.has(p.id))
  .map(p => ({ ...p, parents: p.parents.filter(x => ids.has(x)), partners: p.partners.filter(x => ids.has(x)) }));

// Partner, deca (i partnerova) i njihovi potomci.
export function closeFamily(people, me) {
  const byId = index(people), mine = byId.get(me), out = new Set([me, ...mine.partners]);
  for (let size = 0; size !== out.size;) {
    size = out.size;
    for (const p of people) if (p.parents.some(x => out.has(x))) out.add(p.id);
  }
  return out;
}

// Dodaje osobu i najkraći put do već izabranih, jer u krošnji svako mora da bude povezan.
export function include(people, ids, id) {
  const byId = index(people), from = new Map([[id, null]]), queue = [id];
  while (queue.length) {
    const at = queue.shift();
    if (ids.has(at)) {
      const out = new Set(ids);
      for (let x = at; x; x = from.get(x)) out.add(x);
      return out;
    }
    for (const n of neighbours(people, byId, at)) if (!from.has(n.id)) { from.set(n.id, at); queue.push(n.id); }
  }
  return ids;
}

// Sklanja osobu i sve koji bez nje više nisu povezani.
export function exclude(people, ids, id, me) {
  const left = new Set(ids); left.delete(id);
  return new Set(pathsFrom(subset(people, left), me).keys());
}

// Forma za panel. `mark(ids)` prikazuje izbor u krošnji, `create` pravi porodicu.
export function familyForm({ tree, me, kin, pageCount, toast, mark, create }) {
  const people = tree.people, mine = people.find(p => p.id === me), partner = people.find(p => p.id === mine.partners[0]);
  const near = [...pathsFrom(people, me).keys()].map(id => people.find(p => p.id === id));
  let ids = closeFamily(people, me);

  const name = h('input', { name: 'family', required: true, maxlength: '60', autocomplete: 'off', value: mine.first && partner?.first ? `${mine.first} i ${partner.first}` : 'Moja porodica' });
  const boxes = new Map(near.map(p => [p.id, h('input', { type: 'checkbox', disabled: p.id === me, onchange: () => toggle(p.id) })]));
  const albums = h('input', { type: 'checkbox', checked: true }), albumText = h('span');
  const albumRow = h('label', { class: 'tick' }, albums, albumText);
  const save = h('button', { class: 'primary' });

  function draw() {
    for (const [id, box] of boxes) box.checked = ids.has(id);
    const n = [...ids].reduce((s, id) => s + pageCount(id), 0);
    albumRow.hidden = !n; albumText.textContent = `Prenesi i njihove albume (strana: ${n})`;
    save.textContent = `Kreiraj porodicu (osoba: ${ids.size})`;
    mark(ids);
  }
  const names = list => list.map(id => fullName(people.find(p => p.id === id))).join(', ');
  function toggle(id) {
    if (save.disabled) return draw();
    if (id === me) return toast('Ti si uvek deo svoje porodice.');
    const was = ids;
    ids = ids.has(id) ? exclude(people, ids, id, me) : include(people, ids, id);
    const added = [...ids].filter(x => x !== id && !was.has(x)), gone = [...was].filter(x => x !== id && !ids.has(x));
    if (added.length) toast(`Dodati su i oni preko kojih ste povezani: ${names(added)}.`);
    if (gone.length) toast(`Sklonjeni su i oni koji su povezani preko te osobe: ${names(gone)}.`);
    draw();
  }
  const preset = (label, pick) => h('button', { type: 'button', class: 'chip', onclick: () => { if (!save.disabled) { ids = pick(); draw(); } } }, label);

  const el = h('form', { class: 'family', onsubmit: async e => {
    e.preventDefault();
    if (!name.value.trim()) return name.focus();
    const chosen = ids;
    save.disabled = true; save.textContent = 'Pravim porodicu…';
    await create({ name: name.value.trim(), ids: chosen, albums: albums.checked });
    save.disabled = false; draw();
  } },
    h('label', {}, 'Ime nove porodice', name),
    h('p', { class: 'quiet' }, 'Izaberi koga prenosiš: klikni na ljude u krošnji ili ih štikliraj u spisku.'),
    h('div', { class: 'chips' }, preset('Samo ja', () => new Set([me])), preset('Partner i deca', () => closeFamily(people, me)), preset('Svi', () => new Set(near.map(p => p.id)))),
    h('div', { class: 'picks', role: 'group', 'aria-label': 'Ko ide u novu porodicu' }, near.map(p =>
      h('label', { class: 'tick' }, boxes.get(p.id), h('span', {}, fullName(p), h('small', {}, p.id === me ? 'ti' : kin(p.id)))))),
    albumRow,
    h('p', { class: 'quiet' }, `Nastaje kopija, a „${tree.name}“ ostaje kakva jeste. Kasnije izmene se ne prenose iz jedne porodice u drugu. Novu porodicu vidiš samo ti, dok nekog ne pozoveš.`),
    save);
  return { el, toggle, draw, name };
}
