// Sve čitanje i pisanje podataka ide kroz ovaj modul.
// Kada uvedemo nalog i bazu u oblaku, menja se samo ovaj fajl.

const DB = 'krosnja';
let dbp;

function open() {
  dbp ??= new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('kv');
      r.result.createObjectStore('stories', { keyPath: 'id' });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  return dbp;
}

async function run(stores, mode, fn) {
  const db = await open();
  return new Promise((ok, no) => {
    const t = db.transaction(stores, mode);
    const req = fn(t);
    t.oncomplete = () => ok(req?.result);
    t.onerror = t.onabort = () => no(t.error);
  });
}

export const loadTree = () => run(['kv'], 'readonly', t => t.objectStore('kv').get('tree'));
export const saveTree = tree => run(['kv'], 'readwrite', t => t.objectStore('kv').put(tree, 'tree'));
export const loadStories = () => run(['stories'], 'readonly', t => t.objectStore('stories').getAll());
export const saveStory = s => run(['stories'], 'readwrite', t => t.objectStore('stories').put(s));
export const deleteStory = id => run(['stories'], 'readwrite', t => t.objectStore('stories').delete(id));

const toDataUrl = blob => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result);
  r.onerror = () => no(r.error);
  r.readAsDataURL(blob);
});

export async function exportAll() {
  const tree = await loadTree();
  const stories = await Promise.all((await loadStories()).map(async s => (
    { ...s, audio: s.audio ? await toDataUrl(s.audio) : null }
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
    id: str(s.id), personId: s.personId, question: str(s.question), text: str(s.text),
    created: Number(s.created) || Date.now(), audio: s.audio ? dataUrlToBlob(s.audio) : null,
  }));
  const tree = { name: str(d.tree.name), meId: d.tree.meId, people };
  await run(['kv', 'stories'], 'readwrite', t => {
    t.objectStore('kv').put(tree, 'tree');
    const os = t.objectStore('stories');
    os.clear();
    stories.forEach(s => os.put(s));
  });
}
