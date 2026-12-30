// Polje za sećanje: snimanje glasa ili videa, ili izbor fajla. Koriste ga album i strana za link.
import { h } from './ui.js';

const MAX = 50 * 1024 * 1024; // najveći fajl na besplatnom Supabase planu
const LIMIT = { audio: 45 * 60, video: 5 * 60 }; // sekunde, da snimak sigurno stane u MAX
const TYPES = {
  audio: ['audio/mp4;codecs=mp4a.40.2'],
  video: ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp8,opus'],
};
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// current: { blob, type, load }, gde `load` puni plejer već sačuvanim snimkom.
export function memoryField({ toast, hint, heading = 'Sećanje', current = {}, onchange, onrecording }) {
  const el = h('section', { class: 'memory' });
  let { blob, type, load } = current, stopNow = null, asking = false, url = null;
  const player = t => h(t === 'video' ? 'video' : 'audio', { controls: true, preload: 'metadata', playsinline: '' });

  function set(b, t) {
    if (b && b.size > MAX) { toast('Snimak je veći od 50 MB. Skrati ga ili ga snimi ovde.'); return draw(); }
    blob = b; type = t; load = null; onchange(b, t); draw();
  }
  function draw() {
    if (url) { URL.revokeObjectURL(url); url = null; }
    const kids = [heading && h('h4', {}, heading)];
    if (blob || load) {
      const m = player(type);
      if (blob) m.src = url = URL.createObjectURL(blob); else load(m);
      kids.push(m, h('button', { type: 'button', class: 'link danger', onclick: () => {
        if (confirm('Skloniti ovaj snimak?')) set(null, null);
      } }, 'Skloni i snimi ponovo'));
    } else {
      kids.push(h('p', { class: 'quiet' }, hint), h('div', { class: 'tools' },
        h('button', { type: 'button', class: 'ghost', onclick: () => record('audio') }, 'Snimi glas'),
        h('button', { type: 'button', class: 'ghost', onclick: () => record('video') }, 'Snimi video'),
        h('label', { class: 'ghost file' }, 'Dodaj fajl', h('input', { type: 'file', accept: 'audio/*,video/*', onchange: e => {
          const f = e.target.files[0]; if (!f) return;
          if (!/^(audio|video)\//.test(f.type)) return toast('Ovaj fajl nije zvučni ni video zapis.');
          set(f, f.type.startsWith('video') ? 'video' : 'audio');
        } }))));
    }
    el.replaceChildren(...kids.filter(Boolean));
  }

  async function record(t) {
    if (!navigator.mediaDevices || !window.MediaRecorder) return toast('Ovde snimanje nije moguće. Otvori stranu u Chrome-u ili Safariju, ili izaberi „Dodaj fajl“.');
    if (asking) return;
    asking = true;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: t === 'video' && { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } });
    } catch (e) {
      console.error(e);
      return toast(`${t === 'video' ? 'Kamera ili mikrofon nisu dostupni' : 'Mikrofon nije dostupan'}. Dozvoli pristup, ili otvori stranu u Chrome-u ili Safariju.`);
    } finally { asking = false; }
    const off = () => stream.getTracks().forEach(x => x.stop());
    if (!el.isConnected) return off();
    const parts = [], t0 = Date.now(), mimeType = TYPES[t].find(x => MediaRecorder.isTypeSupported(x));
    let timer, keep = true;
    const rec = new MediaRecorder(stream, { ...(mimeType && { mimeType }), audioBitsPerSecond: 96000, ...(t === 'video' && { videoBitsPerSecond: 1000000 }) });
    rec.ondataavailable = e => e.data.size && parts.push(e.data);
    rec.onstop = () => {
      clearInterval(timer); off(); stopNow = null; onrecording(false);
      if (keep && el.isConnected) set(new Blob(parts, { type: rec.mimeType || `${t}/mp4` }), t);
    };
    const end = () => { if (rec.state !== 'inactive') rec.stop(); };
    const btn = h('button', { type: 'button', class: 'ghost live', onclick: end });
    const tick = () => {
      const s = (Date.now() - t0) / 1000;
      btn.textContent = `Zaustavi ${clock(s)}`;
      if (s >= LIMIT[t]) { toast('Dostignuto je najduže trajanje. Snimak je zadržan.'); end(); }
    };
    const live = t === 'video' && h('video', { muted: true, autoplay: true, playsinline: '' });
    if (live) live.srcObject = stream;
    el.replaceChildren(...[h('h4', {}, t === 'video' ? 'Snimam video' : 'Snimam glas'), live, h('div', { class: 'tools' }, btn)].filter(Boolean));
    stopNow = () => { keep = false; end(); };
    onrecording(true);
    rec.start(1000); tick(); timer = setInterval(tick, 500);
  }

  draw();
  return { el, stop: () => { stopNow?.(); if (url) { URL.revokeObjectURL(url); url = null; } } };
}
