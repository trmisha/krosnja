import * as store from './store.js';
import { signIn, signOut } from './auth.js';
import { index, childrenOf, siblingsOf, pathsFrom, kinship, sideOf, SIDE } from './kin.js';
import { TreeView } from './view.js';
import { h, shareBox, fullName, years, initials } from './ui.js';
import { resize, cropper, showPhoto } from './photo.js';
import { createAlbum, thumbs } from './album.js';
import { byDate } from './dates.js';
import { familyForm, subset } from './family.js';

const $ = s => document.querySelector(s);
const uid = () => crypto.randomUUID();
let tree, pages = [], view, selected = null, paths, byId;
let picking = null; // otvoren izbor za novu porodicu

const blank = o => ({ id: uid(), first: '', last: '', gender: '', birth: '', death: '', deceased: false, place: '', photo: '', full: '', crop: null, parents: [], partners: [], ...o });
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

// Album osobe: strane iz njenog albuma i one na kojima je označena.
const pagesOf = id => pages.filter(p => p.personId === id || p.tagged.includes(id)).sort(byDate);
// Strane koje ostaju uz date osobe. Ako vlasnik albuma nije među njima, strana prelazi kod prve označene.
const pagesFor = ids => pages.flatMap(p => {
  const on = [p.personId, ...p.tagged].filter(x => ids.has(x));
  return on.length ? [{ ...p, personId: on[0], tagged: on.slice(1) }] : [];
});

