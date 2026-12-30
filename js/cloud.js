// Čuvanje na nalogu (Supabase). Pravila pristupa su u supabase/schema.sql.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

export const configured = !!(SUPABASE_URL && SUPABASE_KEY);
let sb, uid;
let last = null; // poslednja sačuvana verzija: { id, version, people: Map(id → JSON) }

// Gost (link za sećanje) nikad ne koristi prijavu sačuvanu u ovom pregledaču.
export async function client({ guest = false } = {}) {
  if (sb) return sb;
  await new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/supabase-2.121.0.js', import.meta.url);
    s.onload = ok; s.onerror = () => { s.remove(); no(new Error('supabase-js')); };
    document.head.append(s);
  });
  sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, guest
    ? { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } } : {});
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
  const r = { person_id: p.personId, question: p.question, body: p.text, created: p.created };
  // Sećanje se menja samo ako je ovde dirano, da se ne izgubi ono koje je u međuvremenu stiglo preko linka.
  if (!prev || (p.memoryPath ?? null) !== (prev.memoryPath ?? null)) r.audio_path = p.memoryPath ?? null;
  // Nove kolone se šalju samo kad trebaju, pa zvuk i tekst rade i pre nadogradnje baze.
  if (p.photoPath || prev?.photoPath) r.photo_path = p.photoPath ?? null;
  if ('audio_path' in r && (p.memoryType === 'video' || prev?.memoryType === 'video')) r.media_type = p.memoryType;
  return r;
}

export async function loadPages() {
  const rows = await all(() => sb.from('stories').select('*').order('created').order('id'));
  return rows.map(fromRow);
}
const fromRow = r => ({
  id: r.id, personId: r.person_id, question: r.question, text: r.body, created: r.created,
  photoPath: r.photo_path ?? null, memoryPath: r.audio_path, memoryType: r.audio_path ? r.media_type ?? 'audio' : null,
});

const bucket = () => sb.storage.from('audio');
// Fajl bez strane je samo višak u prostoru, pa neuspelo brisanje ne prekida rad.
const drop = async paths => { if (paths.length) { const { error } = await bucket().remove(paths); if (error) console.warn(error); } };
const pathsOf = p => Object.values(KINDS).map(k => p[k]).filter(Boolean);

// Šalje nove fajlove i vraća stranu sa putanjama umesto sadržaja. `sent` pamti šta je poslato.
async function upload(p, sent) {
  const out = { ...p };
  for (const [kind, key] of Object.entries(KINDS)) {
    if (p[kind]) {
      out[key] = await send(p[kind], sent);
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
      let q = sb.from('stories').update(toRow(saved, prev)).eq('tree_id', last.id).eq('id', p.id);
      const adding = saved.memoryPath && !prev.memoryPath;
      if (adding) q = q.is('audio_path', null); // ne prepisuj sećanje koje je upravo stiglo preko linka
      const rows = ok(await q.select('*'));
      if (!rows.length) throw new Error(adding ? 'memory_arrived' : 'page_gone');
      const now = fromRow(rows[0]);
      await drop(pathsOf(prev).filter(x => !pathsOf(now).includes(x)));
      await followLink(now, prev);
      return now;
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

/* Linkovi za sećanje */
let links = [];
const DAYS = 30;
const missing = e => ['PGRST205', '42P01'].includes(e.cause?.code); // baza još nema tabelu za linkove

// Vraća iskorišćene linkove: { pageId, used } da bi se videlo šta je novo stiglo.
export async function loadLinks() {
  try { links = await all(() => sb.from('links').select('*').order('token')); }
  catch (e) { if (!missing(e)) throw e; links = []; }
  return links.filter(l => l.used_at).map(l => ({ pageId: l.story_id, used: Date.parse(l.used_at) }));
}
export function linkOf(p) {
  const l = links.find(x => x.story_id === p.id && !x.used_at && Date.parse(x.expires_at) > Date.now());
  return l && { url: new URL(`../secanje.html#${l.token}`, import.meta.url).href, until: new Date(l.expires_at) };
}
const linkPhoto = async p => (p.photoPath ? ok(await bucket().createSignedUrl(p.photoPath, DAYS * 86400)).signedUrl : null);

export async function createLink(p) {
  try {
    await cancelLink(p);
    const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18)))).replaceAll('+', '-').replaceAll('/', '_');
    links.push(...ok(await sb.from('links').insert({ token, tree_id: last.id, story_id: p.id, photo_url: await linkPhoto(p) }).select('*')));
  } catch (e) { throw missing(e) ? new Error('needs_upgrade') : e; }
}
export async function cancelLink(p) {
  ok(await sb.from('links').delete().eq('tree_id', last.id).eq('story_id', p.id));
  links = links.filter(l => l.story_id !== p.id);
}
// Posle izmene strane: nova slika ide i na link, a link se gasi ako je sećanje već tu.
async function followLink(p, prev) {
  if (!linkOf(p)) return;
  try {
    if (p.memoryPath) await cancelLink(p);
    else if (p.photoPath !== prev.photoPath) ok(await sb.from('links').update({ photo_url: await linkPhoto(p) }).eq('tree_id', last.id).eq('story_id', p.id).select('token'));
  } catch (e) { console.warn(e); }
}

export const blobOf = async (p, kind) => p[kind] ?? ok(await bucket().download(p[KINDS[kind]]));

// Cele slike osoba: u podacima osobe stoji samo putanja (`full`).
async function send(blob, sent) {
  const path = `${uid}/${crypto.randomUUID()}`;
  ok(await bucket().upload(path, blob, { contentType: blob.type || 'application/octet-stream', upsert: false }));
  sent?.push(path);
  return path;
}
export const savePhoto = blob => send(blob);
export const photoBlob = async path => ok(await bucket().download(path));
export const photoUrl = path => signedUrl(path);
export const dropPhoto = path => drop([path]);

const signed = new Map();
export const urlOf = (p, kind) => signedUrl(p[KINDS[kind]]);
async function signedUrl(path) {
  const hit = signed.get(path);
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
  const old = last ? [...(await loadPages()).flatMap(pathsOf), ...(await loadTree()).people.map(p => p.full).filter(Boolean)] : [];
  const sent = [], rows = [], people = [];
  try {
    for (const p of pages) rows.push({ id: p.id, ...toRow(await upload(p, sent)) });
    // Ovde `full` kod osoba nosi samu sliku, ne putanju.
    for (const p of tree.people) people.push(p.full ? { ...p, full: await send(p.full, sent) } : p);
    await push({ ...tree, people }, rows);
  } catch (e) { await drop(sent); throw e; }
  await drop(old);
}
