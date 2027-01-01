// Raspored krošnje po generacijama: svaka generacija je u svojoj liniji.
// Roditelji su iznad dece, braća i sestre u istoj liniji, očeva strana levo, majčina desno.
import { index, childrenOf, neighbours } from './kin.js';

export const ROW = 240;      // razmak između generacija
export const GAP = 186;      // razmak između dve osobe u istoj liniji

const mean = a => a.reduce((s, v) => s + v, 0) / a.length;

export function layout(people, meId) {
  const byId = index(people);
  const nodes = new Map();
  const root = { id: meId, kids: [], parent: null, step: '', gen: 0, x: 0 };
  nodes.set(meId, root);

  // 1. Generacija svake osobe i grana kojom je povezana, u širinu od tebe.
  const queue = [root];
  for (const n of queue) for (const { id, step } of neighbours(people, byId, n.id)) {
    if (nodes.has(id)) continue;
    const k = { id, kids: [], parent: n, step, gen: n.gen + { P: 1, C: -1, S: 0 }[step], x: 0 };
    nodes.set(id, k); n.kids.push(k); queue.push(k);
  }
  for (const n of [...queue].reverse()) n.size = 1 + n.kids.reduce((s, k) => s + k.size, 0);

  // 2. Redosled sleva nadesno unutar svake linije.
  const rows = new Map();
  const placed = new Set();
  for (const p of sequence(people, byId, meId)) {
    const n = nodes.get(p);
    if (!n || placed.has(p)) continue;
    placed.add(p);
    if (!rows.has(n.gen)) rows.set(n.gen, []);
    n.x = rows.get(n.gen).length * GAP;
    rows.get(n.gen).push(n);
  }
  for (const row of rows.values()) { const m = mean(row.map(n => n.x)); row.forEach(n => { n.x -= m; }); }

  // 3. Porodice (isti roditelji, zajednička deca) se privlače, a redosled i razmak ostaju.
  const families = new Map();
  for (const p of people) {
    const ps = p.parents.filter(x => nodes.has(x));
    if (!ps.length || !nodes.has(p.id)) continue;
    const key = [...ps].sort().join();
    if (!families.has(key)) families.set(key, { parents: ps.map(x => nodes.get(x)), kids: [] });
    families.get(key).kids.push(nodes.get(p.id));
  }
  const couples = people.flatMap(p => p.partners.filter(x => x > p.id && nodes.has(x) && nodes.has(p.id)).map(x => [nodes.get(p.id), nodes.get(x)]));
  const all = [...nodes.values()];
  const settle = times => { for (let it = 0; it < times; it++) {
    all.forEach(n => { n.pull = 0; n.w = 0; });
    const pull = (n, d, w) => { n.pull += d * w; n.w += w; };
    for (const f of families.values()) {
      const d = mean(f.parents.map(n => n.x)) - mean(f.kids.map(n => n.x));
      f.kids.forEach(n => pull(n, d / 2, 1));
      f.parents.forEach(n => pull(n, -d / 2, 1));
    }
    for (const [a, b] of couples) {
      const d = b.x - a.x, extra = d - Math.sign(d || 1) * GAP;
      pull(a, extra / 2, 1); pull(b, -extra / 2, 1);
    }
    all.forEach(n => { if (n.w) n.x += n.pull / n.w; });
    rows.forEach(spread);
  } };
  // Samo poravnanje ne drži krošnju na okupu: cela grana može da odluta, a da sredine i dalje budu poravnate.
  // Zato se prvo nađe najzbijeniji raspored, pa se porodice u njemu poravnaju.
  const springs = [...families.values()].flatMap(f => f.kids.flatMap(k => f.parents.map(p => [p, k, 0])));
  const at = new Map([...rows.values()].flatMap(row => row.map((n, i) => [n, i])));
  couples.forEach(([a, b]) => springs.push(at.get(a) < at.get(b) ? [a, b, GAP] : [b, a, GAP]));
  gather(all, rows, springs);
  settle(60);

  const shift = root.x;
  all.forEach(n => { n.x -= shift; n.y = -n.gen * ROW; });

  // 4. Veze za crtanje: parovi, i porodice u kojima svako dete dobija istu liniju od svojih roditelja.
  const pairs = new Map();
  const pair = (a, b) => pairs.set([a.id, b.id].sort().join(), [a.id, b.id]);
  couples.forEach(([a, b]) => pair(a, b));
  for (const f of families.values()) if (f.parents.length > 1) pair(f.parents[0], f.parents[1]);
  // Prazna mesta između suseda u liniji: tu raste samo lišće, da krošnja ostane cela.
  const fill = [...rows.values()].flatMap(row => row.slice(1).flatMap((b, i) => {
    const a = row[i], n = Math.round((b.x - a.x) / GAP) - 1;
    return n > 6 ? [] : Array.from({ length: Math.max(0, n) }, (_, k) => ({ id: `${a.id}+${k}`, a: a.id, b: b.id, t: (k + 1) / (n + 1) }));
  }));
  const xs = all.map(n => n.x);
  return {
    nodes, root, fill, span: Math.max(...xs) - Math.min(...xs), pairs: [...pairs.values()],
    families: [...families.values()].map(f => ({ parents: f.parents.map(n => n.id), kids: f.kids.map(n => n.id) })),
  };
}

