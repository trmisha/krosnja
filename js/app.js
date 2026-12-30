import * as store from './store.js';
import { signIn, signOut } from './auth.js';
import { index, childrenOf, siblingsOf, pathsFrom, kinship, sideOf, SIDE } from './kin.js';
import { TreeView } from './view.js';
import { h, fullName, years, initials } from './ui.js';
import { createAlbum, thumbs } from './album.js';

const $ = s => document.querySelector(s);
const uid = () => crypto.randomUUID();
let tree, pages = [], view, selected = null, paths, byId;

const blank = o => ({ id: uid(), first: '', last: '', gender: '', birth: '', death: '', deceased: false, place: '', photo: '', parents: [], partners: [], ...o });
const kin = id => kinship(paths.get(id), byId);

function toast(text) {
  const t = $('#toast'); t.textContent = text;
  // Popover drži poruku i iznad otvorenog albuma.
  if (t.matches(':popover-open')) t.hidePopover();
  t.showPopover(); t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 3800);
}

const UPGRADE = 'Baza još nije spremna za ovo. Pokreni ponovo supabase/schema.sql u Supabase SQL Editoru.';

async function guard(work) {
  try { await work(); return true; } catch (e) {
    console.error(e);
    toast(e.message === 'needs_upgrade' ? UPGRADE
      : e.message === 'memory_arrived' ? 'Na ovu stranu je u međuvremenu stiglo sećanje preko linka. Odustani od izmene, pa osveži stranicu.'
      : store.online ? 'Čuvanje nije uspelo. Proveri internet vezu, pa pokušaj ponovo.'
      : 'Čuvanje nije uspelo. Proveri da li na uređaju ima slobodnog prostora, pa pokušaj ponovo.');
    return false;
  }
}

const pagesOf = id => pages.filter(p => p.personId === id).sort((a, b) => a.created - b.created);

function refresh() {
  byId = index(tree.people); paths = pathsFrom(tree.people, tree.meId);
  view.setData(tree, { kin, side: id => sideOf(paths.get(id), byId), pageCount: id => pagesOf(id).length });
  view.select(selected);
  $('#family').textContent = tree.name;
  $('#names').replaceChildren(...tree.people.filter(p => p.first || p.last).map(p => h('option', { value: fullName(p) }, kin(p.id))));
  const sides = new Set(tree.people.map(p => sideOf(paths.get(p.id), byId)));
  $('#legend').hidden = !(sides.has(SIDE.father) || sides.has(SIDE.mother));
}

// Izmena se prvo sačuva, pa tek onda prikaže.
async function commit(change) {
  const next = structuredClone(tree);
  try { change(next); await store.saveTree(next); } catch (e) {
    if (e.message !== 'tree_conflict') return guard(() => { throw e; });
    // Neko je na drugom uređaju sačuvao noviju verziju. Forma ostaje otvorena da se unos ne izgubi.
    if (await guard(async () => { [tree, pages] = await Promise.all([store.loadTree(), store.loadPages()]); })) {
      refresh(); toast('Krošnja je u međuvremenu izmenjena na drugom uređaju. Učitana je nova verzija, pa sačuvaj ponovo.');
    }
    return false;
  }
  tree = next; refresh();
  return true;
}

/* ---------- Panel ---------- */

const isNarrow = () => matchMedia('(max-width: 760px)').matches;

function showPanel(...content) {
  const p = $('#panel');
  p.replaceChildren(...content.flat().filter(Boolean));
  p.hidden = false; p.scrollTop = 0;
  document.body.classList.add('has-panel');
  view.setInsets(isNarrow() ? { bottom: p.offsetHeight } : { right: p.offsetWidth + 16 });
  view.draw();
}

function closePanel() {
  $('#panel').hidden = true; document.body.classList.remove('has-panel');
  const id = selected; selected = null; view.select(null); view.setInsets({}); view.draw();
  view.els.get(id)?.focus({ preventScroll: true });
}

const back = (title, id) => h('header', { class: 'phead' },
  h('button', { type: 'button', class: 'link', onclick: () => openPerson(id, false) }, '← Nazad'), h('h2', {}, title));

const album = createAlbum({
  toast, guard, pagesOf, person: id => byId.get(id),
  saved: p => { pages = [...pages.filter(x => x.id !== p.id), p]; refresh(); openPerson(p.personId, false); },
  removed: p => { pages = pages.filter(x => x.id !== p.id); refresh(); openPerson(p.personId, false); },
});

