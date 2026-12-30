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
export const loadStories = () => run(['stories'], 'readonly', t => t.objectStore('stories').getAll());
export const saveStory = async s => { await run(['stories'], 'readwrite', t => t.objectStore('stories').put(s)); return s; };
export const deleteStory = s => run(['stories'], 'readwrite', t => t.objectStore('stories').delete(s.id));
export const audioBlob = async s => s.audio;
export const audioUrl = async s => URL.createObjectURL(s.audio);
export const replaceAll = (tree, stories) => run(['kv', 'stories'], 'readwrite', t => {
  t.objectStore('kv').put(tree, 'tree');
  const os = t.objectStore('stories');
  os.clear();
  stories.forEach(s => os.put(s));
});
