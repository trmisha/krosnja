// Album osobe. Jedna strana: slika, propratni tekst i sećanje (audio ili video zapis).
import * as store from './store.js';
import { h, fullName, initials, shareBox } from './ui.js';
import { resize } from './photo.js';
import { memoryField } from './recorder.js';
import { dateField, dateText } from './dates.js';
import { tagField } from './tags.js';
import { ABOUT_PERSON, ABOUT_PHOTO, FOR_LIVING, FOR_GONE } from './questions.js';

const has = (p, kind) => !!(p[kind] || p[`${kind}Path`]);

const ICON = {
  audio: '<svg viewBox="0 0 24 24"><path d="M12 15a4 4 0 0 0 4-4V6a4 4 0 0 0-8 0v5a4 4 0 0 0 4 4zm7-4a7 7 0 0 1-6 6.9V21h-2v-3.1A7 7 0 0 1 5 11h2a5 5 0 0 0 10 0z"/></svg>',
  video: '<svg viewBox="0 0 24 24"><path d="M3 6h12a1 1 0 0 1 1 1v3l5-3v10l-5-3v3a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z"/></svg>',
};

// Puni sliku ili snimak kad stigne adresa. Lokalne adrese se oslobađaju čim više ne trebaju.
function fill(el, page, kind, urls) {
  store.urlOf(page, kind).then(u => {
    if (u.startsWith('blob:')) { if (urls) urls.push(u); else el.addEventListener('load', () => URL.revokeObjectURL(u), { once: true }); }
    el.src = u;
  }).catch(e => {
    console.error(e);
    el.replaceWith(h('p', { class: 'quiet' }, kind === 'photo' ? 'Slika trenutno ne može da se učita.' : 'Snimak trenutno ne može da se učita.'));
  });
  return el;
}

// `by(p)` vraća osobu koja je dodala stranu, ako se zna.
export const thumbs = (pages, by, open) => h('div', { class: 'thumbs' }, pages.map((p, i) => {
  const mark = has(p, 'memory') && h('i', { title: p.memoryType === 'video' ? 'Video sećanje' : 'Audio sećanje' });
  if (mark) mark.innerHTML = ICON[p.memoryType] ?? ICON.audio;
  const a = by(p), sign = signature(p, a);
  return h('button', { type: 'button', class: 'thumb', 'aria-label': [`Strana ${i + 1}: ${p.question || p.text || 'slika'}`, p.date && dateText(p.date), sign].filter(Boolean).join('. '), onclick: () => open(p) },
    h('span', { class: 'pic' }, has(p, 'photo') ? fill(h('img', { alt: '' }), p, 'photo') : h('span', {}, p.question || p.text || 'Sećanje'), mark, p.date && h('time', {}, `${p.date.slice(0, 4)}.`)),
    sign && h('span', { class: 'sign' }, face(a), h('span', {}, a ? a.first || fullName(a) : 'Član porodice')));
}));

const face = a => h('span', { class: 'portrait' }, a?.photo ? h('img', { src: a.photo, alt: '' }) : a ? initials(a) : '?');
// Strane iz vremena pre potpisivanja mogu da budu bez potpisa.
const signature = (p, a) => (a ? `${{ m: 'Dodao', f: 'Dodala' }[a.gender] ?? 'Dodao/la'} ${fullName(a)}` : p.author || p.authorPerson ? 'Dodao član porodice' : '');