function refresh() {
  byId = index(tree.people); paths = pathsFrom(tree.people, tree.meId);
  view.setData(tree, { kin, side: id => sideOf(paths.get(id), byId), pageCount: id => pagesOf(id).length });
  view.select(selected); picking?.draw();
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
    if (await guard(async () => { tree = await store.loadTree(); pages = await store.loadPages(); })) {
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
  stopPicking();
  $('#panel').hidden = true; document.body.classList.remove('has-panel');
  const id = selected; selected = null; view.select(null); view.setInsets({}); view.draw();
  view.els.get(id)?.focus({ preventScroll: true });
}

const back = (title, id) => h('header', { class: 'phead' },
  h('button', { type: 'button', class: 'link', onclick: () => openPerson(id, false) }, '← Nazad'), h('h2', {}, title));

const isOwner = () => store.access().role === 'owner';
const canEditTree = () => store.access().role !== 'member';
const myPerson = () => store.access().person ?? tree.meId;
const pageBy = p => p.authorPerson && byId.get(p.authorPerson);
const canEditPage = p => !store.online || (p.author ? p.author === store.access().uid : p.authorPerson ? p.authorPerson === myPerson() : canEditTree());

const album = createAlbum({
  toast, guard, pagesOf, person: id => byId.get(id), people: () => tree.people, kin: id => (id === tree.meId ? 'ti' : kin(id)),
  moved: id => openPerson(id),
  by: pageBy, me: () => ({ author: store.access().uid, authorPerson: myPerson() }),
  can: {
    // Stranu menja samo ko ju je dodao, a vlasnik krošnje može da je obriše. Isto važi i u bazi.
    edit: canEditPage,
    remove: p => canEditPage(p) || isOwner(),
    get link() { return isOwner(); },
  },
  saved: (p, who) => { pages = [...pages.filter(x => x.id !== p.id), p]; refresh(); openPerson(who, false); },
  removed: (p, who) => { pages = pages.filter(x => x.id !== p.id); refresh(); openPerson(who, false); },
});

function openPerson(id, move = true) {
  const p = byId.get(id); if (!p) return;
  stopPicking(); selected = id; view.select(id);
  const mine = pagesOf(id), self = id === tree.meId;
  const has = g => p.parents.some(x => byId.get(x)?.gender === g);
  const relatives = [];
  if (p.parents.length < 2) {
    if (!has('f')) relatives.push(['majku', 'parent', 'f']);
    if (!has('m')) relatives.push(['oca', 'parent', 'm']);
  }
  relatives.push(['brata', 'sibling', 'm'], ['sestru', 'sibling', 'f'], ['partnera', 'partner', ''], ['sina', 'child', 'm'], ['ćerku', 'child', 'f']);

  showPanel(
    h('header', { class: 'who' },
      p.photo ? h('button', { type: 'button', class: 'portrait', 'aria-label': `Prikaži celu sliku: ${fullName(p)}`,
        onclick: () => showPhoto(fullName(p), p.photo, p.full && (() => store.photoUrl(p.full))) }, h('img', { src: p.photo, alt: '' }))
        : h('div', { class: 'portrait' }, initials(p)),
      h('div', {}, h('h2', {}, fullName(p)), h('p', {}, [id === tree.meId ? 'to si ti' : kin(id), years(p), p.place].filter(Boolean).join(', '))),
      h('button', { type: 'button', class: 'x', 'aria-label': 'Zatvori', onclick: closePanel }, '×')),
    canEditTree() && h('div', { class: 'row' },
      h('button', { type: 'button', class: 'link', onclick: () => editPerson(id) }, 'Izmeni podatke'),
      id !== tree.meId && h('button', { type: 'button', class: 'link danger', onclick: () => removePerson(id) }, 'Ukloni')),
    h('section', {}, h('h3', {}, mine.length ? `Album (${mine.length})` : 'Album'),
      mine.length ? thumbs(mine, pageBy, p => album.open(id, p.id)) : h('p', { class: 'quiet' }, 'Album je prazan. Dodaj sliku, napiši ili snimi sećanje.'),
      h('button', { type: 'button', class: 'primary', onclick: () => album.open(id, null) }, self ? 'Dodaj sećanje o sebi' : 'Dodaj sećanje o osobi')),
    canEditTree() && h('section', {}, h('h3', {}, 'Dodaj u porodicu'),
      h('div', { class: 'chips' }, relatives.map(([label, rel, g]) =>
        h('button', { type: 'button', class: 'chip', onclick: () => addRelative(id, rel, g, label) }, `+ ${label}`)))),
    store.online && isOwner() && !self && !p.deceased && accessSection(p));
  if (move) view.focus(id);
}

/* ---------- Osobe ---------- */

function personForm(p, { extra, submit, onsave, askGender }) {
  let photo = p.photo, full = p.full ?? '', fresh = null, tool = null; // fresh: nova slika koja još nije poslata
  const field = (name, label, attrs = {}) => h('label', {}, label, h('input', { name, value: p[name], maxlength: '80', autocomplete: 'off', ...attrs }));
  const photoBox = h('div', { class: 'photo' });
  async function adjust(blob, crop) {
    try { tool = await cropper(blob, crop); } catch (e) { console.error(e); toast('Ova slika ne može da se otvori. Probaj JPG ili PNG.'); return false; }
    drawPhoto(); return true;
  }
  async function pick(e) {
    const file = e.target.files[0]; if (!file) return;
    let blob;
    try { blob = await resize(file); } catch (err) { console.error(err); return toast('Ova slika ne može da se otvori. Probaj JPG ili PNG.'); }
    if (await adjust(blob)) fresh = blob;
  }
  function drawPhoto() {
    const any = tool || photo;
    photoBox.classList.toggle('cropping', !!tool);
    const links = [
      h('label', { class: 'link file' }, any ? 'Druga slika' : 'Izaberi fotografiju', h('input', { type: 'file', accept: 'image/*', onchange: pick })),
      !tool && photo && full && h('button', { type: 'button', class: 'link', onclick: async () => {
        let blob;
        try { blob = await store.photoBlob(full); } catch (e) { console.error(e); return toast('Slika trenutno ne može da se učita. Pokušaj ponovo.'); }
        adjust(blob, p.crop);
      } }, 'Podesi isečak'),
      any && h('button', { type: 'button', class: 'link danger', onclick: () => { photo = full = ''; fresh = tool = null; drawPhoto(); } }, 'Skloni'),
    ];
    photoBox.replaceChildren(tool ? tool.el : h('div', { class: 'portrait' }, photo ? h('img', { src: photo, alt: '' }) : initials(p)),
      h('div', { class: 'photo-links' }, links));
  }
  drawPhoto();
  const death = h('div', { hidden: !p.deceased }, field('death', 'Godina smrti', { inputmode: 'numeric', maxlength: '20' }));
  const form = h('form', { onsubmit: async e => {
    e.preventDefault();
    const f = new FormData(form), v = n => (f.get(n) ?? '').toString().trim();
    const deceased = f.has('deceased'), btn = form.querySelector('.primary');
    if (askGender && !f.has('gender')) { toast('Izaberi pol, od njega zavisi naziv srodstva.'); form.elements.gender.focus(); return; }
    btn.disabled = true;
    // Cela slika se šalje prva. Ako čuvanje osobe ne uspe, sklanja se; ako uspe, sklanja se stara.
    const cut = tool ? tool.result() : { photo, crop: photo ? p.crop ?? null : null };
    let ref = full;
    if (!fresh || await guard(async () => { ref = await store.savePhoto(fresh); })) {
      const done = await onsave({ first: v('first'), last: v('last'), gender: v('gender'), birth: v('birth'), place: v('place'), deceased, death: deceased ? v('death') : '', ...cut, full: ref }, f);
      const extraRef = done ? (p.full !== ref && p.full) : (fresh && ref);
      if (extraRef) store.dropPhoto(extraRef).catch(e => console.warn(e));
    }
    btn.disabled = false;
  } },
    photoBox,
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
    const ok = await commit(t => Object.assign(t.people.find(x => x.id === id), d));
    if (ok) openPerson(id, false);
    return ok;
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
      if (!ok) return false;
      toast(`${d.first} je sada u krošnji.`);
      openPerson(id, false);
      view.fit();
      return true;
    } }));
  if (!isNarrow()) $('#panel input[name=first]').focus({ preventScroll: true });
}

