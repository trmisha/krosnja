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
// last: { id, version, folder, me, people }, gde je `me` osoba vlasnika, a `folder` mesto za fajlove ove krošnje.
const remember = (t, people) => { last = { ...t, people: new Map(people.map((p, i) => [p.id, JSON.stringify(row(p, i))])) }; };
const folder = () => last?.folder ?? uid;

/* Pristup */
let mine = { role: 'owner', person: null, trees: [], members: [] };
const PICK = () => `krosnja-izbor-${uid}`;
export const access = () => ({ ...mine, uid, ownerPerson: last?.me, treeId: last?.id });
export const pickTree = id => localStorage.setItem(PICK(), id);

async function membersOf(treeId) {
  try { return ok(await sb.from('members').select('*').eq('tree_id', treeId).order('joined_at')); }
  catch (e) { if (missing(e)) return []; throw e; } // baza još nema članove
}

export async function loadTree() {
  const trees = ok(await sb.from('trees').select('*').order('id'));
  const pick = localStorage.getItem(PICK());
  const t = trees.find(x => x.id === pick) ?? trees.find(x => x.owner === uid) ?? trees[0];
  if (!t) { last = null; mine = { role: 'owner', person: null, trees: [], members: [] }; return undefined; }
  const [rows, members] = await Promise.all([
    all(() => sb.from('people').select('data').eq('tree_id', t.id).order('pos').order('id')), membersOf(t.id)]);
  const people = rows.map(r => r.data), own = t.owner === uid, seat = members.find(m => m.user_id === uid);
  // Pre nadogradnje baze svi fajlovi su u folderu vlasnika.
  remember({ id: t.id, version: t.version, folder: t.folder ?? t.owner, many: !!t.folder, me: t.me_id }, people);
  // Član vidi krošnju iz svog ugla: on je „ti“.
  const me = !own && people.some(p => p.id === seat?.person_id) ? seat.person_id : t.me_id;
  mine = {
    role: own ? 'owner' : seat?.role ?? 'member', person: own ? t.me_id : seat?.person_id ?? null,
    trees: trees.map(x => ({ id: x.id, name: x.name })), members: own ? members : [],
  };
  return { name: t.name, meId: me, people };
}

// Folder nove krošnje dodeljuje baza.
async function placeOf(id) {
  const [t] = ok(await sb.from('trees').select('*').eq('id', id));
  return { folder: t.folder ?? t.owner, many: !!t.folder };
}

// Šalju se samo osobe koje su se promenile.
async function push(tree, pages = null) {
  const id = last?.id ?? crypto.randomUUID(), before = last?.people ?? new Map();
  // Kod izmene stabla `meId` je onaj ko gleda, a u bazi ostaje osoba vlasnika.
  const me = pages || !last ? tree.meId : last.me;
  const rows = tree.people.map(row), now = new Set(tree.people.map(p => p.id));
  const version = ok(await sb.rpc('save_tree', {
    p_tree: id, p_name: tree.name, p_me: me, p_version: last?.version ?? 0,
    p_people: rows.filter(r => before.get(r.id) !== JSON.stringify(r)),
    p_delete: [...before.keys()].filter(x => !now.has(x)), p_stories: pages,
  }));
  const place = last ?? await placeOf(id);
  remember({ id, version, folder: place.folder, many: place.many, me }, tree.people);
  if (mine.trees.some(t => t.id === id)) mine = { ...mine, trees: mine.trees.map(t => (t.id === id ? { id, name: tree.name } : t)) };
  else mine = { ...mine, person: me, trees: [...mine.trees, { id, name: tree.name }] };
}
export const saveTree = tree => push(tree);

// Strana albuma: slika (photo), tekst i sećanje (memory, audio ili video).
const KINDS = { photo: 'photoPath', memory: 'memoryPath' };

