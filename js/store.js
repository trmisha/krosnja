// Sve čitanje i pisanje podataka ide kroz ovaj modul:
// na nalog (cloud.js) kada je Supabase podešen, inače u pregledač (local.js).
import * as local from './local.js';
import * as cloud from './cloud.js';
import { cleanDate } from './dates.js';

export const online = cloud.configured;
const db = online ? cloud : local;

export const { loadTree, saveTree, loadPages, savePage, deletePage, forgetPages, movePages, access, urlOf, savePhoto, photoUrl, photoBlob, dropPhoto, loadLinks, linkOf, createLink, cancelLink } = db;

export const { createFamily, pickTree, inviteFor, createInvite, cancelInvite, refreshMembers, setRole, removeMember, readInvite, acceptInvite } = cloud;

// Krošnja napravljena u ovom pregledaču pre prijave. Lokalna kopija ostaje netaknuta.
export const localTree = () => local.loadTree().catch(() => undefined);
export async function moveLocalToAccount() {
  const tree = await local.loadTree(), people = [];
  for (const p of tree.people) people.push(p.full ? { ...p, full: await local.photoBlob(p.full) } : p);
  await cloud.replaceAll({ ...tree, people }, (await local.loadPages()).map(p => ({ ...p, id: crypto.randomUUID() })));
}

// Kopija: oznaka, dužina opisa, opis (JSON), pa redom sve slike i snimci.
// Tako i albumi sa mnogo videa staju u jedan fajl bez učitavanja svega u memoriju.
const MAGIC = 'KROSNJA2';
const KINDS = ['photo', 'memory'];

export async function exportAll() {
  const tree = await db.loadTree(), files = [], pages = [];
  let offset = 0;
  const add = b => { files.push(b); offset += b.size; return { offset: offset - b.size, size: b.size, type: b.type }; };
  const people = [];
  for (const p of tree.people) people.push(p.full ? { ...p, full: add(await db.photoBlob(p.full)) } : p);
  for (const p of await db.loadPages()) {
    const out = { personId: p.personId, tagged: p.tagged, date: p.date, question: p.question, text: p.text, created: p.created, authorPerson: p.authorPerson, memoryType: p.memoryType };
    for (const kind of KINDS) {
      if (!p[kind] && !p[`${kind}Path`]) continue;
      out[kind] = add(await db.blobOf(p, kind));
    }
    pages.push(out);
  }
  const head = new TextEncoder().encode(JSON.stringify({ app: 'krosnja', version: 2, tree: { ...tree, people }, pages }));
  return new Blob([MAGIC, String(head.length).padStart(12, '0'), head, ...files], { type: 'application/octet-stream' });
}

function dataUrlToBlob(url) {
  const m = /^data:([^,]*?)(;base64)?,(.*)$/s.exec(url);
  if (!m || !m[2]) throw new Error('audio');
  const bin = atob(m[3]);
  return new Blob([Uint8Array.from(bin, c => c.charCodeAt(0))], { type: m[1] });
}

const str = v => (typeof v === 'string' ? v : '');

// Fajl se proverava u celosti pre nego što bilo šta zameni postojeće podatke.
export async function importAll(file) {
  if (db.access().role !== 'owner') throw new Error('owner_only');
  const v2 = await file.slice(0, 8).text() === MAGIC;
  const start = v2 ? 20 + Number(await file.slice(8, 20).text()) : 0;
  if (Number.isNaN(start)) throw new Error('format');
  const d = JSON.parse(await (v2 ? file.slice(20, start) : file).text());
  if (d?.app !== 'krosnja' || d.version !== (v2 ? 2 : 1) || !Array.isArray(d.tree?.people)) throw new Error('format');
  const ids = new Set(d.tree.people.map(p => p.id));
  if (!ids.has(d.tree.meId)) throw new Error('format');
  const refs = a => (Array.isArray(a) ? a.filter(x => ids.has(x)) : []);
  const cut = f => {
    if (!f) return null;
    if (!(f.offset >= 0 && f.size >= 0 && start + f.offset + f.size <= file.size)) throw new Error('format');
    return file.slice(start + f.offset, start + f.offset + f.size, str(f.type));
  };
  const people = d.tree.people.map(p => ({
    id: str(p.id), first: str(p.first), last: str(p.last), gender: ['m', 'f'].includes(p.gender) ? p.gender : '',
    birth: str(p.birth), death: str(p.death), deceased: !!p.deceased, place: str(p.place),
    photo: str(p.photo).startsWith('data:image/') ? p.photo : '',
    full: (v2 && cut(p.full)) || '',
    crop: [p.crop?.x, p.crop?.y, p.crop?.k].every(Number.isFinite) ? { x: p.crop.x, y: p.crop.y, k: p.crop.k } : null,
    parents: refs(p.parents), partners: refs(p.partners),
  }));
  const pages = (d.pages ?? d.stories ?? []).filter(p => ids.has(p.personId)).map(p => {
    const memory = v2 ? cut(p.memory) : p.audio ? dataUrlToBlob(p.audio) : null;
    return {
      id: crypto.randomUUID(), personId: p.personId, author: null,
      tagged: [...new Set(refs(p.tagged))].filter(x => x !== p.personId),
      date: cleanDate(str(p.date)),
      authorPerson: ids.has(p.authorPerson) ? p.authorPerson : null, question: str(p.question), text: str(p.text),
      created: Number(p.created) || Date.now(), photo: v2 ? cut(p.photo) : null,
      memory, memoryType: memory ? (p.memoryType === 'video' ? 'video' : 'audio') : null,
    };
  });
  const tree = { name: str(d.tree.name), meId: d.tree.meId, people };
  await db.replaceAll(tree, pages);
}
