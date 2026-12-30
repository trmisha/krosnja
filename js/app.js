import * as store from './store.js';
import { signIn, signOut } from './auth.js';
import { index, childrenOf, siblingsOf, pathsFrom, kinship, sideOf, SIDE } from './kin.js';
import { TreeView } from './view.js';
import { h, fullName, years, initials } from './ui.js';
import { FOR_LIVING, FOR_GONE } from './questions.js';

const $ = s => document.querySelector(s);
const uid = () => crypto.randomUUID();
let tree, stories = [], view, selected = null, paths, byId, stopRecording = null;
let audioUrls = [];

const blank = o => ({ id: uid(), first: '', last: '', gender: '', birth: '', death: '', deceased: false, place: '', photo: '', parents: [], partners: [], ...o });
const kin = id => kinship(paths.get(id), byId);

function toast(text) {
  const t = $('#toast'); t.textContent = text; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 3800);
}

async function guard(work) {
  try { await work(); return true; } catch (e) {
    console.error(e);
    toast(store.online ? 'Čuvanje nije uspelo. Proveri internet vezu, pa pokušaj ponovo.'
      : 'Čuvanje nije uspelo. Proveri da li na uređaju ima slobodnog prostora, pa pokušaj ponovo.');
    return false;
  }
}

function refresh() {
  byId = index(tree.people); paths = pathsFrom(tree.people, tree.meId);
  view.setData(tree, { kin, side: id => sideOf(paths.get(id), byId), storyCount: id => stories.filter(s => s.personId === id).length });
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
    if (await guard(async () => { [tree, stories] = await Promise.all([store.loadTree(), store.loadStories()]); })) {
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
  stopRecording?.();
  const p = $('#panel');
  p.replaceChildren(...content.flat().filter(Boolean));
  // Snimci iz prethodnog prikaza se oslobađaju, a oni koji su sada u panelu ostaju.
  const live = new Set([...p.querySelectorAll('audio')].map(a => a.src));
  audioUrls = audioUrls.filter(u => live.has(u) || URL.revokeObjectURL(u));
  p.hidden = false; p.scrollTop = 0;
  document.body.classList.add('has-panel');
  view.setInsets(isNarrow() ? { bottom: p.offsetHeight } : { right: p.offsetWidth + 16 });
  view.draw();
}

function closePanel() {
  stopRecording?.();
  $('#panel').hidden = true; document.body.classList.remove('has-panel');
  const id = selected; selected = null; view.select(null); view.setInsets({}); view.draw();
  view.els.get(id)?.focus({ preventScroll: true });
}

const back = (title, id) => h('header', { class: 'phead' },
  h('button', { type: 'button', class: 'link', onclick: () => openPerson(id, false) }, '← Nazad'), h('h2', {}, title));

function openPerson(id, move = true) {
  const p = byId.get(id); if (!p) return;
  selected = id; view.select(id);
  const mine = stories.filter(s => s.personId === id).sort((a, b) => b.created - a.created);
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
    h('section', {}, h('h3', {}, 'Dodaj u porodicu'),
      h('div', { class: 'chips' }, relatives.map(([label, rel, g]) =>
        h('button', { type: 'button', class: 'chip', onclick: () => addRelative(id, rel, g, label) }, `+ ${label}`)))),
    h('section', {}, h('h3', {}, 'Uspomene'),
      h('button', { type: 'button', class: 'primary', onclick: () => newStory(id) }, 'Zabeleži uspomenu'),
      mine.length ? mine.map(storyCard)
        : h('p', { class: 'quiet' }, 'Još nema uspomena. Izaberi pitanje, pa odgovor snimi glasom ili napiši.')));
  if (move) view.focus(id);
}

function storyCard(s) {
  let audio = null;
  if (s.audio || s.audioPath) {
    audio = h('audio', { controls: true, preload: 'metadata' });
    store.audioUrl(s).then(u => { if (u.startsWith('blob:')) audioUrls.push(u); audio.src = u; })
      .catch(e => { console.error(e); audio.replaceWith(h('p', { class: 'quiet' }, 'Snimak trenutno ne može da se učita.')); });
  }
  return h('article', { class: 'story' }, h('h4', {}, s.question), audio, s.text && h('p', {}, s.text),
    h('footer', {}, h('time', {}, new Date(s.created).toLocaleDateString('sr-Latn-RS')),
      h('button', { type: 'button', class: 'link danger', onclick: async () => {
        if (!confirm('Obrisati ovu uspomenu? Ovo ne može da se vrati.')) return;
        if (!await guard(() => store.deleteStory(s))) return;
        stories = stories.filter(x => x.id !== s.id); refresh(); openPerson(s.personId, false);
      } }, 'Obriši')));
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
  const own = stories.filter(s => s.personId === id);
  if (!confirm(`Ukloniti osobu ${fullName(p)}${own.length ? ` i njene uspomene (${own.length})` : ''}? Ovo ne može da se vrati.`)) return;
  if (!await guard(async () => { for (const s of own) await store.deleteStory(s); })) return;
  stories = stories.filter(s => s.personId !== id);
  if (await commit(t => { t.people = rest; })) closePanel();
}