const ROLES = { member: 'Gleda i dodaje u albume', editor: 'Uređuje i stablo' };
const roleSelect = (value, onchange) => h('select', { 'aria-label': 'Šta sme', onchange }, Object.entries(ROLES).map(([v, t]) => h('option', { value: v, selected: v === value }, t)));

// Poziv porodici: nalog se vezuje za ovu osobu u krošnji.
function accessSection(p) {
  const el = h('section', { class: 'access' }), name = p.first || 'ovu osobu';
  const act = async (btn, work) => { btn.disabled = true; if (await guard(work)) await draw(); btn.disabled = false; };
  async function draw() {
    const m = store.access().members.find(x => x.person_id === p.id);
    if (m) {
      return el.replaceChildren(h('h3', {}, 'Nalog'), h('p', { class: 'quiet' }, `${name} ima pristup krošnji (${m.email}).`),
        roleSelect(m.role, e => guard(() => store.setRole(m.user_id, e.target.value)).then(ok => { if (ok) toast('Pristup je promenjen.'); else draw(); })),
        h('button', { type: 'button', class: 'link danger', onclick: e => confirm(`Ukinuti pristup za: ${fullName(p)}? Ono što je ta osoba dodala ostaje u albumima.`) && act(e.target, () => store.removeMember(m.user_id)) }, 'Ukini pristup'));
    }
    const start = h('button', { type: 'button', class: 'chip', onclick: e => act(e.target, async () => { await store.refreshMembers(); invite = await store.inviteFor(p.id); shown = true; }) }, `Pozovi u krošnju`);
    if (!shown) return el.replaceChildren(h('h3', {}, 'Nalog'), h('p', { class: 'quiet' }, 'Sa svojim nalogom može da gleda krošnju i dodaje slike i sećanja u albume.'), start);
    if (invite) {
      return el.replaceChildren(h('h3', {}, 'Nalog'),
        h('p', { class: 'quiet' }, `Pozivnica važi do ${invite.until.toLocaleDateString('sr-Latn-RS')}, za jednu osobu. ${ROLES[invite.role]}. Pošalji je samo osobi kojoj je namenjena.`),
        ...shareBox({ url: invite.url, message: `Pridruži se našoj porodičnoj krošnji „${tree.name}“. Otvori link i napravi nalog: ${invite.url}`, label: 'Pozivnica', cls: 'chip', toast }),
        h('button', { type: 'button', class: 'link danger', onclick: e => act(e.target, async () => { await store.cancelInvite(p.id); invite = null; }) }, 'Poništi pozivnicu'));
    }
    const role = roleSelect('member');
    el.replaceChildren(h('h3', {}, 'Nalog'), h('label', {}, 'Šta sme', role),
      h('button', { type: 'button', class: 'primary', onclick: e => act(e.target, async () => { await store.createInvite(p.id, role.value); invite = await store.inviteFor(p.id); }) }, 'Napravi pozivnicu'));
  }
  let shown = false, invite = null;
  draw();
  return el;
}

