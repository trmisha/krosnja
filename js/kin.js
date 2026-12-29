// Veze između ljudi i naši nazivi za srodstvo.

export const index = people => new Map(people.map(p => [p.id, p]));
export const childrenOf = (people, id) => people.filter(p => p.parents.includes(id));

export function siblingsOf(people, id) {
  const me = people.find(p => p.id === id);
  return people.filter(p => p.id !== id && p.parents.some(x => me.parents.includes(x)));
}

// Susedi redom: roditelji, deca, partneri. Redosled određuje koji put ima prednost.
export function neighbours(people, byId, id) {
  const p = byId.get(id);
  return [
    ...p.parents.map(x => ({ id: x, step: 'P' })),
    ...childrenOf(people, id).map(c => ({ id: c.id, step: 'C' })),
    ...p.partners.map(x => ({ id: x, step: 'S' })),
  ];
}

// Najkraći put od `meId` do svake osobe: { steps:'PPC', ids:[...] }
export function pathsFrom(people, meId) {
  const byId = index(people);
  const out = new Map([[meId, { steps: '', ids: [meId] }]]);
  const queue = [meId];
  while (queue.length) {
    const id = queue.shift();
    const cur = out.get(id);
    for (const n of neighbours(people, byId, id)) {
      if (out.has(n.id)) continue;
      out.set(n.id, { steps: cur.steps + n.step, ids: [...cur.ids, n.id] });
      queue.push(n.id);
    }
  }
  return out;
}

const by = (g, m, f, n) => (g === 'm' ? m : g === 'f' ? f : n);

export function kinship(path, byId) {
  if (!path) return '';
  const { steps, ids } = path;
  const g = i => byId.get(ids[i])?.gender;
  const G = g(ids.length - 1);
  const me = g(0);
  // stric / ujak / tetka, za roditelja na mestu 1 i osobu na mestu 3
  const uncle = i => (g(i) === 'f' ? 'tetka' : g(i) === 'm' ? by(g(1), 'stric', 'ujak', 'ujak ili stric') : 'brat ili sestra roditelja');
  switch (steps) {
    case '': return 'ti';
    case 'P': return by(G, 'otac', 'majka', 'roditelj');
    case 'PP': return by(G, 'deda', 'baka', 'baka ili deda');
    case 'PPP': return by(G, 'pradeda', 'prabaka', 'prabaka ili pradeda');
    case 'PPPP': return by(G, 'čukundeda', 'čukunbaba', 'čukunbaba ili čukundeda');
    case 'C': return by(G, 'sin', 'ćerka', 'dete');
    case 'CC': return by(G, 'unuk', 'unuka', 'unuče');
    case 'CCC': return by(G, 'praunuk', 'praunuka', 'praunuče');
    case 'S': return by(G, 'suprug / partner', 'supruga / partnerka', 'partner');
    case 'PC': return by(G, 'brat', 'sestra', 'brat ili sestra');
    case 'PCC': return g(2) === 'f'
      ? by(G, 'sestrić', 'sestričina', 'sestrino dete')
      : by(G, 'bratanac', 'bratanica', 'bratovo dete');
    case 'PPC': return uncle(3);
    case 'PPCC': {
      const of = { stric: 'strica', ujak: 'ujaka', tetka: 'tetke' }[uncle(3)];
      return by(G, 'brat', 'sestra', 'brat ili sestra') + (of ? ` od ${of}` : ' iz bliže rodbine');
    }
    case 'PPCS': return g(3) === 'f' ? by(G, 'teča', 'tetkina partnerka', 'tetkin partner')
      : by(G, 'partner', by(g(1), 'strina', 'ujna', 'ujna ili strina'), 'partner');
    case 'PS': return by(G, 'očuh', 'maćeha', 'partner roditelja');
    case 'PSC': return 'dete partnera roditelja';
    case 'SC': return by(G, 'pastorak', 'pastorka', 'partnerovo dete');
    case 'CS': return by(G, 'zet', 'snaja', 'partner deteta');
    case 'PCS': return by(G, 'zet', 'snaja', 'partner brata ili sestre');
    case 'CSP': return by(G, 'prijatelj', 'prija', 'prijatelji');
    case 'SP': return g(1) === 'm' ? by(G, 'svekar', 'svekrva', 'partnerov roditelj')
      : g(1) === 'f' ? by(G, 'tast', 'tašta', 'partnerkin roditelj') : 'partnerov roditelj';
    case 'SPC': return g(1) === 'm' ? by(G, 'dever', 'zaova', 'partnerov brat ili sestra')
      : g(1) === 'f' ? by(G, 'šurak', 'svastika', 'partnerkin brat ili sestra') : 'partnerov brat ili sestra';
  }
  if (/^P+$/.test(steps)) return by(G, 'predak', 'pretkinja', 'predak');
  if (/^C+$/.test(steps)) return 'potomak';
  return 'rodbina';
}

export const SIDE = { own: 0, father: 1, mother: 2 };

// Kojoj grani osoba pripada, gledano od korena: očevoj, majčinoj ili tvojoj.
export function sideOf(path, byId) {
  if (!path || path.steps[0] !== 'P' || path.steps === 'PC' || /^PC/.test(path.steps)) return SIDE.own;
  return byId.get(path.ids[1])?.gender === 'f' ? SIDE.mother : SIDE.father;
}
