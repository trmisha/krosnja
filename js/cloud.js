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
async function push(tree, stories = null) {
  const id = last?.id ?? crypto.randomUUID(), before = last?.people ?? new Map();
  const rows = tree.people.map(row), now = new Set(tree.people.map(p => p.id));
  const version = ok(await sb.rpc('save_tree', {
    p_tree: id, p_name: tree.name, p_me: tree.meId, p_version: last?.version ?? 0,
    p_people: rows.filter(r => before.get(r.id) !== JSON.stringify(r)),
    p_delete: [...before.keys()].filter(x => !now.has(x)), p_stories: stories,
  }));
  remember(id, version, tree.people);
}
export const saveTree = tree => push(tree);

const toRow = s => ({ id: s.id, person_id: s.personId, question: s.question, body: s.text, audio_path: s.audioPath ?? null, created: s.created });

export async function loadStories() {
  const rows = await all(() => sb.from('stories').select('id,person_id,question,body,audio_path,created').order('created').order('id'));
  return rows.map(r => ({ id: r.id, personId: r.person_id, question: r.question, text: r.body, audioPath: r.audio_path, created: r.created }));
}

const bucket = () => sb.storage.from('audio');
// Snimak bez uspomene je samo višak u prostoru, pa neuspelo brisanje ne prekida rad.
const drop = async paths => { if (paths.length) { const { error } = await bucket().remove(paths); if (error) console.warn(error); } };

async function upload(s) {
  const { audio, ...rest } = s;
  if (!audio) return { ...rest, audioPath: null };
  const path = `${uid}/${s.id}`;
  ok(await bucket().upload(path, audio, { contentType: audio.type || 'audio/webm', upsert: false }));
  return { ...rest, audioPath: path };
}

export async function saveStory(s) {
  const saved = await upload({ ...s, id: crypto.randomUUID() });
  try { ok(await sb.from('stories').insert({ tree_id: last.id, ...toRow(saved) })); }
  catch (e) { if (saved.audioPath) await drop([saved.audioPath]); throw e; }
  return saved;
}
export async function deleteStory(s) {
  ok(await sb.from('stories').delete().eq('tree_id', last.id).eq('id', s.id));
  if (s.audioPath) await drop([s.audioPath]);
}
export const audioBlob = async s => s.audio ?? ok(await bucket().download(s.audioPath));
export const audioUrl = async s => ok(await bucket().createSignedUrl(s.audioPath, 3600)).signedUrl;

// Snimci se šalju prvi, pa se cela krošnja menja u jednoj transakciji. Ako nešto zapne, staro ostaje.
export async function replaceAll(tree, stories) {
  const old = last ? (await loadStories()).map(s => s.audioPath).filter(Boolean) : [], fresh = [];
  try {
    for (const s of stories) fresh.push(await upload({ ...s, id: crypto.randomUUID() }));
    await push(tree, fresh.map(toRow));
  } catch (e) { await drop(fresh.map(s => s.audioPath).filter(Boolean)); throw e; }
  await drop(old);
}