async function removePerson(id) {
  const p = byId.get(id);
  const rest = tree.people.filter(x => x.id !== id).map(x => ({ ...x, parents: x.parents.filter(y => y !== id), partners: x.partners.filter(y => y !== id) }));
  if (pathsFrom(rest, tree.meId).size < rest.length) {
    toast('Preko ove osobe su povezani drugi članovi. Prvo ukloni njih ili samo izmeni podatke.');
    return;
  }
  if (id === store.access().ownerPerson || store.access().members.some(m => m.person_id === id)) {
    toast('Ova osoba ima nalog u krošnji, pa ne može da se ukloni.');
    return;
  }
  const kept = pages, left = pagesFor(new Set(rest.map(x => x.id))), ids = new Set(left.map(x => x.id));
  const own = pages.filter(x => !ids.has(x.id)), shared = pages.filter(x => x.personId === id && ids.has(x.id)).length;
  if (!confirm(`Ukloniti osobu ${fullName(p)}${own.length ? ` i strane iz njenog albuma (${own.length})` : ''}?${shared ? ` Strane na kojima je još neko označen (${shared}) ostaju u njihovim albumima.` : ''} Ovo ne može da se vrati.`)) return;
  pages = left;
  if (!await commit(t => { t.people = rest; })) { pages = kept; return; }
  const moved = left.filter(x => kept.some(y => y.id === x.id && (y.personId === id || y.tagged.includes(id))));
  Promise.all([store.forgetPages(own), store.movePages(moved)]).catch(e => console.warn(e));
  closePanel();
  if (p.full) store.dropPhoto(p.full).catch(e => console.warn(e));
}

/* ---------- Nova porodica ---------- */

function renameFamily() {
  $('#menu').open = false;
  if (!$('#panel').hidden) closePanel();
  const name = h('input', { name: 'family', required: true, maxlength: '60', autocomplete: 'off', value: tree.name });
  const save = h('button', { class: 'primary' }, 'Sačuvaj');
  showPanel(h('header', { class: 'phead' }, h('button', { type: 'button', class: 'link', onclick: closePanel }, '← Odustani'), h('h2', {}, 'Ime porodice')),
    h('form', { class: 'family', onsubmit: async e => {
      e.preventDefault();
      const value = name.value.trim(); if (!value) return name.focus();
      save.disabled = true;
      if (await commit(t => { t.name = value; })) { showAccess(); closePanel(); toast('Ime porodice je promenjeno.'); }
      save.disabled = false;
    } }, h('label', {}, 'Ime', name), store.online && h('p', { class: 'quiet' }, 'Novo ime vide svi članovi ove porodice.'), save));
  name.select();
}

const stopPicking = () => { if (picking) { picking = null; view.mark(null); } };

