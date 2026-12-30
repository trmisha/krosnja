// Album osobe. Jedna strana: slika, propratni tekst i sećanje (audio ili video zapis).
import * as store from './store.js';
import { h, fullName } from './ui.js';
import { ABOUT_PHOTO, FOR_LIVING, FOR_GONE } from './questions.js';

const MAX = 50 * 1024 * 1024; // najveći fajl na besplatnom Supabase planu
const LIMIT = { audio: 45 * 60, video: 5 * 60 }; // sekunde, da snimak sigurno stane u MAX
const TYPES = {
  audio: ['audio/mp4;codecs=mp4a.40.2'],
  video: ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp8,opus'],
};
const has = (p, kind) => !!(p[kind] || p[`${kind}Path`]);
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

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

export const thumbs = (pages, open) => h('div', { class: 'thumbs' }, pages.map((p, i) => {
  const mark = has(p, 'memory') && h('i', { title: p.memoryType === 'video' ? 'Video sećanje' : 'Audio sećanje' });
  if (mark) mark.innerHTML = ICON[p.memoryType] ?? ICON.audio;
  return h('button', { type: 'button', class: 'thumb', 'aria-label': `Strana ${i + 1}: ${p.question || p.text || 'slika'}`, onclick: () => open(p) },
    has(p, 'photo') ? fill(h('img', { alt: '' }), p, 'photo') : h('span', {}, p.question || p.text || 'Sećanje'), mark);
}));

async function resize(file, max = 1800) {
  const img = await createImageBitmap(file), k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('image'))), 'image/jpeg', .85));
}

