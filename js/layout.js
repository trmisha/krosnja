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

  // 2. Porodice: isti roditelji i njihova zajednička deca.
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
  const springs = [...families.values()].flatMap(f => f.kids.flatMap(k => f.parents.map(p => [p, k, 0])));

  // 3. Redosled sleva nadesno unutar svake linije, pa najzbijeniji raspored za taj redosled.
  let rows;
  const arrange = (choice, options) => {
    rows = new Map();
    const placed = new Set();
    for (const p of sequence(people, byId, meId, choice, options)) {
      const n = nodes.get(p);
      if (!n || placed.has(p)) continue;
      placed.add(p);
      if (!rows.has(n.gen)) rows.set(n.gen, []);
      n.at = rows.get(n.gen).push(n) - 1;
    }
    for (const row of rows.values()) row.forEach((n, i) => { n.x = (i - (row.length - 1) / 2) * GAP; });
    gather(all, rows, [...springs, ...couples.map(([a, b]) => (a.at < b.at ? [a, b, GAP] : [b, a, GAP]))]);
  };
  // Za svaku granu koja može na više mesta bira se ono sa manje ukrštanja i kraćim linijama. Zato se
  // krošnja sama preuredi kad se doda nova osoba. Kod ogromnih krošnji broj pokušaja je ograničen.
  const options = new Set(), choice = new Set();
  arrange(choice, options);
  let best = cost(families, couples), tries = Math.ceil(12000 / people.length);
  for (let better = true; better && tries > 0;) {
    better = false;
    for (const o of [...options]) {
      if (tries-- <= 0) break;
      const flip = () => (choice.has(o) ? choice.delete(o) : choice.add(o));
      flip(); arrange(choice, options);
      const c = cost(families, couples);
      if (c < best - .01) { best = c; better = true; } else flip();
    }
  }
  arrange(choice, options);

  // Na kraju se roditelji i deca poravnaju po sredini, a redosled i razmak ostaju.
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

// Cena rasporeda: ukrštanja linija od roditelja ka deci, i koliko su deca daleko od sredine svojih roditelja.
const CROSSING = 1;
function cost(families, couples) {
  const tiers = new Map(); let sum = 0;
  for (const f of families.values()) {
    const from = mean(f.parents.map(n => n.x));
    for (const k of f.kids) {
      sum += Math.abs(k.x - from) / GAP;
      if (!tiers.has(k.gen)) tiers.set(k.gen, []);
      tiers.get(k.gen).push([from, k.x]);
    }
  }
  for (const t of tiers.values()) for (let i = 0; i < t.length; i++) for (let j = 0; j < i; j++) {
    if ((t[i][0] - t[j][0]) * (t[i][1] - t[j][1]) < -1) sum += CROSSING;
  }
  for (const [a, b] of couples) sum += Math.abs(b.x - a.x) / GAP - 1;
  return sum;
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

// Redosled svih osoba. `choice` su izabrana odstupanja od osnovnog redosleda, a u `options` se upisuju sva moguća:
// 'kin:ID'  braća i sestre tog pretka (sa potomcima) idu na drugu stranu njegovog partnera,
// 'law:ID'  rodbina tog partnera ide blizu njega, a ne na ivicu krošnje.
function sequence(people, byId, meId, choice, options) {
  const seen = new Set(), queue = [], nearL = [], nearR = [];
  const may = o => { options.add(o); return choice.has(o); };
  const take = id => (seen.has(id) ? [] : (seen.add(id), [id]));
  const parentsOf = id => [...byId.get(id).parents].sort((a, b) => rank(byId.get(a)) - rank(byId.get(b)));
  const byAge = ids => ids.map(id => byId.get(id)).sort((a, b) => (born(a) === born(b) ? 0 : born(a) - born(b))).map(p => p.id);
  const kidsOf = id => byAge(childrenOf(people, id).map(c => c.id)).filter(c => !seen.has(c));
  // Partner čija rodbina tek treba da dobije mesto: `near` je mesto blizu njega.
  const inLaw = (id, dir, near) => { seen.add(id); queue.push([id, dir, byId.get(id).parents.length && may(`law:${id}`) ? near : null]); };

  // Osoba, njeni partneri i svi potomci.
  const down = (id, dir, near) => {
    if (seen.has(id)) return [];
    const spot = near ?? [];
    const self = take(id), partners = byId.get(id).partners.filter(x => !seen.has(x));
    partners.forEach(x => inLaw(x, dir, spot));
    const kids = [id, ...partners].flatMap(kidsOf).flatMap(c => down(c, dir));
    const out = dir < 0 ? [...partners, ...self, ...kids] : [...self, ...partners, ...kids];
    return near ? out : dir < 0 ? [spot, ...out] : [...out, spot];
  };
  const later = [];
  // Predak: njegova rodbina (kin), a `spare` su braća i sestre koji prelaze na drugu stranu.
  const side = (id, dir, free) => {
    const extra = byId.get(id).partners.filter(x => !seen.has(x)), half = [], spot = [];
    extra.forEach(x => inLaw(x, dir, spot));
    const [l, mid, r] = above(id, dir, ps => ps.flatMap(kidsOf).flatMap(c => down(c, dir)));
    const flip = free && mid.length && may(`kin:${id}`);
    later.push(() => half.push(...[id, ...extra].flatMap(kidsOf).flatMap(c => down(c, dir))));
    return { id, extra: dir < 0 ? [spot, ...extra] : [...extra, spot], half, kin: flip ? [...l, ...r] : [...l, ...mid, ...r], spare: flip ? mid : [] };
  };
  // Preci osobe i njihova rodbina, bez same osobe: [levo, sredina, desno].
  const above = (id, dir, middle) => {
    const ps = parentsOf(id), core = id === meId;
    const f = ps.length > 1 || dir < 0 ? ps[0] : undefined;
    const m = ps.length > 1 ? ps[1] : dir < 0 ? undefined : ps[0];
    [f, m].forEach(x => x && seen.add(x));
    const free = f && m && !core;
    const L = f && side(f, -1, free), R = m && side(m, 1, free);
    return [
      [...(L ? L.kin : []), ...(R ? R.spare : []), core ? nearL : [], ...(L ? [...L.extra, L.half, f] : [])],
      middle(ps),
      [...(R ? [m, R.half, ...R.extra] : []), core ? nearR : [], ...(L ? L.spare : []), ...(R ? R.kin : [])],
    ];
  };

  seen.add(meId);
  const core = above(meId, -1, ps => {
    // Stariji su levo od tebe, mlađi desno. Tvoj partner je odmah do tebe.
    const sibs = byAge([...new Set(ps.flatMap(kidsOf))]);
    const mine = born(byId.get(meId)), older = sibs.filter(s => born(byId.get(s)) < mine && mine !== Infinity);
    const l = older.flatMap(s => down(s, -1, nearL));
    seen.delete(meId);
    const me = down(meId, 1, nearR);
    return [...l, ...me, ...sibs.flatMap(s => down(s, 1, nearR))];
  });
  const settleLater = () => { while (later.length) later.shift()(); };
  settleLater();
  // Tazbina i ostali preko partnera, dokle god ih ima.
  const outer = { l: [], r: [] };
  while (queue.length) {
    const [id, dir, near] = queue.shift();
    const kin = above(id, dir, ps => ps.flatMap(kidsOf).flatMap(c => down(c, dir)));
    settleLater();
    if (near) near.push(...kin);
    else if (dir < 0) outer.l.unshift(...kin); else outer.r.push(...kin);
  }
  return [...outer.l, ...core, ...outer.r, ...people.map(p => p.id)].flat(Infinity);
}
