// Crta krošnju na platnu i drži osobe kao prave dugmiće iznad nje.
import { layout } from './layout.js';
import { h, initials, fullName, years } from './ui.js';

const FOLIAGE = [
  ['#3f7d2c', '#6aa83a', '#a6cf5a'],  // tvoja grana
  ['#1f5a4c', '#2f7f68', '#6db596'],  // očeva strana
  ['#7a6a14', '#b0962a', '#dcc65c'],  // majčina strana
];
const BARK = '#4a3527', BARK_LIGHT = '#7d5d43';
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

function rng(seed) {
  let a = 2166136261;
  for (const c of String(seed)) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function leaf(c, x, y, s, a, color, vein) {
  c.save(); c.translate(x, y); c.rotate(a);
  c.fillStyle = color;
  c.beginPath(); c.moveTo(0, 0);
  c.bezierCurveTo(s * .3, -s * .42, s * .75, -s * .3, s, 0);
  c.bezierCurveTo(s * .75, s * .3, s * .3, s * .42, 0, 0);
  c.fill();
  c.strokeStyle = vein; c.lineWidth = 1; c.beginPath(); c.moveTo(-s * .15, 0); c.lineTo(s * .8, 0); c.stroke();
  c.restore();
}

// Grozdovi lišća se iscrtaju jednom, pa se samo lepe. Zato i velika porodica ostaje brza.
function cluster(seed, color, n, vein) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 400;
  const c = cv.getContext('2d'), r = rng(seed);
  for (let i = 0; i < n; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * 145;
    leaf(c, 200 + Math.cos(a) * d, 200 + Math.sin(a) * d, 26 + r() * 22, a + (r() - .5) * 2, color, vein);
  }
  return cv;
}

export class TreeView {
  constructor({ canvas, layer, stage, onSelect }) {
    Object.assign(this, { canvas, layer, stage, onSelect });
    this.ctx = canvas.getContext('2d');
    this.cam = { x: 0, y: 0, k: 1 };
    this.pos = new Map(); this.els = new Map();
    this.sprites = FOLIAGE.map((shades, s) => shades.map((col, i) =>
      [0, 1, 2].map(v => cluster(`${s}${i}${v}`, col, [95, 60, 26][i], 'rgba(20,40,10,.18)'))));
    this.far = [0, 1, 2].map(v => cluster('far' + v, '#a9c8a2', 80, 'rgba(255,255,255,.25)'));
    this.bindInput();
    new ResizeObserver(() => this.resize()).observe(stage);
    this.resize();
  }

  resize() {
    const { width, height } = this.stage.getBoundingClientRect();
    this.w = width; this.h = height;
    this.top = width <= 760 ? 108 : 66; // visina gornje trake
    this.dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = width * this.dpr; this.canvas.height = height * this.dpr;
    this.draw();
  }