/* ---------- Uspomene ---------- */

function newStory(id) {
  const p = byId.get(id), qs = p.deceased ? FOR_GONE : FOR_LIVING;
  let i = Math.floor(Math.random() * qs.length), blob = null, rec = null, timer;
  const q = h('textarea', { name: 'q', rows: '3', class: 'question', 'aria-label': 'Pitanje', required: true }, qs[i]);
  const text = h('textarea', { rows: '6', placeholder: 'Napiši odgovor, ili ga samo snimi.' });
  const out = h('div', { class: 'take' });
  const btn = h('button', { type: 'button', class: 'record', onclick: () => (rec ? stopRecording() : start()) }, 'Snimi glas');
  const save = h('button', { class: 'primary' }, 'Sačuvaj uspomenu');

  async function start() {
    if (!navigator.mediaDevices || !window.MediaRecorder) return toast('Ovaj pregledač ne podržava snimanje. Odgovor možeš da napišeš.');
    btn.disabled = true;
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { toast('Mikrofon nije dostupan. Dozvoli pristup u podešavanjima pregledača.'); return; }
    finally { btn.disabled = false; }
    if (!btn.isConnected) { stream.getTracks().forEach(t => t.stop()); return; }
    const parts = [], t0 = Date.now();
    // MP4 se pušta svuda, i na iPhone-u. Gde ga nema, koristi se ono što pregledač nudi.
    const mp4 = 'audio/mp4;codecs=mp4a.40.2';
    rec = new MediaRecorder(stream, MediaRecorder.isTypeSupported(mp4) ? { mimeType: mp4 } : {});
    rec.ondataavailable = e => e.data.size && parts.push(e.data);
    rec.onstop = () => {
      clearInterval(timer); stream.getTracks().forEach(t => t.stop());
      blob = new Blob(parts, { type: rec.mimeType }); rec = null; stopRecording = null;
      btn.textContent = 'Snimi ponovo'; btn.classList.remove('live'); save.disabled = false;
      if (!btn.isConnected) return;
      const u = URL.createObjectURL(blob); audioUrls.push(u);
      out.replaceChildren(h('audio', { controls: true, src: u }));
    };
    stopRecording = () => rec?.state === 'recording' && rec.stop();
    rec.start(); save.disabled = true; btn.classList.add('live');
    const show = () => { const s = Math.floor((Date.now() - t0) / 1000); btn.textContent = `Zaustavi ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    show(); timer = setInterval(show, 500);
  }

  showPanel(back('Nova uspomena', id), h('form', { onsubmit: async e => {
    e.preventDefault();
    if (!blob && !text.value.trim()) return toast('Snimi ili napiši odgovor pre čuvanja.');
    let s = { id: uid(), personId: id, question: q.value.trim(), text: text.value.trim(), audio: blob, created: Date.now() };
    save.disabled = true;
    if (!await guard(async () => { s = await store.saveStory(s); })) { save.disabled = false; return; }
    stories.push(s); refresh(); openPerson(id, false); toast('Uspomena je sačuvana.');
  } }, q,
    h('button', { type: 'button', class: 'link', onclick: () => { i = (i + 1) % qs.length; q.value = qs[i]; } }, 'Drugo pitanje'),
    btn, out, h('label', {}, 'Odgovor', text), save));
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
  if (!file || (tree && !confirm('Uvoz zamenjuje celu trenutnu krošnju i sve uspomene. Nastaviti?'))) return;
  toast('Učitavam kopiju…');
  try { await store.importAll(file); location.reload(); }
  catch (err) { console.error(err); toast(err instanceof SyntaxError || ['format', 'audio'].includes(err.message)
    ? 'Ovaj fajl nije ispravna kopija krošnje. Ništa nije promenjeno.' : 'Uvoz nije uspeo i ništa nije promenjeno. Pokušaj ponovo.'); }
}
document.querySelectorAll('.import').forEach(i => i.addEventListener('change', importFile));

$('#export').addEventListener('click', () => guard(async () => {
  const u = URL.createObjectURL(await store.exportAll());
  h('a', { href: u, download: `krosnja-${new Date().toISOString().slice(0, 10)}.json` }).click();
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
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#panel').hidden && !e.target.matches('input,textarea,select')) closePanel(); });

view = new TreeView({ canvas: $('#sky'), layer: $('#people'), stage: $('#stage'), onSelect: openPerson });

async function boot() {
  $('#failed').hidden = true;
  if (store.online) {
    const email = await signIn(toast);
    $('#account').hidden = false; $('#email').textContent = email;
    $('#where').textContent = 'Krošnja se čuva na tvom nalogu i vidiš je samo ti.';
  }
  [tree, stories] = await Promise.all([store.loadTree(), store.loadStories()]);
  if (tree) return begin();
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
$('#retry').onclick = run;
$('#signout').onclick = () => guard(signOut);
$('#move button').onclick = async e => {
  e.target.disabled = true; e.target.textContent = 'Prebacujem…';
  if (await guard(store.moveLocalToAccount)) location.reload();
  e.target.disabled = false; e.target.textContent = 'Prebaci na moj nalog';
};
run();
