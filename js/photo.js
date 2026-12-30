// Slike: smanjivanje, podešavanje isečka za krug u krošnji i prikaz cele slike.
import { h } from './ui.js';

export async function resize(file, max = 1800) {
  const img = await createImageBitmap(file), k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('image'))), 'image/jpeg', .85));
}

const MAX_ZOOM = 6;

// Isečak je { x, y, k }: sredina kruga (0–1 po širini i visini slike) i uvećanje.
export async function cropper(blob, start) {
  const img = await createImageBitmap(blob), short = Math.min(img.width, img.height);
  const crop = { x: .5, y: .5, k: 1, ...start };
  const canvas = h('canvas', { width: 520, height: 520, tabIndex: 0, role: 'img', 'aria-label': 'Isečak slike. Strelice pomeraju, plus i minus uvećavaju.' });
  const zoom = h('input', { type: 'range', min: '1', max: String(MAX_ZOOM), step: '0.01', 'aria-label': 'Uvećanje', oninput: () => set({ k: Number(zoom.value) }) });

  function set(next) {
    Object.assign(crop, next);
    crop.k = Math.max(1, Math.min(MAX_ZOOM, crop.k));
    // Krug nikad ne izlazi van slike.
    const hx = short / crop.k / img.width / 2, hy = short / crop.k / img.height / 2;
    crop.x = Math.max(hx, Math.min(1 - hx, crop.x)); crop.y = Math.max(hy, Math.min(1 - hy, crop.y));
    zoom.value = crop.k;
    paint(canvas);
  }
  function paint(c) {
    const side = short / crop.k;
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(img, crop.x * img.width - side / 2, crop.y * img.height - side / 2, side, side, 0, 0, c.width, c.height);
  }
  // Pomeranje za (dx, dy) piksela na ekranu.
  const move = (dx, dy) => {
    const px = short / crop.k / canvas.clientWidth;
    set({ x: crop.x - dx * px / img.width, y: crop.y - dy * px / img.height });
  };

  const pts = new Map(); let gap = 0;
  const spread = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 2) gap = spread(); };
  canvas.onpointermove = e => {
    const p = pts.get(e.pointerId); if (!p) return;
    move((e.clientX - p.x) / pts.size, (e.clientY - p.y) / pts.size);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) { const g = spread(); set({ k: crop.k * g / gap }); gap = g; }
  };
  canvas.onpointerup = canvas.onpointercancel = e => pts.delete(e.pointerId);
  canvas.addEventListener('wheel', e => { e.preventDefault(); set({ k: crop.k * Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * .002) }); }, { passive: false });
  canvas.onkeydown = e => {
    const d = { ArrowLeft: [10, 0], ArrowRight: [-10, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key];
    if (d) { e.preventDefault(); move(...d); }
    if (e.key === '+' || e.key === '=') set({ k: crop.k * 1.1 });
    if (e.key === '-') set({ k: crop.k / 1.1 });
  };
  set({});
  return {
    el: h('div', { class: 'cropper' }, h('div', { class: 'crop-view' }, canvas), h('label', {}, 'Uvećaj', zoom),
      h('p', { class: 'quiet' }, 'Prevuci sliku tako da lice bude u krugu.')),
    result() {
      const c = document.createElement('canvas'); c.width = c.height = 360; paint(c);
      return { photo: c.toDataURL('image/jpeg', .85), crop: { ...crop } };
    },
  };
}

// Cela slika preko ekrana. Ako original ne postoji ili ne može da se učita, ostaje isečak.
export function showPhoto(name, small, load) {
  const box = document.querySelector('#viewer');
  const img = h('img', { alt: name, src: small });
  box.replaceChildren(img, h('footer', {}, h('span', {}, name), h('button', { type: 'button', class: 'x', 'aria-label': 'Zatvori sliku' }, '×')));
  box.onclick = e => { if (e.target !== img) box.close(); };
  box.showModal();
  load?.().then(url => {
    const full = new Image();
    full.onload = () => { if (img.isConnected) img.src = url; };
    full.src = url;
    if (url.startsWith('blob:')) box.addEventListener('close', () => URL.revokeObjectURL(url), { once: true });
  }).catch(e => console.warn(e));
}