function toRow(p, prev) {
  const r = { question: p.question, body: p.text };
  if (!prev) Object.assign(r, { person_id: p.personId, created: p.created });
  // kind traži samo baza na kojoj još nije pokrenut najnoviji schema.sql.
  if (!prev && p.authorPerson) Object.assign(r, { author_person: p.authorPerson, ...(p.author && { author: p.author, kind: 'about' }) });
  // Sećanje se menja samo ako je ovde dirano, da se ne izgubi ono koje je u međuvremenu stiglo preko linka.
  if (!prev || (p.memoryPath ?? null) !== (prev.memoryPath ?? null)) r.audio_path = p.memoryPath ?? null;
  // Nove kolone se šalju samo kad trebaju, pa zvuk i tekst rade i pre nadogradnje baze.
  if (p.photoPath || prev?.photoPath) r.photo_path = p.photoPath ?? null;
  if ('audio_path' in r && (p.memoryType === 'video' || prev?.memoryType === 'video')) r.media_type = p.memoryType;
  if (p.tagged?.length || prev?.tagged?.length) r.tagged = p.tagged;
  if (p.date || prev?.date) r.happened = p.date;
  return r;
}

export async function loadPages() {
  if (!last) return [];
  const rows = await all(() => sb.from('stories').select('*').eq('tree_id', last.id).order('created').order('id'));
  return rows.map(fromRow);
}
const fromRow = r => ({
  id: r.id, author: r.author ?? null, authorPerson: r.author_person ?? null,
  personId: r.person_id, tagged: r.tagged ?? [], date: r.happened ?? '', question: r.question, text: r.body, created: r.created,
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
  const rows = ok(await sb.from('stories').delete().eq('tree_id', last.id).eq('id', p.id).select('id'));
  if (!rows.length) throw new Error('page_gone');
  await drop(pathsOf(p));
}
// Strane obrisane zajedno sa osobom: baza ih briše sama, ovde se sklanjaju fajlovi. Strana na kojoj je
// u međuvremenu neko označen ostaje u bazi, pa ostaju i njeni fajlovi.
export async function forgetPages(pages) {
  const left = new Set((await loadPages()).map(p => p.id));
  await drop(pages.filter(p => !left.has(p.id)).flatMap(pathsOf));
}
export const movePages = async () => {}; // strane sa označenima baza sama prebacuje


/* Linkovi za sećanje */
let links = [];
const DAYS = 30;
const missing = e => ['PGRST205', '42P01'].includes(e.cause?.code); // baza još nema tabelu za linkove

// Vraća iskorišćene linkove: { pageId, used } da bi se videlo šta je novo stiglo.
export async function loadLinks() {
  if (!last || mine.role !== 'owner') return (links = []);
  try { links = await all(() => sb.from('links').select('*').eq('tree_id', last.id).order('token')); }
  catch (e) { if (!missing(e)) throw e; links = []; }
  return links.filter(l => l.used_at).map(l => ({ pageId: l.story_id, used: Date.parse(l.used_at) }));
}
export function linkOf(p) {
  const l = links.find(x => x.story_id === p.id && !x.used_at && Date.parse(x.expires_at) > Date.now());
  return l && { url: new URL(`../secanje.html#${l.token}`, import.meta.url).href, until: new Date(l.expires_at) };
}
const linkPhoto = async p => (p.photoPath ? ok(await bucket().createSignedUrl(p.photoPath, DAYS * 86400)).signedUrl : null);

const newToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18)))).replaceAll('+', '-').replaceAll('/', '_');
export async function createLink(p) {
  try {
    await cancelLink(p);
    links.push(...ok(await sb.from('links').insert({ token: newToken(), tree_id: last.id, story_id: p.id, photo_url: await linkPhoto(p) }).select('*')));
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

/* Pozivnice i članovi (samo vlasnik) */
export async function inviteFor(personId) {
  let rows;
  try { rows = ok(await sb.from('invites').select('*').eq('tree_id', last.id).eq('person_id', personId)); }
  catch (e) { throw missing(e) ? new Error('needs_upgrade') : e; }
  const i = rows.find(x => !x.used_at && Date.parse(x.expires_at) > Date.now());
  return i && { role: i.role, until: new Date(i.expires_at), url: new URL(`../#pozivnica=${i.token}`, import.meta.url).href };
}
export async function createInvite(personId, role) {
  await cancelInvite(personId);
  ok(await sb.from('invites').insert({ token: newToken(), tree_id: last.id, person_id: personId, role }));
}
export async function cancelInvite(personId) {
  ok(await sb.from('invites').delete().eq('tree_id', last.id).eq('person_id', personId));
}
export async function refreshMembers() { mine = { ...mine, members: await membersOf(last.id) }; }
export async function setRole(userId, role) {
  ok(await sb.from('members').update({ role }).eq('tree_id', last.id).eq('user_id', userId));
  await refreshMembers();
}
export async function removeMember(userId) {
  ok(await sb.from('members').delete().eq('tree_id', last.id).eq('user_id', userId));
  if (userId !== uid) await refreshMembers();
}
export async function readInvite(token) { return ok(await (await client()).rpc('get_invite', { p_token: token })); }
export async function acceptInvite(token) { pickTree(ok(await sb.rpc('accept_invite', { p_token: token }))); }

// Cele slike osoba: u podacima osobe stoji samo putanja (`full`).
async function send(blob, sent) {
  const path = `${folder()}/${crypto.randomUUID()}`;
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
  if (pages.some(p => p.tagged?.length || p.date)) {
    const { error } = await sb.from('stories').select('tagged,happened').limit(1);
    if (error) throw error.code === '42703' ? new Error('needs_upgrade') : new Error(error.message);
  }
  const old = last ? [...(await loadPages()).flatMap(pathsOf), ...(await loadTree()).people.map(p => p.full).filter(Boolean)] : [];
  const sent = [], rows = [], people = [], fresh = !last;
  try {
    // Nova krošnja mora prva da nastane, da bi dobila svoj folder.
    if (fresh) await push({ ...tree, people: tree.people.map(p => ({ ...p, full: '' })) });
    for (const p of pages) rows.push({ id: p.id, ...toRow(await upload({ ...p, author: null }, sent)) });
    // Ovde `full` kod osoba nosi samu sliku, ne putanju.
    for (const p of tree.people) people.push(p.full ? { ...p, full: await send(p.full, sent) } : p);
    await push({ ...tree, people }, rows);
  } catch (e) {
    await drop(sent);
    if (fresh && last) { await discard(last.id); last = null; mine = { ...mine, trees: [] }; }
    throw e;
  }
  await drop(old);
}
const discard = async id => { const { error } = await sb.from('trees').delete().eq('id', id); if (error) console.warn(error); };

// Nova porodica od izabranih osoba. Postojeća krošnja se ne dira, fajlovi se kopiraju u folder nove.
export async function createFamily({ name, meId, people, pages }) {
  if (!last?.many) throw new Error('needs_upgrade');
  const id = crypto.randomUUID(), sent = [];
  const save = (version, rows, stories) => sb.rpc('save_tree', { p_tree: id, p_name: name, p_me: meId, p_version: version, p_people: rows, p_delete: [], p_stories: stories });
  const first = people.map((p, i) => row({ ...p, full: '' }, i));
  ok(await save(0, first, null));
  try {
    const { folder: to } = await placeOf(id), copies = new Map();
    const files = [...people.map(p => p.full), ...pages.flatMap(pathsOf)].filter(Boolean);
    for (let i = 0; i < files.length; i += 4) {
      await Promise.all(files.slice(i, i + 4).map(async from => {
        const path = `${to}/${crypto.randomUUID()}`;
        ok(await bucket().copy(from, path));
        sent.push(path); copies.set(from, path);
      }));
    }
    const move = path => (path ? copies.get(path) : null);
    const stories = pages.map(p => ({ id: crypto.randomUUID(), ...toRow({ ...p, author: null, photoPath: move(p.photoPath), memoryPath: move(p.memoryPath) }) }));
    ok(await save(1, people.map((p, i) => row({ ...p, full: move(p.full) ?? '' }, i)).filter(r => r.data.full), stories));
  } catch (e) { await drop(sent); await discard(id); throw e; }
  pickTree(id);
}