function openPerson(id, move = true) {
  const p = byId.get(id); if (!p) return;
  selected = id; view.select(id);
  const mine = pagesOf(id);
  const has = g => p.parents.some(x => byId.get(x)?.gender === g);
  const relatives = [];
  if (p.parents.length < 2) {
    if (!has('f')) relatives.push(['majku', 'parent', 'f']);
    if (!has('m')) relatives.push(['oca', 'parent', 'm']);
  }
  relatives.push(['brata', 'sibling', 'm'], ['sestru', 'sibling', 'f'], ['partnera', 'partner', ''], ['sina', 'child', 'm'], ['ćerku', 'child', 'f']);

  showPanel(
    h('header', { class: 'who' },
      h('div', { class: 'portrait' }, p.photo ? h('img', { src: p.photo, alt: '' }) : initials(p)),
      h('div', {}, h('h2', {}, fullName(p)), h('p', {}, [id === tree.meId ? 'to si ti' : kin(id), years(p), p.place].filter(Boolean).join(', '))),
      h('button', { type: 'button', class: 'x', 'aria-label': 'Zatvori', onclick: closePanel }, '×')),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'link', onclick: () => editPerson(id) }, 'Izmeni podatke'),
      id !== tree.meId && h('button', { type: 'button', class: 'link danger', onclick: () => removePerson(id) }, 'Ukloni')),
    h('section', {}, h('h3', {}, mine.length ? `Album (${mine.length})` : 'Album'),
      mine.length ? thumbs(mine, p => album.open(id, p.id)) : h('p', { class: 'quiet' }, 'Album je prazan. Dodaj sliku, napiši šta je na njoj i snimi sećanje.'),
      h('button', { type: 'button', class: 'primary', onclick: () => album.open(id, null) }, 'Dodaj stranu')),
    h('section', {}, h('h3', {}, 'Dodaj u porodicu'),
      h('div', { class: 'chips' }, relatives.map(([label, rel, g]) =>
        h('button', { type: 'button', class: 'chip', onclick: () => addRelative(id, rel, g, label) }, `+ ${label}`)))));
  if (move) view.focus(id);
}

/* ---------- Osobe ---------- */

async function shrink(file) {
  const img = await createImageBitmap(file), s = Math.min(img.width, img.height), c = document.createElement('canvas');
  c.width = c.height = 360;
  c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 360, 360);
  return c.toDataURL('image/jpeg', .85);
}

function personForm(p, { extra, submit, onsave, askGender }) {
  let photo = p.photo;
  const field = (name, label, attrs = {}) => h('label', {}, label, h('input', { name, value: p[name], maxlength: '80', autocomplete: 'off', ...attrs }));
  const preview = h('div', { class: 'portrait' }, photo ? h('img', { src: photo, alt: '' }) : initials(p));
  const death = h('div', { hidden: !p.deceased }, field('death', 'Godina smrti', { inputmode: 'numeric', maxlength: '20' }));
  const form = h('form', { onsubmit: async e => {
    e.preventDefault();
    const f = new FormData(form), v = n => (f.get(n) ?? '').toString().trim();
    const deceased = f.has('deceased'), btn = form.querySelector('.primary');
    if (askGender && !f.has('gender')) { toast('Izaberi pol, od njega zavisi naziv srodstva.'); form.elements.gender.focus(); return; }
    btn.disabled = true;
    await onsave({ first: v('first'), last: v('last'), gender: v('gender'), birth: v('birth'), place: v('place'), deceased, death: deceased ? v('death') : '', photo }, f);
    btn.disabled = false;
  } },
    h('div', { class: 'photo' }, preview, h('label', { class: 'link file' }, 'Izaberi fotografiju',
      h('input', { type: 'file', accept: 'image/*', onchange: async e => {
        const file = e.target.files[0]; if (!file) return;
        try { photo = await shrink(file); preview.replaceChildren(h('img', { src: photo, alt: '' })); }
        catch { toast('Ova slika ne može da se otvori. Probaj JPG ili PNG.'); }
      } }))),
    h('div', { class: 'two' }, field('first', 'Ime', { required: true }), field('last', 'Prezime')),
    h('label', {}, 'Pol', h('select', { name: 'gender' }, [['f', 'Žensko'], ['m', 'Muško'], ['', 'Ne želim da navedem']].map(([v, t]) =>
      h('option', { value: v, selected: !askGender && p.gender === v }, t)),
      askGender && h('option', { value: '', disabled: true, selected: true }, 'Izaberi'))),
    h('div', { class: 'two' }, field('birth', 'Godina rođenja', { inputmode: 'numeric', maxlength: '20' }), field('place', 'Mesto')),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'deceased', checked: !!p.deceased, onchange: e => { death.hidden = !e.target.checked; } }), 'Više nije sa nama'),
    death, extra, h('button', { class: 'primary' }, submit));
  return form;
}