  setData(tree, { kin, side, pageCount }) {
    this.tree = tree; this.side = side;
    // Raspored se računa samo kad se promene osobe ili veze, ne i posle svake nove slike ili teksta.
    const shape = JSON.stringify([tree.meId, tree.people.map(p => [p.id, p.gender, p.birth, p.parents, p.partners])]);
    if (shape !== this.shape) { this.lay = layout(tree.people, tree.meId); this.shape = shape; }
    const from = new Map();
    for (const n of this.lay.nodes.values()) {
      const old = this.pos.get(n.id) ?? (n.parent && this.pos.get(n.parent.id)) ?? { x: n.parent?.x ?? 0, y: n.parent?.y ?? 0 };
      from.set(n.id, { x: old.x, y: old.y, g: this.pos.has(n.id) ? 1 : 0 });
    }
    const first = !this.pos.size;
    for (const [id, el] of this.els) if (!this.lay.nodes.has(id)) { el.remove(); this.els.delete(id); }
    for (const p of tree.people) {
      if (!this.lay.nodes.has(p.id)) continue;
      let el = this.els.get(p.id);
      if (!el) {
        el = h('button', { class: 'person', type: 'button', onclick: () => !this.dragged && this.onSelect(p.id) });
        this.els.set(p.id, el); this.layer.append(el);
      }
      const n = pageCount(p.id);
      el.dataset.side = side(p.id);
      el.classList.toggle('me', p.id === tree.meId);
      el.classList.toggle('unnamed', !p.first && !p.last);
      el.replaceChildren(
        h('span', { class: 'face' }, p.photo ? h('img', { src: p.photo, alt: '' }) : initials(p),
          n ? h('span', { class: 'count', title: 'Broj strana u albumu' }, String(n)) : null),
        h('span', { class: 'tag' },
          h('strong', {}, p.first || p.last ? fullName(p) : 'Dodaj ime'),
          h('small', {}, [kin(p.id), years(p)].filter(Boolean).join(', '))));
    }
    cancelAnimationFrame(this.anim);
    const t0 = performance.now(), dur = reduced.matches || first ? 0 : 850;
    const tick = now => {
      const t = dur ? Math.min(1, (now - t0) / dur) : 1, e = 1 - (1 - t) ** 3;
      this.pos = new Map([...this.lay.nodes.values()].map(n => {
        const f = from.get(n.id);
        return [n.id, { x: f.x + (n.x - f.x) * e, y: f.y + (n.y - f.y) * e, g: f.g + (1 - f.g) * e }];
      }));
      this.placePeople(); this.draw();
      if (t < 1) this.anim = requestAnimationFrame(tick);
    };
    tick(t0);
  }

  placePeople() {
    for (const [id, el] of this.els) {
      const p = this.pos.get(id);
      el.style.transform = `translate(${p.x}px,${p.y}px) scale(${.3 + .7 * p.g})`;
      el.style.opacity = p.g;
    }
  }

  select(id) {
    for (const [k, el] of this.els) {
      el.classList.toggle('selected', k === id);
      el.setAttribute('aria-pressed', k === id);
    }
  }

  // Izbor više osoba: ostale izblede. Bez `ids` se izbor završava.
  mark(ids) {
    this.layer.classList.toggle('picking', !!ids);
    for (const [k, el] of this.els) {
      el.classList.toggle('in', !!ids?.has(k));
      if (ids) { el.classList.remove('selected'); el.setAttribute('aria-pressed', ids.has(k)); }
    }
  }

  // Slobodan deo ekrana, onaj koji panel ne pokriva.
  setInsets(i) { this.insets = i; }
  centre() {
    const { right = 0, bottom = 0 } = this.insets ?? {}, top = this.insets?.bottom ? 0 : this.top;
    return { x: (this.w - right) / 2, y: top + (this.h - bottom - top) / 2 };
  }

  flyTo(x, y, k = this.cam.k) {
    cancelAnimationFrame(this.fly);
    const a = { ...this.cam }, t0 = performance.now(), dur = reduced.matches ? 0 : 700;
    const tick = now => {
      const t = dur ? Math.min(1, (now - t0) / dur) : 1, e = t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      this.cam = { x: a.x + (x - a.x) * e, y: a.y + (y - a.y) * e, k: a.k * (k / a.k) ** e };
      this.draw();
      if (t < 1) this.fly = requestAnimationFrame(tick);
    };
    tick(t0);
  }
  focus(id, k) { const n = this.lay.nodes.get(id); if (n) this.flyTo(n.x, n.y + 20, k ?? Math.max(this.cam.k, .75)); }

  fit() {
    const ns = [...this.lay.nodes.values()];
    const x0 = Math.min(...ns.map(n => n.x)) - 200, x1 = Math.max(...ns.map(n => n.x)) + 200;
    const y0 = Math.min(...ns.map(n => n.y)) - 200, y1 = Math.max(this.groundY() + 60, ...ns.map(n => n.y + 200));
    const c = this.centre();
    const k = Math.max(.06, Math.min(1.1, c.x * 2 / (x1 - x0), (c.y - (this.insets?.bottom ? 0 : this.top)) * 2 / (y1 - y0)));
    this.flyTo((x0 + x1) / 2, (y0 + y1) / 2, k);
  }