// Najkraće veze uz zadat redosled i razmak: konveksan problem, pa nema zaglavljivanja i rešenje je uvek isto.
// Ubrzani gradijentni korak (FISTA), posle kog svaka linija vraća redosled i razmak.
function gather(all, rows, springs) {
  const degree = new Map(all.map(n => [n, 0]));
  for (const [a, b] of springs) { degree.set(a, degree.get(a) + 1); degree.set(b, degree.get(b) + 1); }
  const step = 1 / (2 * Math.max(1, ...degree.values()));
  all.forEach(n => { n.was = n.x; });
  for (let it = 0, t = 1; it < 3000; it++) {
    all.forEach(n => { n.force = 0; });
    for (const [a, b, rest] of springs) { const d = b.x - a.x - rest; a.force += d; b.force -= d; }
    all.forEach(n => { n.x += n.force * step; });
    rows.forEach(spread);
    const t2 = (1 + Math.sqrt(1 + 4 * t * t)) / 2, k = (t - 1) / t2;
    let most = 0, along = 0;
    for (const n of all) {
      const now = n.x, d = now - n.was;
      most = Math.max(most, Math.abs(d)); along += d * n.force;
      n.was = now; n.x = now + d * k;
    }
    // Zalet se prekida kad krene u pogrešnu stranu.
    t = along < 0 ? 1 : t2;
    if (most < .02) break;
  }
  all.forEach(n => { n.x = n.was; });
}

// Najmanje pomeranje koje čuva redosled i razmak GAP (izotona regresija).
function spread(row) {
  const blocks = [];
  row.forEach((n, i) => {
    let b = { sum: n.x - i * GAP, count: 1 };
    while (blocks.length && blocks.at(-1).sum / blocks.at(-1).count > b.sum / b.count) {
      const a = blocks.pop(); b = { sum: a.sum + b.sum, count: a.count + b.count };
    }
    blocks.push(b);
  });
  let i = 0;
  for (const b of blocks) for (let k = 0; k < b.count; k++, i++) row[i].x = b.sum / b.count + i * GAP;
}

const rank = p => (p.gender === 'm' ? 0 : p.gender === 'f' ? 2 : 1);
const born = p => parseInt(p.birth, 10) || Infinity;

function sequence(people, byId, meId) {
  const seen = new Set(), left = [], right = [];
  const take = id => (seen.has(id) ? [] : (seen.add(id), [id]));
  const parentsOf = id => [...byId.get(id).parents].sort((a, b) => rank(byId.get(a)) - rank(byId.get(b)));
  const byAge = ids => ids.map(id => byId.get(id)).sort((a, b) => (born(a) === born(b) ? 0 : born(a) - born(b))).map(p => p.id);
  const kidsOf = id => byAge(childrenOf(people, id).map(c => c.id)).filter(c => !seen.has(c));

  // Osoba, njeni partneri i svi potomci. Partnerova rodbina ide na spoljnu ivicu krošnje.
  const down = (id, dir) => {
    if (seen.has(id)) return [];
    const self = take(id), partners = byId.get(id).partners.filter(x => !seen.has(x));
    partners.forEach(x => { seen.add(x); (dir < 0 ? left : right).push([x, dir]); });
    const kids = [id, ...partners].flatMap(kidsOf).flatMap(c => down(c, dir));
    return dir < 0 ? [...partners, ...self, ...kids] : [...self, ...partners, ...kids];
  };
  // Preci osobe i njihova rodbina, bez same osobe.
  const above = (id, dir, middle) => {
    const ps = parentsOf(id);
    const f = ps.length > 1 || dir < 0 ? ps[0] : undefined;
    const m = ps.length > 1 ? ps[1] : dir < 0 ? undefined : ps[0];
    [f, m].forEach(x => x && seen.add(x));
    const l = f ? side(f, -1) : [], r = m ? side(m, 1) : [];
    return [...l, ...middle(ps), ...r];
  };
  // Predak: rodbina ide ka spolja, a on ostaje uz svog partnera.
  const side = (id, dir) => {
    const extra = byId.get(id).partners.filter(x => !seen.has(x));
    extra.forEach(x => { seen.add(x); (dir < 0 ? left : right).push([x, dir]); });
    const kin = above(id, dir, ps => ps.flatMap(kidsOf).flatMap(c => down(c, dir)));
    const half = [];
    later.push(() => half.push(...[id, ...extra].flatMap(kidsOf).flatMap(c => down(c, dir))));
    return dir < 0 ? [...kin, ...extra, half, id] : [id, half, ...extra, ...kin];
  };
  const later = [];

  seen.add(meId);
  const core = above(meId, -1, ps => {
    // Stariji su levo od tebe, mlađi desno. Tvoj partner je odmah do tebe.
    const sibs = byAge([...new Set(ps.flatMap(kidsOf))]);
    const mine = born(byId.get(meId)), older = sibs.filter(s => born(byId.get(s)) < mine && mine !== Infinity);
    const l = older.flatMap(s => down(s, -1));
    seen.delete(meId);
    const me = down(meId, 1);
    return [...l, ...me, ...sibs.flatMap(s => down(s, 1))];
  });
  later.forEach(f => f());
  // Tazbina i ostali preko partnera, dokle god ih ima.
  const outer = { l: [], r: [] };
  while (left.length || right.length) {
    const [id, dir] = (left.length ? left : right).shift();
    const kin = above(id, dir, ps => ps.flatMap(kidsOf).flatMap(c => down(c, dir)));
    later.splice(0).forEach(f => f());
    dir < 0 ? outer.l.unshift(...kin) : outer.r.push(...kin);
  }
  return [...outer.l, ...core, ...outer.r, ...people.map(p => p.id)].flat(Infinity);
}