function editPerson(id) {
  const p = byId.get(id);
  showPanel(back('Podaci', id), personForm(p, { submit: 'Sačuvaj', onsave: async d => {
    if (await commit(t => Object.assign(t.people.find(x => x.id === id), d))) openPerson(id, false);
  } }));
}

const checks = (name, title, people) => people.length ? h('fieldset', {}, h('legend', {}, title), people.map(c =>
  h('label', { class: 'check' }, h('input', { type: 'checkbox', name, value: c.id, checked: true }), fullName(c)))) : null;

const pair = (a, b) => {
  if (!a.partners.includes(b.id)) a.partners.push(b.id);
  if (!b.partners.includes(a.id)) b.partners.push(a.id);
};

function addRelative(id, rel, gender, label) {
  const p = byId.get(id);
  let extra = null, last = '';
  if (rel === 'parent') {
    extra = checks('share', 'Isti roditelj i za:', siblingsOf(tree.people, id).filter(s => s.parents.length < 2));
    if (gender === 'm') last = p.last;
  } else if (rel === 'partner') {
    extra = checks('share', 'Zajednička deca:', childrenOf(tree.people, id).filter(c => c.parents.length < 2));
  } else if (rel === 'child') {
    last = p.gender === 'm' ? p.last : byId.get(p.partners[0])?.last ?? p.last;
    if (p.partners.length) extra = h('label', {}, 'Drugi roditelj', h('select', { name: 'other' },
      p.partners.map(x => h('option', { value: x }, fullName(byId.get(x)))), h('option', { value: '' }, 'Neko drugi')));
  } else last = p.last;

  showPanel(back(`Dodaj ${label}`, id), h('p', { class: 'quiet' }, `Za: ${fullName(p)}`),
    personForm(blank({ gender, last }), { extra, askGender: !gender, submit: 'Dodaj u krošnju', onsave: async (d, f) => {
      const n = blank(d);
      const ok = await commit(t => {
        const get = x => t.people.find(q => q.id === x), me = get(id), share = f.getAll('share').map(get);
        t.people.push(n);
        if (rel === 'parent') {
          if (me.parents[0]) pair(n, get(me.parents[0]));
          [me, ...share].forEach(c => c.parents.push(n.id));
        } else if (rel === 'partner') {
          pair(me, n); share.forEach(c => c.parents.push(n.id));
        } else if (rel === 'child') {
          n.parents = [id, f.get('other')].filter(Boolean);
        } else {
          // Braću i sestre povezuje roditelj. Ako ga još nema, ostaje prazno mesto koje se kasnije popuni.
          if (!me.parents.length) { const g = blank(); t.people.push(g); me.parents.push(g.id); }
          n.parents = [...me.parents];
        }
      });
      if (!ok) return;
      toast(`${d.first} je sada u krošnji.`);
      openPerson(id, false);
      view.fit();
    } }));
  if (!isNarrow()) $('#panel input[name=first]').focus({ preventScroll: true });
}

async function removePerson(id) {
  const p = byId.get(id);
  const rest = tree.people.filter(x => x.id !== id).map(x => ({ ...x, parents: x.parents.filter(y => y !== id), partners: x.partners.filter(y => y !== id) }));
  if (pathsFrom(rest, tree.meId).size < rest.length) {
    toast('Preko ove osobe su povezani drugi članovi. Prvo ukloni njih ili samo izmeni podatke.');
    return;
  }
  const own = pagesOf(id);
  if (!confirm(`Ukloniti osobu ${fullName(p)}${own.length ? ` i ceo njen album (strana: ${own.length})` : ''}? Ovo ne može da se vrati.`)) return;
  if (!await guard(async () => { for (const p of own) await store.deletePage(p); })) return;
  pages = pages.filter(p => p.personId !== id);
  if (await commit(t => { t.people = rest; })) closePanel();
}

/* ---------- Pokretanje ---------- */

async function begin() {
  document.body.classList.add('in');
  $('#welcome').hidden = true; $('#stage').inert = false;
  document.querySelectorAll('.chrome').forEach(e => { e.hidden = false; });
  refresh(); view.fit();
}

$('#start').addEventListener('submit', async e => {
  e.preventDefault();
  const f = new FormData(e.target), v = n => f.get(n).trim();
  const me = blank({ first: v('first'), last: v('last'), gender: v('gender') });
  const t = { name: v('family'), meId: me.id, people: [me] };
  if (!await guard(() => store.saveTree(t))) return;
  navigator.storage?.persist?.();
  tree = t; await begin(); openPerson(me.id, false); view.fit();
});