  zoom(f, sx = this.centre().x, sy = this.centre().y) {
    cancelAnimationFrame(this.fly);
    const c = this.centre(), cam = this.cam;
    const k = Math.max(.06, Math.min(2.4, cam.k * f));
    const wx = cam.x + (sx - c.x) / cam.k, wy = cam.y + (sy - c.y) / cam.k;
    this.cam = { k, x: wx - (sx - c.x) / k, y: wy - (sy - c.y) / k };
    this.draw();
  }

  bindInput() {
    const pts = new Map(); let moved = 0, last = null;
    const s = this.stage;
    const local = e => { const r = s.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    s.addEventListener('pointerdown', e => {
      if (e.button) return;
      cancelAnimationFrame(this.fly);
      pts.set(e.pointerId, local(e));
      if (pts.size === 1) { moved = 0; this.dragged = false; }
      last = null;
    });
    addEventListener('pointermove', e => {
      const p = pts.get(e.pointerId); if (!p) return;
      const q = local(e);
      if (pts.size === 1) {
        moved += Math.hypot(q.x - p.x, q.y - p.y);
        if (moved > 6) {
          this.dragged = true; s.classList.add('dragging');
          this.cam.x -= (q.x - p.x) / this.cam.k; this.cam.y -= (q.y - p.y) / this.cam.k;
          this.draw();
        }
        pts.set(e.pointerId, q);
      } else {
        this.dragged = true;
        pts.set(e.pointerId, q);
        const [a, b] = [...pts.values()];
        const now = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
        if (last) {
          this.cam.x -= (now.x - last.x) / this.cam.k; this.cam.y -= (now.y - last.y) / this.cam.k;
          this.zoom(now.d / last.d, now.x, now.y);
        }
        last = now;
      }
    });
    const up = e => { pts.delete(e.pointerId); last = null; if (!pts.size) s.classList.remove('dragging'); };
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
    s.addEventListener('wheel', e => {
      e.preventDefault();
      const p = local(e), unit = e.deltaMode === 1 ? 18 : 1;
      this.zoom(Math.exp(-Math.max(-120, Math.min(120, e.deltaY * unit)) * (e.ctrlKey ? .01 : .0022)), p.x, p.y);
    }, { passive: false });
    s.addEventListener('keydown', e => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (d) { e.preventDefault(); this.cam.x += d[0] * 80 / this.cam.k; this.cam.y += d[1] * 80 / this.cam.k; this.draw(); }
      if (e.key === '+' || e.key === '=') this.zoom(1.25);
      if (e.key === '-') this.zoom(.8);
    });
    // Tastaturom izabrana osoba mora da bude na ekranu.
    this.layer.addEventListener('focusin', e => {
      if (!e.target.matches(':focus-visible')) return;
      s.scrollTo(0, 0);
      for (const [id, el] of this.els) if (el === e.target) this.focus(id);
    });
  }

  groundY() {
    const low = Math.max(0, ...[...this.lay.nodes.values()].map(n => n.y));
    return low + 330;
  }

