// Raspored krošnje: ti si na vrhu stabla, a porodica se širi lepezasto oko tebe.
import { index, childrenOf } from './kin.js';

export const GAP = 235;      // dužina grane
const MIN = 196;             // najmanji razmak između dve osobe
const D = Math.PI / 180;

export function layout(people, meId) {
  const byId = index(people);
  const nodes = new Map();
  const root = { id: meId, kids: [], depth: 0, parent: null, step: '' };
  nodes.set(meId, root);

  // 1. Razapinjuće stablo, u širinu od tebe. Braća i sestre se dele između dva roditelja.
  const queue = [root];
  while (queue.length) {
    const n = queue.shift();
    const p = byId.get(n.id);
    const parents = [...p.parents].sort((a, b) => order(byId.get(a)) - order(byId.get(b)));
    const add = (id, step) => {
      if (nodes.has(id)) return;
      const k = { id, kids: [], depth: n.depth + 1, parent: n, step };
      nodes.set(id, k); n.kids.push(k); queue.push(k);
    };
    const kids = childrenOf(people, n.id);
    if (n === root) {
      p.partners.forEach(x => add(x, 'S'));
      parents.forEach(x => add(x, 'P'));
      kids.forEach(c => add(c.id, 'C'));
    } else {
      const mine = kids.filter(c => {
        if (nodes.has(c.id)) return false;
        const other = c.parents.find(x => x !== n.id && nodes.get(x)?.depth === n.depth);
        if (!other) return true;
        const shared = childrenOf(people, other).filter(s => s.parents.includes(n.id) && s.id !== meId);
        return shared.indexOf(c) % 2 === (c.parents.indexOf(n.id) % 2);
      });
      const half = Math.ceil(mine.length / 2);
      mine.slice(0, half).forEach(c => add(c.id, 'C'));
      parents.forEach(x => add(x, 'P'));
      mine.slice(half).forEach(c => add(c.id, 'C'));
      p.partners.forEach(x => add(x, 'S'));
    }
  }

  // 2. Početni ugao, srazmeran broju ljudi na grani. Dole ostaje prostor za stablo.
  const weigh = n => (n.leaves = n.kids.length ? Math.max(1, n.kids.reduce((s, k) => s + weigh(k), 0)) : 1)
    && (n.size = 1 + n.kids.reduce((s, k) => s + k.size, 0), n.leaves);
  weigh(root);
  root.x = root.y = 0;
  const place = (n, a, b) => {
    const mid = (a + b) / 2;
    const span = n === root ? b - a : Math.min(b - a, 150 * D);
    let t = mid - span / 2;
    for (const k of n.kids) {
      const s = span * k.leaves / n.leaves;
      const ang = t + s / 2;
      k.x = -Math.sin(ang) * GAP * k.depth;
      k.y = Math.cos(ang) * GAP * k.depth;
      place(k, t, t + s);
      t += s;
    }
  };
  place(root, 48 * D, 312 * D);

  // 3. Opuštanje: grane vuku, osobe se odguruju, stablo ostaje slobodno.
  const list = [...nodes.values()];
  const push = (range, strength) => {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      let dx = b.x - a.x, dy = b.y - a.y;
      if (Math.abs(dx) > range || Math.abs(dy) > range) continue;
      let d = Math.hypot(dx, dy);
      if (d >= range) continue;
      if (d < 1) { dx = 1; dy = (i % 2) - .5; d = 1; }
      const f = (range - d) / d * strength;
      const wa = a === root ? 0 : b === root ? 1 : .5;
      a.x -= dx * f * wa; a.y -= dy * f * wa;
      b.x += dx * f * (1 - wa); b.y += dy * f * (1 - wa);
    }
  };
  const clearTrunk = () => list.forEach(n => {
    if (n === root || n.y < -60) return;
    const need = 150 + Math.max(0, n.y) * .3;
    if (Math.abs(n.x) < need) n.x += (Math.sign(n.x || -1) * need - n.x) * .5;
  });
  const steps = list.length > 250 ? 120 : 260;
  for (let it = 0; it < steps; it++) {
    const cool = 1 - it / steps;
    for (const n of list) {
      if (!n.parent) continue;
      const p = n.parent, dx = n.x - p.x, dy = n.y - p.y, d = Math.hypot(dx, dy) || 1;
      const f = (d - GAP) / d * .12;
      const w = p === root ? 0 : .35;
      n.x -= dx * f * (1 - w); n.y -= dy * f * (1 - w);
      p.x += dx * f * w; p.y += dy * f * w;
    }
    push(GAP * 1.7, .035 * cool);
    push(MIN, .5);
    clearTrunk();
  }
  for (let it = 0; it < 80; it++) { push(MIN, .5); clearTrunk(); }

  // 4. Veze koje nisu grane crtaju se kao tanke vitice.
  const vines = [];
  const linked = (a, b) => nodes.get(a)?.parent?.id === b || nodes.get(b)?.parent?.id === a;
  const seen = new Set();
  const vine = (a, b, kind) => {
    const key = [a, b].sort().join();
    if (seen.has(key) || linked(a, b) || !nodes.has(a) || !nodes.has(b)) return;
    seen.add(key); vines.push({ a, b, kind });
  };
  for (const p of people) {
    p.partners.forEach(x => vine(p.id, x, 'S'));
    p.parents.forEach(x => vine(p.id, x, 'P'));
  }
  return { nodes, root, vines };
}

const order = p => (p?.gender === 'm' ? 0 : p?.gender === 'f' ? 2 : 1);
