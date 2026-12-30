// Čuvanje na nalogu (Supabase). Pravila pristupa su u supabase/schema.sql.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

export const configured = !!(SUPABASE_URL && SUPABASE_KEY);
let sb, uid;
let last = null; // poslednja sačuvana verzija: { id, version, people: Map(id → JSON) }

export async function client() {
  if (sb) return sb;
  await new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/supabase-2.121.0.js', import.meta.url);
    s.onload = ok; s.onerror = () => { s.remove(); no(new Error('supabase-js')); };
    document.head.append(s);
  });
  sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  return sb;
}
export const setUser = id => { uid = id; };

const ok = ({ data, error }) => { if (error) throw Object.assign(new Error(error.message), { cause: error }); return data; };

// Supabase vraća najviše 1000 redova odjednom.
async function all(query) {
  const out = [];
  for (;;) {
    const part = ok(await query().range(out.length, out.length + 999));
    out.push(...part);
    if (part.length < 1000) return out;
  }
}

const row = (p, pos) => ({ id: p.id, pos, data: p });
const remember = (id, version, people) => { last = { id, version, people: new Map(people.map((p, i) => [p.id, JSON.stringify(row(p, i))])) }; };

export async function loadTree() {
  const t = ok(await sb.from('trees').select('id,name,me_id,version').eq('owner', uid).maybeSingle());
  if (!t) { last = null; return undefined; }
  const people = (await all(() => sb.from('people').select('data').eq('tree_id', t.id).order('pos').order('id'))).map(r => r.data);
  remember(t.id, t.version, people);
  return { name: t.name, meId: t.me_id, people };
}

// Šalju se samo osobe koje su se promenile.
async function push(tree, pages = null) {
  const id = last?.id ?? crypto.randomUUID(), before = last?.people ?? new Map();
  const rows = tree.people.map(row), now = new Set(tree.people.map(p => p.id));
  const version = ok(await sb.rpc('save_tree', {
    p_tree: id, p_name: tree.name, p_me: tree.meId, p_version: last?.version ?? 0,
    p_people: rows.filter(r => before.get(r.id) !== JSON.stringify(r)),
    p_delete: [...before.keys()].filter(x => !now.has(x)), p_stories: pages,
  }));
  remember(id, version, tree.people);
}
export const saveTree = tree => push(tree);

// Strana albuma: slika (photo), tekst i sećanje (memory, audio ili video).
const KINDS = { photo: 'photoPath', memory: 'memoryPath' };

function toRow(p, prev) {
  const r = { person_id: p.personId, question: p.question, body: p.text, audio_path: p.memoryPath ?? null, created: p.created };
  // Nove kolone se šalju samo kad trebaju, pa zvuk i tekst rade i pre nadogradnje baze.
  if (p.photoPath || prev?.photoPath) r.photo_path = p.photoPath ?? null;
  if (p.memoryType === 'video' || prev?.memoryType === 'video') r.media_type = p.memoryType;
  return r;
}

export async function loadPages() {
  const rows = await all(() => sb.from('stories').select('*').order('created').order('id'));
  return rows.map(r => ({
    id: r.id, personId: r.person_id, question: r.question, text: r.body, created: r.created,
    photoPath: r.photo_path ?? null, memoryPath: r.audio_path, memoryType: r.audio_path ? r.media_type ?? 'audio' : null,
  }));
}

const bucket = () => sb.storage.from('audio');
// Fajl bez strane je samo višak u prostoru, pa neuspelo brisanje ne prekida rad.
const drop = async paths => { if (paths.length) { const { error } = await bucket().remove(paths); if (error) console.warn(error); } };
const pathsOf = p => Object.values(KINDS).map(k => p[k]).filter(Boolean);

// Šalje nove fajlove i vraća stranu sa putanjama umesto sadržaja. `sent` pamti šta je poslato.
async function upload(p, sent) {
  const out = { ...p };
  for (const [kind, key] of Object.entries(KINDS)) {
    if (p[kind]) {
      const path = `${uid}/${crypto.randomUUID()}`;
      ok(await bucket().upload(path, p[kind], { contentType: p[kind].type || 'application/octet-stream', upsert: false }));
      sent.push(path); out[key] = path;
    }
    delete out[kind];
  }
  return out;
}

export async function savePage(p, prev) {
  const sent = [];
  try {
    const saved = await upload(p, sent);
    if (prev) {
      const rows = ok(await sb.from('stories').update(toRow(saved, prev)).eq('tree_id', last.id).eq('id', p.id).select('id'));
      if (!rows.length) throw new Error('page_gone');
      await drop(pathsOf(prev).filter(x => !pathsOf(saved).includes(x)));
    } else ok(await sb.from('stories').insert({ tree_id: last.id, id: p.id, ...toRow(saved) }));
    return saved;
  } catch (e) {
    await drop(sent);
    // PGRST204: tabela još nema kolone za album.
    throw e.cause?.code === 'PGRST204' ? new Error('needs_upgrade') : e;
  }
}
export async function deletePage(p) {
  ok(await sb.from('stories').delete().eq('tree_id', last.id).eq('id', p.id));
  await drop(pathsOf(p));
}
export const blobOf = async (p, kind) => p[kind] ?? ok(await bucket().download(p[KINDS[kind]]));

const signed = new Map();
export async function urlOf(p, kind) {
  const path = p[KINDS[kind]], hit = signed.get(path);
  if (hit && hit.until > Date.now()) return hit.url;
  const url = ok(await bucket().createSignedUrl(path, 7200)).signedUrl;
  signed.set(path, { url, until: Date.now() + 5400e3 });
  return url;
}

// Fajlovi se šalju prvi, pa se cela krošnja menja u jednoj transakciji. Ako nešto zapne, staro ostaje.
export async function replaceAll(tree, pages) {
  if (pages.some(p => p.photo || p.memoryType === 'video')) {
    const { error } = await sb.from('stories').select('photo_path').limit(1);
    if (error) throw error.code === '42703' ? new Error('needs_upgrade') : new Error(error.message);
  }
  const old = last ? (await loadPages()).flatMap(pathsOf) : [], sent = [], rows = [];
  try {
    for (const p of pages) rows.push({ id: p.id, ...toRow(await upload(p, sent)) });
    await push(tree, rows);
  } catch (e) { await drop(sent); throw e; }
  await drop(old);
}