async function importFile(e) {
  const file = e.target.files[0]; e.target.value = '';
  if (!file || (tree && !confirm('Uvoz zamenjuje celu trenutnu krošnju i sve albume. Nastaviti?'))) return;
  toast('Učitavam kopiju…');
  try { await store.importAll(file); location.reload(); }
  catch (err) { console.error(err); toast(err.message === 'needs_upgrade' ? UPGRADE : err instanceof SyntaxError || ['format', 'audio'].includes(err.message)
    ? 'Ovaj fajl nije ispravna kopija krošnje. Ništa nije promenjeno.' : 'Uvoz nije uspeo i ništa nije promenjeno. Pokušaj ponovo.'); }
}
document.querySelectorAll('.import').forEach(i => i.addEventListener('change', importFile));

$('#export').addEventListener('click', () => guard(async () => {
  toast('Pripremam kopiju, ovo može da potraje ako ima dosta snimaka…');
  const u = URL.createObjectURL(await store.exportAll());
  h('a', { href: u, download: `krosnja-${new Date().toISOString().slice(0, 10)}.krosnja` }).click();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
  $('#menu').open = false;
}));
$('#in').onclick = () => view.zoom(1.3);
$('#out').onclick = () => view.zoom(1 / 1.3);
$('#fit').onclick = () => view.fit();
$('#home').onclick = () => openPerson(tree.meId);
$('#find').addEventListener('input', e => {
  const p = tree.people.find(x => fullName(x).toLowerCase() === e.target.value.trim().toLowerCase());
  if (p) { openPerson(p.id); }
});
$('#search').addEventListener('submit', e => {
  e.preventDefault();
  const t = $('#find').value.trim().toLowerCase(); if (!t) return;
  const p = tree.people.find(x => fullName(x).toLowerCase().includes(t));
  p ? openPerson(p.id) : toast('Nema nikoga sa tim imenom.');
});
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#album').open && !$('#panel').hidden && !e.target.matches('input,textarea,select')) closePanel(); });

view = new TreeView({ canvas: $('#sky'), layer: $('#people'), stage: $('#stage'), onSelect: openPerson });

async function boot() {
  $('#failed').hidden = true;
  if (store.online) {
    const email = await signIn(toast);
    $('#account').hidden = false; $('#email').textContent = email;
    $('#where').textContent = 'Krošnja se čuva na tvom nalogu i vidiš je samo ti.';
  }
  [tree, pages] = await Promise.all([store.loadTree(), store.loadPages(), store.loadLinks()]);
  if (tree) { begin(); return news(); }
  const old = store.online && await store.localTree();
  if (old) {
    $('#move').hidden = false;
    $('#move p').textContent = `Na ovom uređaju već postoji ${old.name} (osoba: ${old.people.length}).`;
  }
  $('#welcome').hidden = false;
}
async function run() {
  try { await boot(); } catch (e) {
    console.error(e); $('#failed').hidden = false;
    $('#failed p').textContent = store.online ? 'Krošnja ne može da se učita. Podaci su sigurni na nalogu. Proveri internet vezu, pa pokušaj ponovo.'
      : 'Pregledač ne dozvoljava čuvanje podataka. Isključi privatni režim, pa pokušaj ponovo.';
  }
}
// Sećanja koja su stigla preko linka. Šta je već viđeno pamti se na ovom uređaju.
async function checkNews() {
  const used = await store.loadLinks(), key = 'krosnja-seen', seen = Number(localStorage.getItem(key)) || 0;
  const fresh = used.filter(l => l.used > seen).sort((a, b) => b.used - a.used);
  if (!fresh.length) return;
  if (fresh.some(l => !pages.find(p => p.id === l.pageId)?.memoryPath)) { pages = await store.loadPages(); refresh(); album.reload(); }
  const page = pages.find(p => p.id === fresh[0].pageId), box = $('#news');
  if (!page) return;
  $('#news span').textContent = fresh.length === 1 ? `Stiglo je sećanje: ${page.question || fullName(byId.get(page.personId))}` : `Stigla su nova sećanja (${fresh.length})`;
  box.hidden = false;
  $('#news-open').onclick = () => { done(); openPerson(page.personId); album.open(page.personId, page.id); };
  $('#news-close').onclick = done;
  function done() { localStorage.setItem(key, fresh[0].used); box.hidden = true; }
}
const news = () => store.online && tree && checkNews().catch(e => console.warn(e));
document.addEventListener('visibilitychange', () => { if (!document.hidden) news(); });
$('#retry').onclick = run;
$('#signout').onclick = () => guard(signOut);
$('#move button').onclick = async e => {
  e.target.disabled = true; e.target.textContent = 'Prebacujem…';
  if (await guard(store.moveLocalToAccount)) location.reload();
  e.target.disabled = false; e.target.textContent = 'Prebaci na moj nalog';
};
run();