export function createAlbum({ toast, guard, pagesOf, person, saved, removed }) {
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

  /* Listanje */
  function read() {
    const list = pagesOf(who);
    if (!list.length) return box.close();
    at = Math.min(at, list.length - 1);
    const p = list[at], mine = [];
    const media = has(p, 'memory') && fill(h(p.memoryType === 'video' ? 'video' : 'audio', { controls: true, preload: 'metadata', playsinline: '' }), p, 'memory', mine);
    const photo = has(p, 'photo') && h('div', { class: 'photo-frame' }, fill(h('img', { alt: p.question || 'Slika iz albuma' }), p, 'photo', mine));
    show(
      h('header', { class: 'ahead' }, h('h2', {}, `Album: ${fullName(person(who))}`),
        h('button', { type: 'button', class: 'link', onclick: () => edit(p) }, 'Izmeni'),
        h('button', { type: 'button', class: 'link danger', onclick: () => remove(p) }, 'Obriši'), x()),
      h('article', { class: `leaf${photo ? '' : ' nophoto'}` }, photo,
        h('div', { class: 'words' }, p.question && h('h3', {}, p.question), p.text && h('p', {}, p.text),
          h('section', { class: 'memory' }, h('h4', {}, 'Sećanje'), media || [
            h('p', { class: 'quiet' }, 'Ova strana još nema snimljeno sećanje.'),
            h('button', { type: 'button', class: 'ghost', onclick: () => edit(p) }, 'Dodaj sećanje')]))),
      h('footer', { class: 'afoot' },
        h('button', { type: 'button', class: 'ghost', disabled: at === 0, 'aria-label': 'Prethodna strana', onclick: () => turn(-1) }, '←'),
        h('span', {}, `${at + 1} / ${list.length}`),
        h('button', { type: 'button', class: 'ghost', disabled: at === list.length - 1, 'aria-label': 'Sledeća strana', onclick: () => turn(1) }, '→'),
        h('button', { type: 'button', class: 'ghost', onclick: () => edit(null) }, 'Nova strana')));
    urls = mine;
  }

  async function remove(p) {
    if (busy || !confirm('Obrisati ovu stranu, zajedno sa slikom i sećanjem? Ovo ne može da se vrati.')) return;
    busy = true;
    const done = await guard(() => store.deletePage(p));
    busy = false;
    if (done) { removed(p); read(); }
  }

  /* Uređivanje */
  function edit(prev) {
    const p = prev ? { ...prev } : { id: crypto.randomUUID(), personId: who, question: '', text: '', created: Date.now(), photo: null, memory: null, memoryType: null };
    const mine = [], url = b => { const u = URL.createObjectURL(b); mine.push(u); return u; };
    const touch = () => { dirty = true; };

    const title = h('input', { value: p.question, maxlength: '200', autocomplete: 'off', placeholder: 'npr. Leto na Tari, 1984.', oninput: touch });
    const text = h('textarea', { rows: '4', placeholder: 'Ko je na slici, gde i kada je nastala…', oninput: touch }, p.text);
    let idea = -1;
    const suggest = () => {
      const pool = [...(has(p, 'photo') ? ABOUT_PHOTO : []), ...(person(who).deceased ? FOR_GONE : FOR_LIVING)];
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
        'Dodaj sliku', h('small', {}, 'Izaberi je sa uređaja ili uslikaj staru fotografiju telefonom.'), photoInput());
        photoBox.replaceChildren(drop);
      }
    }

    const memoryBox = h('section', { class: 'memory' });
    function setMemory(blob, type) {
      if (blob.size > MAX) { toast('Snimak je veći od 50 MB. Skrati ga ili ga snimi ovde.'); return drawMemory(); }
      p.memory = blob; p.memoryPath = null; p.memoryType = type; touch(); drawMemory();
    }
    function drawMemory() {
      const kids = [h('h4', {}, 'Sećanje')];
      if (has(p, 'memory')) {
        const m = h(p.memoryType === 'video' ? 'video' : 'audio', { controls: true, preload: 'metadata', playsinline: '' });
        if (p.memory) m.src = url(p.memory); else fill(m, p, 'memory', mine);
        kids.push(m, h('button', { type: 'button', class: 'link danger', onclick: () => {
          if (!confirm('Skloniti ovo sećanje sa strane?')) return;
          p.memory = p.memoryPath = p.memoryType = null; touch(); drawMemory();
        } }, 'Skloni i snimi ponovo'));
      } else {
        kids.push(h('p', { class: 'quiet' }, 'Neka ispriča priču o ovoj slici ili događaju. Video može da traje do 5 minuta.'),
          h('div', { class: 'tools' },
            h('button', { type: 'button', class: 'ghost', onclick: () => record('audio') }, 'Snimi glas'),
            h('button', { type: 'button', class: 'ghost', onclick: () => record('video') }, 'Snimi video'),
            h('label', { class: 'ghost file' }, 'Dodaj fajl', h('input', { type: 'file', accept: 'audio/*,video/*', onchange: e => {
              const f = e.target.files[0]; if (!f) return;
              if (!/^(audio|video)\//.test(f.type)) return toast('Ovaj fajl nije zvučni ni video zapis.');
              setMemory(f, f.type.startsWith('video') ? 'video' : 'audio');
            } }))));
      }
      memoryBox.replaceChildren(...kids);
    }

    let asking = false;
    async function record(type) {
      if (!navigator.mediaDevices || !window.MediaRecorder) return toast('Ovaj pregledač ne podržava snimanje. Snimi kamerom telefona, pa izaberi „Dodaj fajl“.');
      if (asking) return;
      asking = true;
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: type === 'video' && { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } });
      } catch (e) {
        console.error(e);
        return toast(type === 'video' ? 'Kamera ili mikrofon nisu dostupni. Dozvoli pristup u podešavanjima pregledača.' : 'Mikrofon nije dostupan. Dozvoli pristup u podešavanjima pregledača.');
      } finally { asking = false; }
      const off = () => stream.getTracks().forEach(t => t.stop());
      if (!memoryBox.isConnected) return off();
      const parts = [], t0 = Date.now(), mimeType = TYPES[type].find(t => MediaRecorder.isTypeSupported(t));
      let timer, keep = true;
      const rec = new MediaRecorder(stream, { ...(mimeType && { mimeType }), audioBitsPerSecond: 96000, ...(type === 'video' && { videoBitsPerSecond: 1000000 }) });
      rec.ondataavailable = e => e.data.size && parts.push(e.data);
      rec.onstop = () => {
        clearInterval(timer); off(); save.disabled = false; stop = null;
        if (keep && memoryBox.isConnected) setMemory(new Blob(parts, { type: rec.mimeType || `${type}/mp4` }), type);
      };
      const end = () => { if (rec.state !== 'inactive') rec.stop(); };
      const btn = h('button', { type: 'button', class: 'ghost live', onclick: end });
      const tick = () => {
        const s = (Date.now() - t0) / 1000;
        btn.textContent = `Zaustavi ${clock(s)}`;
        if (s >= LIMIT[type]) { toast('Dostignuto je najduže trajanje. Snimak je zadržan.'); end(); }
      };
      const live = type === 'video' && h('video', { muted: true, autoplay: true, playsinline: '' });
      if (live) live.srcObject = stream;
      memoryBox.replaceChildren(...[h('h4', {}, type === 'video' ? 'Snimam video' : 'Snimam glas'), live, h('div', { class: 'tools' }, btn)].filter(Boolean));
      stop = () => { keep = false; end(); };
      save.disabled = true; dirty = true;
      rec.start(1000); tick(); timer = setInterval(tick, 500);
    }

    async function submit() {
      p.question = title.value.trim(); p.text = text.value.trim();
      if (!has(p, 'photo') && !has(p, 'memory') && !p.text) return toast('Dodaj sliku, tekst ili sećanje pre čuvanja.');
      busy = save.disabled = true; save.textContent = 'Čuvam…';
      let result;
      const done = await guard(async () => { result = await store.savePage(p, prev); });
      busy = save.disabled = false; save.textContent = 'Sačuvaj stranu';
      if (!done) return;
      dirty = false; saved(result);
      at = pagesOf(who).findIndex(q => q.id === result.id);
      read(); toast('Strana je u albumu.');
    }

    drawPhoto(); drawMemory();
    show(
      h('header', { class: 'ahead' }, h('h2', {}, `${prev ? 'Izmena strane' : 'Nova strana'}: ${fullName(person(who))}`), x()),
      h('div', { class: 'leaf edit' }, photoBox, h('div', { class: 'words' },
        h('div', {}, h('label', {}, 'Naslov ili pitanje', title), h('button', { type: 'button', class: 'link', onclick: suggest }, 'Predloži pitanje')),
        h('label', {}, 'Tekst uz sliku', text), memoryBox)),
      h('footer', { class: 'afoot' }, save,
        h('button', { type: 'button', class: 'ghost', onclick: () => { if (mayLeave()) { dirty = false; pagesOf(who).length ? read() : box.close(); } } }, 'Odustani')));
    urls = mine;
  }

  return { open };
}