function newFamily() {
  $('#menu').open = false;
  if (!$('#panel').hidden) closePanel();
  const me = byId.has(myPerson()) ? myPerson() : tree.meId;
  picking = familyForm({
    tree, me, kin, toast, pagesFor, mark: ids => view.mark(ids),
    create: ({ name, ids, albums }) => guard(async () => {
      await store.createFamily({ name, meId: me, people: subset(tree.people, ids), pages: albums ? pagesFor(ids) : [] });
      location.reload();
      await new Promise(() => {}); // forma ostaje zaključana dok se nova porodica ne otvori
    }),
  });
  showPanel(h('header', { class: 'phead' }, h('button', { type: 'button', class: 'link', onclick: closePanel }, '← Odustani'), h('h2', {}, 'Nova porodica')), picking.el);
  picking.draw(); view.fit();
  if (!isNarrow()) picking.name.select(); // na telefonu bi tastatura prekrila izbor
}

/* ---------- Pokretanje ---------- */

async function begin() {
  document.body.classList.add('in');
  $('#welcome').hidden = true; $('#stage').inert = false;
  document.querySelectorAll('.chrome').forEach(e => { e.hidden = false; });
  refresh(); showAccess(); view.fit();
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
// Dok se bira nova porodica, pretraga samo pokaže gde je osoba.
const find = id => (picking ? view.focus(id) : openPerson(id));
$('#find').addEventListener('input', e => {
  const p = tree.people.find(x => fullName(x).toLowerCase() === e.target.value.trim().toLowerCase());
  if (p) find(p.id);
});
$('#search').addEventListener('submit', e => {
  e.preventDefault();
  const t = $('#find').value.trim().toLowerCase(); if (!t) return;
  const p = tree.people.find(x => fullName(x).toLowerCase().includes(t));
  p ? find(p.id) : toast('Nema nikoga sa tim imenom.');
});
addEventListener('keydown', e => { if (e.key === 'Escape' && !document.querySelector('dialog[open]') && !$('#panel').hidden && !e.target.matches('input,textarea,select')) closePanel(); });

view = new TreeView({ canvas: $('#sky'), layer: $('#people'), stage: $('#stage'), onSelect: id => (picking ? picking.toggle(id) : openPerson(id)) });

// Pozivnica ostaje zapamćena dok se nalog pravi, čak i ako se strana ponovo otvori.
const INVITE = 'krosnja-pozivnica';
const forgetInvite = () => localStorage.removeItem(INVITE);
function inviteToken() {
  const t = new URLSearchParams(location.hash.slice(1)).get('pozivnica');
  if (t) { localStorage.setItem(INVITE, t); history.replaceState(null, '', location.pathname); }
  return localStorage.getItem(INVITE);
}
async function join(token, invite, returning, email) {
  if (returning && !confirm(`Prijavljen je nalog ${email}. Pridružiti ga krošnji „${invite.tree}“ kao: ${invite.person}?`)) return forgetInvite();
  try { await store.acceptInvite(token); toast(`Dobro nam došli u krošnju „${invite.tree}“!`); }
  catch (e) {
    if (!['own_tree', 'invite_closed'].includes(e.message)) throw e;
    toast(e.message === 'own_tree' ? 'Ovo je tvoja krošnja. Pozivnicu pošalji osobi kojoj je namenjena.' : 'Pozivnica više ne važi. Zatraži novu.');
  }
  forgetInvite();
}
addEventListener('hashchange', () => { if (location.hash.startsWith('#pozivnica=')) location.reload(); });

function showAccess() {
  const a = store.access();
  $('#where').textContent = !store.online ? 'Krošnja se čuva samo u ovom pregledaču. Povremeno sačuvaj kopiju.'
    : a.role === 'owner' ? 'Krošnja je na tvom nalogu. Vide je samo oni koje pozoveš.' : `Ovo je zajednička krošnja. ${ROLES[a.role]}.`;
  $('#restore').hidden = a.role !== 'owner';
  const open = [h('span', { 'aria-current': 'true' }, `${tree.name}${a.trees.length > 1 ? ' (otvorena)' : ''}`),
    canEditTree() && h('button', { type: 'button', class: 'link', onclick: renameFamily }, 'Preimenuj')];
  const list = store.online ? a.trees.flatMap(t => (t.id === a.treeId ? open
    : h('button', { type: 'button', class: 'link', onclick: () => { store.pickTree(t.id); location.reload(); } }, t.name))) : open;
  $('#trees').hidden = false;
  $('#trees').replaceChildren(...[h('strong', {}, 'Porodice'), ...list,
    store.online && h('button', { type: 'button', class: 'chip', onclick: newFamily }, '+ Kreiraj novu porodicu')].filter(Boolean));
}

async function boot() {
  $('#failed').hidden = true;
  if (store.online) {
    const token = inviteToken(), invite = token && await store.readInvite(token);
    if (token && invite?.state !== 'open') {
      forgetInvite();
      toast(invite?.state === 'used' ? 'Pozivnica je već iskorišćena. Ako je tvoja, samo se prijavi.' : 'Pozivnica više ne važi. Zatraži novu.');
    }
    const open = invite?.state === 'open' && invite;
    const { email, returning } = await signIn(toast, open);
    if (open) await join(token, open, returning, email);
    $('#account').hidden = false; $('#email').textContent = email;
  }
  tree = await store.loadTree();
  [pages] = await Promise.all([store.loadPages(), store.loadLinks()]);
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
  const used = await store.loadLinks(), key = `krosnja-seen-${store.access().treeId}`, seen = Number(localStorage.getItem(key) ?? localStorage.getItem('krosnja-seen')) || 0;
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
// Strane koje su drugi članovi dodali od poslednje posete.
async function checkVoices() {
  const a = store.access(), key = `krosnja-glasovi-${a.treeId}`;
  if (!localStorage.getItem(key)) localStorage.setItem(key, Date.now());
  if (!document.querySelector('dialog[open]')) { pages = await store.loadPages(); refresh(); }
  const seen = Number(localStorage.getItem(key));
  const fresh = pages.filter(p => p.author && p.author !== a.uid && p.created > seen && byId.has(p.personId)).sort((x, y) => y.created - x.created);
  if (!fresh.length || !$('#news').hidden) return;
  const v = fresh[0], by = byId.get(v.authorPerson), done = () => { localStorage.setItem(key, v.created); $('#news').hidden = true; };
  $('#news span').textContent = fresh.length === 1 ? `Novo u albumu: ${fullName(byId.get(v.personId))}${by ? `. Od: ${fullName(by)}` : ''}` : `Porodica je dodala nove strane u albume (${fresh.length})`;
  $('#news').hidden = false;
  $('#news-open').onclick = () => { done(); openPerson(v.personId); album.open(v.personId, v.id); };
  $('#news-close').onclick = done;
}
const news = () => store.online && tree && checkNews().then(checkVoices).catch(e => console.warn(e));
document.addEventListener('visibilitychange', () => { if (!document.hidden) news(); });
// Uputstvo se otvara u prozoru, sa bilo kog mesta. Ctrl ili srednji klik i dalje otvaraju posebnu stranu.
const guide = $('#guide');
document.addEventListener('click', e => {
  if (!e.target.closest?.('a[href="uputstvo.html"]') || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  $('#menu').open = false;
  const page = h('iframe', { src: 'uputstvo.html', title: 'Kako funkcioniše?' });
  // Escape pritisnut unutar uputstva ne stiže do prozora.
  page.onload = () => page.contentWindow.addEventListener('keydown', k => { if (k.key === 'Escape') guide.close(); });
  guide.append(page);
  guide.showModal();
});
guide.addEventListener('close', () => guide.querySelector('iframe')?.remove());
guide.addEventListener('click', e => { if (e.target === guide || e.target.closest('.x')) guide.close(); });
$('#retry').onclick = run;
$('#signout').onclick = () => guard(signOut);
$('#move button').onclick = async e => {
  e.target.disabled = true; e.target.textContent = 'Prebacujem…';
  if (await guard(store.moveLocalToAccount)) location.reload();
  e.target.disabled = false; e.target.textContent = 'Prebaci na moj nalog';
};
run();