  draw() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => { this.queued = false; this.paint(); });
  }

  paint() {
    const { ctx: c, cam, w, h: H, dpr } = this, o = this.centre();
    this.layer.style.transform = `translate(${o.x - cam.x * cam.k}px,${o.y - cam.y * cam.k}px) scale(${cam.k})`;
    this.layer.style.setProperty('--label', Math.max(1, Math.min(1.95, .72 / cam.k)));
    this.layer.classList.toggle('far', cam.k < .5);
    this.layer.classList.toggle('tiny', cam.k < .2);

    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sky = c.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#c3dde2'); sky.addColorStop(1, '#e3efd9');
    c.fillStyle = sky; c.fillRect(0, 0, w, H);
    this.paintFar(c, o);
    if (!this.lay) return;

    c.setTransform(dpr * cam.k, 0, 0, dpr * cam.k, dpr * (o.x - cam.x * cam.k), dpr * (o.y - cam.y * cam.k));
    const view = { x0: cam.x - o.x / cam.k - 260, x1: cam.x + (w - o.x) / cam.k + 260, y0: cam.y - o.y / cam.k - 260, y1: cam.y + (H - o.y) / cam.k + 260 };
    const seen = (x, y) => x > view.x0 && x < view.x1 && y > view.y0 && y < view.y1;
    const stamp = (img, x, y, size, a) => {
      if (!seen(x, y)) return;
      c.save(); c.translate(x, y); c.rotate(a); c.drawImage(img, -size / 2, -size / 2, size, size); c.restore();
    };
    const nodes = [...this.lay.nodes.values()];
    this.paintTrunk(c);

    const foliage = (shade, count, spread, size, salt) => {
      for (const n of nodes) {
        const p = this.pos.get(n.id), r = rng(n.id + salt), set = this.sprites[this.side(n.id)][shade];
        const q = n.parent && this.pos.get(n.parent.id);
        for (let i = 0; i < count; i++) {
          const a = r() * 6.283, d = Math.sqrt(r()) * spread, t = q && i % 3 === 2 ? .35 : 0;
          stamp(set[i % 3], p.x + (t ? (q.x - p.x) * t : 0) + Math.cos(a) * d, p.y + (t ? (q.y - p.y) * t : 0) + Math.sin(a) * d - 10,
            size * (.75 + r() * .5) * p.g, r() * 6.283);
        }
      }
      for (const f of this.lay.fill ?? []) {
        const a = this.pos.get(f.a), b = this.pos.get(f.b), r = rng(f.id + salt), set = this.sprites[this.side(f.t < .5 ? f.a : f.b)][shade];
        for (let i = 0; i < count; i++) {
          const q = r() * 6.283, d = Math.sqrt(r()) * spread;
          stamp(set[i % 3], a.x + (b.x - a.x) * f.t + Math.cos(q) * d, a.y + (b.y - a.y) * f.t + Math.sin(q) * d - 10,
            size * (.75 + r() * .5) * Math.min(a.g, b.g), r() * 6.283);
        }
      }
    };
    foliage(0, 6, 120, 300, 'b');
    const links = this.links();
    for (const l of links) this.paintBranch(c, l);
    foliage(1, 5, 125, 210, 'm');
    foliage(2, 4, 135, 170, 'f');
    for (const l of links) this.paintLine(c, l);
  }

  // Bleda pozadinska krošnja nema kraja: svako polje mreže se računa iz svojih koordinata.
  paintFar(c, o) {
    const k = Math.max(.35, this.cam.k * .55), cell = 260;
    const cx = this.cam.x * .6, cy = this.cam.y * .6;
    const x0 = Math.floor((cx - o.x / k) / cell) - 1, x1 = Math.ceil((cx + (this.w - o.x) / k) / cell) + 1;
    const y0 = Math.floor((cy - o.y / k) / cell) - 1, y1 = Math.ceil((cy + (this.h - o.y) / k) / cell) + 1;
    for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) {
      const r = rng(`${i},${j}`);
      if (r() < .3) continue;
      const s = (230 + r() * 260) * k;
      c.globalAlpha = .18 + r() * .3;
      c.drawImage(this.far[(r() * 3) | 0], o.x + ((i + r()) * cell - cx) * k - s / 2, o.y + ((j + r()) * cell - cy) * k - s / 2, s, s);
    }
    c.globalAlpha = 1;
  }

  thick(n) { return 7 + 5.5 * Math.sqrt(n.size ?? 1); }

  paintTrunk(c) {
    const top = this.pos.get(this.lay.root.id), g = this.groundY(), w = Math.min(190, Math.max(this.thick(this.lay.root) * 1.5, (this.lay.span ?? 0) * .045));
    c.fillStyle = '#9dbb74';
    c.beginPath(); c.ellipse(0, g + 70, 520 + w * 5, 90, 0, 0, 6.283); c.fill();
    c.fillStyle = '#86a95f';
    c.beginPath(); c.ellipse(0, g + 82, 380 + w * 4, 62, 0, 0, 6.283); c.fill();
    const wood = c.createLinearGradient(-w, 0, w, 0);
    wood.addColorStop(0, '#5d4431'); wood.addColorStop(.35, BARK_LIGHT); wood.addColorStop(1, '#3a291e');
    c.fillStyle = wood;
    c.beginPath(); c.moveTo(top.x - w * .45, top.y);
    c.bezierCurveTo(-w * .5, g * .5, -w * .55, g * .8, -w * 1.7, g + 48);
    c.quadraticCurveTo(-w * .7, g + 26, -w * .3, g + 60);
    c.quadraticCurveTo(w * .1, g + 28, w * .6, g + 58);
    c.quadraticCurveTo(w * .8, g + 26, w * 1.8, g + 42);
    c.bezierCurveTo(w * .6, g * .8, w * .5, g * .5, top.x + w * .45, top.y);
    c.fill();
    c.strokeStyle = 'rgba(40,26,17,.35)'; c.lineWidth = 2;
    for (const t of [-.22, .05, .27]) {
      c.beginPath(); c.moveTo(t * w, 60); c.bezierCurveTo(t * w * 1.5, g * .4, t * w * .6, g * .7, t * w * 2.2, g + 30); c.stroke();
    }
  }

  // Sve veze, svaka kao kriva sa debljinom. Grana ispod lišća i linija iznad njega dele istu putanju.
  links() {
    const at = id => this.pos.get(id), size = id => this.lay.nodes.get(id).size, out = [];
    const lift = (a, b) => Math.min(90, 26 + Math.abs(b.x - a.x) * .08);
    for (const [i, j] of this.lay.pairs) {
      const a = at(i), b = at(j), dx = b.x - a.x, up = lift(a, b), w = this.thick({ size: Math.min(size(i), size(j)) });
      out.push({ pts: [a, { x: a.x + dx * .3, y: a.y - up }, { x: b.x - dx * .3, y: b.y - up }, b], w1: w, w2: w, pair: true });
    }
    for (const f of this.lay.families) {
      const [a, b] = f.parents.map(at);
      // Polazna tačka je sredina luka koji spaja roditelje, ili sam roditelj ako je jedan.
      const q = b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - lift(a, b) * .75 } : a;
      for (const id of f.kids) {
        const p = at(id), dy = p.y - q.y;
        const w = this.thick({ size: Math.min(size(id), Math.max(...f.parents.map(size))) });
        out.push({ pts: [q, { x: q.x, y: q.y + dy * .6 }, { x: p.x, y: p.y - dy * .45 }, p], w1: w, w2: w });
      }
    }
    return out;
  }

  paintBranch(c, { pts: [a, b, d, e], w1, w2 }) {
    const N = 14;
    const L = [], R = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N, u = 1 - t;
      const x = u ** 3 * a.x + 3 * u * u * t * b.x + 3 * u * t * t * d.x + t ** 3 * e.x;
      const y = u ** 3 * a.y + 3 * u * u * t * b.y + 3 * u * t * t * d.y + t ** 3 * e.y;
      let tx = u * u * (b.x - a.x) + 2 * u * t * (d.x - b.x) + t * t * (e.x - d.x);
      let ty = u * u * (b.y - a.y) + 2 * u * t * (d.y - b.y) + t * t * (e.y - d.y);
      const l = Math.hypot(tx, ty) || 1, w = (w1 + (w2 - w1) * t) / 2;
      L.push([x - ty / l * w, y + tx / l * w]); R.push([x + ty / l * w, y - tx / l * w]);
    }
    c.fillStyle = BARK; c.beginPath();
    [...L, ...R.reverse()].forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.fill();
    R.reverse();
    c.strokeStyle = BARK_LIGHT; c.lineWidth = Math.max(1.5, w2 * .22); c.beginPath();
    L.forEach(([x, y], i) => { const X = x * .68 + R[i][0] * .32, Y = y * .68 + R[i][1] * .32; i ? c.lineTo(X, Y) : c.moveTo(X, Y); });
    c.stroke();
  }

  paintLine(c, { pts: [a, b, d, e], pair }) {
    for (const [col, w] of [['rgba(30,45,20,.5)', 5.5], [pair ? '#f6d9a8' : '#eaf5d3', 2.8]]) {
      c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(a.x, a.y);
      c.bezierCurveTo(b.x, b.y, d.x, d.y, e.x, e.y); c.stroke();
    }
  }
}