export function createAlbum({ toast, guard, pagesOf, person, people, kin, by, me, can, saved, removed, moved }) {
  const box = document.querySelector('#album');
  let who, at = 0, urls = [], stop = null, dirty = false, busy = false;

  function show(...kids) {
    stop?.(); stop = null;
    box.replaceChildren(...kids);
    urls.forEach(URL.revokeObjectURL); urls = [];
    dirty = false;
    if (!box.open) box.showModal();
    // Fokus ostaje u albumu, da strelice i čitač ekrana rade i posle listanja.
    const leaf = box.querySelector('.leaf'); leaf.tabIndex = -1; leaf.focus({ preventScroll: true });
  }
  const mayLeave = () => !busy && (!dirty || confirm('Izmene na ovoj strani nisu sačuvane. Odbaciti ih?'));
  const close = () => { if (mayLeave()) box.close(); };
  box.addEventListener('cancel', e => { e.preventDefault(); close(); });
  box.addEventListener('close', () => { stop?.(); stop = null; dirty = false; box.replaceChildren(); urls.forEach(URL.revokeObjectURL); urls = []; });
  box.addEventListener('keydown', e => {
    if (e.target.matches('input,textarea,audio,video') || box.querySelector('.edit')) return;
    if (e.key === 'ArrowLeft') turn(-1);
    if (e.key === 'ArrowRight') turn(1);
  });
  addEventListener('beforeunload', e => { if (dirty || busy) e.preventDefault(); });

  const turn = d => { const n = pagesOf(who).length, to = at + d; if (to >= 0 && to < n) { at = to; read(); } };
  const x = () => h('button', { type: 'button', class: 'x', 'aria-label': 'Zatvori album', onclick: close }, '×');

  function open(personId, pageId) {
    who = personId;
    const list = pagesOf(who);
    if (pageId == null) return edit(null);
    at = Math.max(0, list.findIndex(p => p.id === pageId));
    read();
  }

  // Ista strana u albumu druge osobe.
  const visit = (id, p) => { moved(id); open(id, p.id); };
  const chip = (id, p) => { const a = person(id); return h('button', { type: 'button', class: 'who-chip', 'aria-label': `Otvori album: ${fullName(a)}`, onclick: () => visit(id, p) }, face(a), fullName(a)); };
  function links(p) {
    const tagged = p.tagged.filter(person), away = p.personId !== who;
    return (away || tagged.length > 0) && h('div', { class: 'tagged' },
      away && h('div', {}, h('span', {}, 'Iz albuma'), chip(p.personId, p)),
      tagged.length > 0 && h('div', {}, h('span', {}, 'Označeni'), tagged.map(id => (id === who ? h('span', { class: 'who-chip' }, face(person(id)), fullName(person(id))) : chip(id, p)))));
  }

  /* Listanje */
  function read() {
    const list = pagesOf(who);
    if (!list.length) return box.close();
    at = Math.min(at, list.length - 1);
    const p = list[at], mine = [], sign = signature(p, by(p));
    const media = has(p, 'memory') && fill(h(p.memoryType === 'video' ? 'video' : 'audio', { controls: true, preload: 'metadata', playsinline: '' }), p, 'memory', mine);
    const photo = has(p, 'photo') && h('div', { class: 'photo-frame' }, fill(h('img', { alt: p.question || 'Slika iz albuma' }), p, 'photo', mine));
    show(
      h('header', { class: 'ahead' }, h('h2', {}, `Album: ${fullName(person(who))}`),
        can.edit(p) && h('button', { type: 'button', class: 'link', onclick: () => edit(p) }, 'Izmeni'),
        can.remove(p) && h('button', { type: 'button', class: 'link danger', onclick: () => remove(p) }, 'Obriši'), x()),
      h('article', { class: `leaf${photo ? '' : ' nophoto'}` }, photo,
        h('div', { class: 'words' }, sign && h('p', { class: 'by' }, face(by(p)), sign), p.question && h('h3', {}, p.question), p.date && h('p', { class: 'date' }, dateText(p.date)), p.text && h('p', {}, p.text), links(p),
          (media || can.edit(p) || can.link) && h('section', { class: 'memory' }, h('h4', {}, 'Sećanje'), media || [
            h('p', { class: 'quiet' }, 'Ova strana još nema snimljeno sećanje.'),
            can.edit(p) && h('div', { class: 'tools' }, h('button', { type: 'button', class: 'ghost', onclick: () => edit(p) }, 'Snimi ili dodaj ovde')),
            store.online && can.link && ask(p)]))),
      h('footer', { class: 'afoot' },
        h('button', { type: 'button', class: 'ghost', disabled: at === 0, 'aria-label': 'Prethodna strana', onclick: () => turn(-1) }, '←'),
        h('span', {}, `${at + 1} / ${list.length}`),
        h('button', { type: 'button', class: 'ghost', disabled: at === list.length - 1, 'aria-label': 'Sledeća strana', onclick: () => turn(1) }, '→'),
        h('button', { type: 'button', class: 'ghost', onclick: () => edit(null) }, 'Nova strana')));
    urls = mine;
  }

  // Molba za sećanje: link koji osoba otvara bez naloga.
  function ask(p) {
    const el = h('div', { class: 'ask' });
    const act = async (btn, work) => { btn.disabled = true; if (await guard(work)) draw(); btn.disabled = false; };
    const draw = () => {
      const l = store.linkOf(p);
      if (!l) {
        return el.replaceChildren(h('p', { class: 'quiet' }, 'Ili pošalji link: osoba ga otvori na svom telefonu, bez naloga, i ispriča priču.'),
          h('button', { type: 'button', class: 'primary', onclick: e => act(e.target, () => store.createLink(p)) }, 'Napravi link za sećanje'));
      }
      const message = `Ispričaj mi priču o ${has(p, 'photo') ? 'ovoj slici' : 'ovom događaju'}. Otvori link i pritisni dugme za snimanje: ${l.url}`;
      el.replaceChildren(
        h('p', { class: 'quiet' }, `Čeka se sećanje. Link važi do ${l.until.toLocaleDateString('sr-Latn-RS')} i može da se iskoristi jednom. Ko ga ima, vidi ovu stranu.`),
        ...shareBox({ url: l.url, message, label: 'Link za sećanje', cls: 'ghost', toast }),
        h('button', { type: 'button', class: 'link danger', onclick: e => act(e.target, () => store.cancelLink(p)) }, 'Poništi link'));
    };
    draw();
    return el;
  }

  async function remove(p) {
    const all = [p.personId, ...p.tagged].filter(person);
    if (busy || !confirm(`Obrisati ovu stranu, zajedno sa slikom i sećanjem? ${all.length > 1 ? `Nestaće iz svih albuma u kojima je: ${all.map(id => fullName(person(id))).join(', ')}. ` : ''}Ovo ne može da se vrati.`)) return;
    busy = true;
    const done = await guard(() => store.deletePage(p));
    busy = false;
    if (done) { removed(p, who); read(); }
  }

  /* Uređivanje */
  function edit(prev) {
    const p = prev ? { ...prev } : { id: crypto.randomUUID(), personId: who, tagged: [], date: '', ...me(), question: '', text: '', created: Date.now(), photo: null, memory: null, memoryType: null };
    const mine = [], url = b => { const u = URL.createObjectURL(b); mine.push(u); return u; };
    const touch = () => { dirty = true; };
    let stopField;

    const title = h('input', { value: p.question, maxlength: '200', autocomplete: 'off', placeholder: 'npr. Leto na Tari, 1984.', oninput: touch });
    const text = h('textarea', { rows: '4', placeholder: 'Ko je na slici, gde i kada je nastala, ili tvoje sećanje…', oninput: touch }, p.text);
    let idea = -1;
    const suggest = () => {
      const pool = [...(has(p, 'photo') ? ABOUT_PHOTO : []), ...(person(who).deceased ? FOR_GONE : []), ...(me().authorPerson === who ? [] : ABOUT_PERSON), ...(person(who).deceased ? [] : FOR_LIVING)];
      idea = (idea + 1) % pool.length; title.value = pool[idea]; touch();
    };
    const save = h('button', { type: 'button', class: 'primary', onclick: submit }, 'Sačuvaj stranu');

    const photoBox = h('div');
    async function pickPhoto(file) {
      if (!file) return;
      try { p.photo = await resize(file); } catch (e) { console.error(e); toast('Ova slika ne može da se otvori. Probaj JPG ili PNG.'); return; }
      p.photoPath = null; touch(); drawPhoto();
    }
    const photoInput = () => h('input', { type: 'file', accept: 'image/*', onchange: e => pickPhoto(e.target.files[0]) });
    function drawPhoto() {
      if (has(p, 'photo')) {
        const img = h('img', { alt: '' });
        if (p.photo) img.src = url(p.photo); else fill(img, p, 'photo', mine);
        photoBox.replaceChildren(h('div', { class: 'photo-frame' }, img), h('div', { class: 'under' },
          h('label', { class: 'link file' }, 'Zameni sliku', photoInput()),
          h('button', { type: 'button', class: 'link danger', onclick: () => { p.photo = p.photoPath = null; touch(); drawPhoto(); } }, 'Skloni sliku')));
      } else {
        const drop = h('label', { class: 'drop',
          ondragover: e => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
          ondrop: e => { e.preventDefault(); drop.classList.remove('over'); pickPhoto(e.dataTransfer.files[0]); } },
        'Dodaj sliku', h('small', {}, 'Nije obavezna. Možeš i samo da napišeš ili snimiš sećanje.'), photoInput());
        photoBox.replaceChildren(drop);
      }
    }

    const field = memoryField({
      toast, hint: 'Ispričaj priču o ovoj slici, događaju ili osobi. Video može da traje do 5 minuta.',
      current: { blob: p.memory, type: p.memoryType, load: has(p, 'memory') && (el => fill(el, p, 'memory', mine)) },
      onchange: (blob, type) => { p.memory = blob; p.memoryPath = null; p.memoryType = type; touch(); },
      onrecording: on => { save.disabled = on; if (on) dirty = true; },
    });
    stopField = field.stop;

    const when = dateField(p.date, touch);
    const tags = tagField({ tagged: p.tagged.filter(person), people: people().filter(x => x.id !== p.personId), person, kin, face, onchange: ids => { p.tagged = ids; touch(); } });

    async function submit() {
      p.question = title.value.trim(); p.text = text.value.trim();
      if (!has(p, 'photo') && !has(p, 'memory') && !p.text) return toast('Dodaj sliku, tekst ili sećanje pre čuvanja.');
      const date = when.read();
      if (date === null) { when.focus(); return toast('Proveri godinu. Upiši sve četiri cifre, na primer 1984. Datum ne može da bude u budućnosti.'); }
      p.date = date;
      busy = save.disabled = true; save.textContent = 'Čuvam…';
      let result;
      const done = await guard(async () => { result = await store.savePage(p, prev); });
      busy = save.disabled = false; save.textContent = 'Sačuvaj stranu';
      if (!done) return;
      dirty = false; saved(result, who);
      // Ako je oznaka osobe čiji je album otvoren sklonjena, strana više nije ovde.
      at = Math.max(0, pagesOf(who).findIndex(q => q.id === result.id));
      read(); toast('Strana je u albumu.');
    }

    drawPhoto();
    show(
      h('header', { class: 'ahead' }, h('h2', {}, `${prev ? 'Izmena strane' : 'Nova strana'}: ${fullName(person(p.personId))}`), x()),
      h('div', { class: 'leaf edit' }, photoBox, h('div', { class: 'words' },
        h('div', {}, h('label', {}, 'Naslov ili pitanje', title), h('button', { type: 'button', class: 'link', onclick: suggest }, 'Predloži pitanje')), when.el,
        h('label', {}, 'Tekst', text), tags, field.el)),
      h('footer', { class: 'afoot' }, save,
        h('button', { type: 'button', class: 'ghost', onclick: () => { if (mayLeave()) { dirty = false; pagesOf(who).length ? read() : box.close(); } } }, 'Odustani')));
    urls = mine; stop = stopField;
  }

  return { open, reload: () => { if (box.open && !box.querySelector('.edit') && !busy) read(); } };
}
