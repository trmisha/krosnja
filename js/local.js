// Čuvanje u ovom pregledaču (IndexedDB). Koristi se dok Supabase nije podešen
// i kao izvor kada se postojeća krošnja prebacuje na nalog.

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
// Uspomene snimljene pre albuma imale su samo polje `audio`.
const page = ({ audio, ...s }) => ({ photo: null, memory: audio ?? null, memoryType: audio ? 'audio' : null, ...s });
export const loadPages = async () => (await run(['stories'], 'readonly', t => t.objectStore('stories').getAll())).map(page);
export const savePage = async p => { await run(['stories'], 'readwrite', t => t.objectStore('stories').put(p)); return p; };
export const deletePage = p => run(['stories'], 'readwrite', t => t.objectStore('stories').delete(p.id));
export const blobOf = async (p, kind) => p[kind];
export const urlOf = async (p, kind) => URL.createObjectURL(p[kind]);
// Linkovi za sećanje postoje samo uz nalog.
export const loadLinks = async () => [];
export const linkOf = () => null;
export const createLink = async () => {};
export const cancelLink = async () => {};
export const replaceAll = (tree, pages) => run(['kv', 'stories'], 'readwrite', t => {
  t.objectStore('kv').put(tree, 'tree');
  const os = t.objectStore('stories');
  os.clear();
  pages.forEach(p => os.put(p));
});
