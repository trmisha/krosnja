// Sve čitanje i pisanje podataka ide kroz ovaj modul:
// na nalog (cloud.js) kada je Supabase podešen, inače u pregledač (local.js).
import * as local from './local.js';
import * as cloud from './cloud.js';

export const online = cloud.configured;
const db = online ? cloud : local;

export const { loadTree, saveTree, loadStories, saveStory, deleteStory, audioUrl } = db;

// Krošnja napravljena u ovom pregledaču pre prijave. Lokalna kopija ostaje netaknuta.
export const localTree = () => local.loadTree().catch(() => undefined);
export async function moveLocalToAccount() {
  await cloud.replaceAll(await local.loadTree(), await local.loadStories());
}

const toDataUrl = blob => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result);
  r.onerror = () => no(r.error);
  r.readAsDataURL(blob);
});

export async function exportAll() {
  const tree = await db.loadTree();
  const stories = await Promise.all((await db.loadStories()).map(async s => (
    { id: s.id, personId: s.personId, question: s.question, text: s.text, created: s.created,
      audio: s.audio || s.audioPath ? await toDataUrl(await db.audioBlob(s)) : null }
  )));
  return new Blob([JSON.stringify({ app: 'krosnja', version: 1, tree, stories })], { type: 'application/json' });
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
  const d = JSON.parse(await file.text());
  if (d?.app !== 'krosnja' || d.version !== 1 || !Array.isArray(d.tree?.people)) throw new Error('format');
  const ids = new Set(d.tree.people.map(p => p.id));
  if (!ids.has(d.tree.meId)) throw new Error('format');
  const refs = a => (Array.isArray(a) ? a.filter(x => ids.has(x)) : []);
  const people = d.tree.people.map(p => ({
    id: str(p.id), first: str(p.first), last: str(p.last), gender: ['m', 'f'].includes(p.gender) ? p.gender : '',
    birth: str(p.birth), death: str(p.death), deceased: !!p.deceased, place: str(p.place),
    photo: str(p.photo).startsWith('data:image/') ? p.photo : '',
    parents: refs(p.parents), partners: refs(p.partners),
  }));
  const stories = (d.stories ?? []).filter(s => ids.has(s.personId)).map(s => ({
    id: crypto.randomUUID(), personId: s.personId, question: str(s.question), text: str(s.text),
    created: Number(s.created) || Date.now(), audio: s.audio ? dataUrlToBlob(s.audio) : null,
  }));
  const tree = { name: str(d.tree.name), meId: d.tree.meId, people };
  await db.replaceAll(tree, stories);
}
