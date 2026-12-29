// Saving: an autosave, three manual slots, and text codes to move a factory between devices.
//
// Storage is IndexedDB, else localStorage, else plain memory (some embedded pages refuse all storage).
// Nothing here throws at boot. Only importCode and slots.load throw, always with a message fit to show the player.
//
// Cost on the main thread is game.serialize() plus one structured clone. IndexedDB takes the object as it is, so there
// is no JSON step for normal saves. Only one save runs at a time: calls made meanwhile collapse into one more save after it.
import { Game } from './sim/game.js';

const DB = 'regolith-works', STORE = 'saves', SAVE_V = 1, MAX_JSON = 300e6;
export const SLOT_COUNT = 3;

const wait = req => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error || new Error('Storage failed')); });

async function openIdb() {
  const idb = globalThis.indexedDB;               // reading this can itself throw in a sandboxed frame
  if (!idb) throw new Error('no IndexedDB');
  const db = await new Promise((ok, no) => {
    const late = setTimeout(() => no(new Error('IndexedDB did not answer')), 3000);
    const req = idb.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => { clearTimeout(late); ok(req.result); };
    req.onerror = req.onblocked = () => { clearTimeout(late); no(req.error || new Error('IndexedDB refused')); };
  });
  // Safari can close the connection behind our back; the next call then reopens it.
  db.onclose = db.onversionchange = () => { try { db.close(); } catch { /* already closed */ } backend = null; };
  const run = (mode, fn) => new Promise((ok, no) => {
    const tx = db.transaction(STORE, mode);
    let out;
    tx.oncomplete = () => ok(out);
    tx.onerror = tx.onabort = () => no(tx.error || new Error('Storage failed'));
    try { wait(fn(tx.objectStore(STORE))).then(v => { out = v; }, () => {}); } catch (e) { no(e); }
  });
  return {
    name: 'indexeddb',
    get: key => run('readonly', s => s.get(key)),
    put: (key, rec, meta) => run('readwrite', s => { s.put(meta, key + ':meta'); return s.put(rec, key); }),
    del: key => run('readwrite', s => { s.delete(key + ':meta'); return s.delete(key); }),
  };
}

function openLocal() {
  const ls = globalThis.localStorage, pre = DB + ':';
  ls.setItem(pre + 'probe', '1'); ls.removeItem(pre + 'probe');
  return {
    name: 'localstorage',
    async get(key) {
      const text = ls.getItem(pre + key);
      return text == null ? undefined : key.endsWith(':meta') ? JSON.parse(text) : JSON.parse(await unpack(text));
    },
    async put(key, rec, meta) {                   // packed, because localStorage stops at about 5 MB
      ls.setItem(pre + key, await pack(JSON.stringify(rec)));
      ls.setItem(pre + key + ':meta', JSON.stringify(meta));
    },
    async del(key) { ls.removeItem(pre + key); ls.removeItem(pre + key + ':meta'); },
  };
}

function openMemory() {
  const map = new Map();
  return {
    name: 'memory',
    async get(key) { return map.get(key); },
    async put(key, rec, meta) { map.set(key, rec); map.set(key + ':meta', meta); },
    async del(key) { map.delete(key); map.delete(key + ':meta'); },
  };
}

let backend = null;
function store() {
  return backend ||= openIdb().catch(() => openLocal()).catch(() => openMemory());
}
// 'indexeddb', 'localstorage' or 'memory'. With 'memory' nothing survives a reload, which is worth telling the player.
export async function storageKind() { return (await store()).name; }

function describe(game) {
  return { savedAt: Date.now(), ticks: game.tickCount || 0, goal: game.goal || 0, launches: game.launches || 0, mode: game.mode || 'normal' };
}
async function write(key, game) {
  const s = await store();
  const meta = describe(game), rec = { ...meta, data: game.serialize() };
  await s.put(key, rec, meta);
  return { ok: true, where: s.name, savedAt: meta.savedAt };
}
function revive(data) {
  if (!data || typeof data !== 'object' || data.v !== SAVE_V) {
    throw new Error(data && data.v > SAVE_V ? 'This save comes from a newer version of the game. Reload the page and try again.' : 'This save is damaged or not from Regolith Works.');
  }
  try { return Game.load(data); } catch (e) {
    throw new Error('This save is damaged and could not be opened.', { cause: e });
  }
}

// --- autosave ---
let running = null, waiting = null, waitingGame = null;

// Resolves to {ok, where, savedAt} or {ok:false, error}. Never rejects.
export function autosave(game) {
  if (!running) return start(game);
  waitingGame = game;
  return waiting ||= running.then(() => { const g = waitingGame; waiting = waitingGame = null; return g ? start(g) : { ok: false, error: 'cancelled' }; });
}
function start(game) {
  const run = write('auto', game).then((r) => { dropExitSave(); return r; }).catch(e => ({ ok: false, error: (e && e.message) || 'Saving failed' }));
  running = run;
  run.then(() => { if (running === run) running = null; });
  return run;
}

// A page that is closing gets no time for IndexedDB, so the parting save goes straight into localStorage, which is
// immediate. It is only a stopgap: the next start uses it if it is the newest, and the next autosave clears it.
const EXIT_KEY = 'regolith-works:exit';
export function saveOnExit(game) {
  try {
    globalThis.localStorage.setItem(EXIT_KEY, JSON.stringify({ ...describe(game), data: game.serialize() }));
    return true;
  } catch { return false; }                              // storage refused, or a factory too big for it
}
function takeExitSave() {
  try { return JSON.parse(globalThis.localStorage.getItem(EXIT_KEY)); } catch { return null; }
}
function dropExitSave() { try { globalThis.localStorage.removeItem(EXIT_KEY); } catch { /* storage refused */ } }

// The last autosave as a Game, or null when there is none or it cannot be read (a copy of an unreadable one is kept
// under the key 'broken' so the next autosave does not destroy it).
export async function loadLatest() {
  let rec;
  const exit = takeExitSave();
  try {
    const s = await store();
    rec = await s.get('auto');
    if (exit && !(rec && rec.savedAt >= exit.savedAt)) {
      try { return revive(exit.data); } catch (e) { console.warn('The parting save could not be opened, using the autosave:', e); dropExitSave(); }
    }
    if (!rec) return null;
    return revive(rec.data);
  } catch (e) {
    console.warn('Autosave could not be opened:', e);
    try { if (rec) await (await store()).put('broken', rec, { savedAt: rec.savedAt }); } catch { /* nothing more to do */ }
    return null;
  }
}

// Forgets the autosave. Manual slots stay.
export async function clearSave() {
  waitingGame = null;
  dropExitSave();
  try { await running; await (await store()).del('auto'); } catch { /* nothing stored, nothing to clear */ }
}

// --- manual slots, numbered 1..3 ---
const slotKey = n => {
  if (!Number.isInteger(n) || n < 1 || n > SLOT_COUNT) throw new Error('There is no such save slot.');
  return 'slot' + n;
};
export const slots = {
  // -> [{slot, empty, savedAt?, ticks?, goal?, launches?, mode?}] without reading the saves themselves
  async list() {
    const out = [];
    for (let n = 1; n <= SLOT_COUNT; n++) {
      let meta;
      try { meta = await (await store()).get(slotKey(n) + ':meta'); } catch { /* shown as empty */ }
      out.push(meta ? { slot: n, empty: false, ...meta } : { slot: n, empty: true });
    }
    return out;
  },
  // -> {ok, where, savedAt} or {ok:false, error}
  async save(n, game) {
    try { return await write(slotKey(n), game); } catch (e) { return { ok: false, error: (e && e.message) || 'Saving failed' }; }
  },
  async load(n) {
    const key = slotKey(n);
    let rec;
    try { rec = await (await store()).get(key); } catch (e) { throw new Error('The save could not be read from this browser.', { cause: e }); }
    if (!rec) throw new Error('That slot is empty.');
    return revive(rec.data);
  },
  async clear(n) { try { await (await store()).del(slotKey(n)); } catch { /* already gone */ } },
};

// The same three as plain functions.
export const saveSlot = (game, n) => slots.save(n, game);
export const loadSlot = n => slots.load(n);
export const listSlots = () => slots.list();

// --- text codes: "RW1z." + base64(gzip(json)), or "RW1j." + base64(json) where the browser cannot compress ---
async function pipe(bytes, transform, limit) {
  const reader = new Blob([bytes]).stream().pipeThrough(transform).getReader(), parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { reader.cancel().catch(() => {}); throw new Error('too large'); }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
function toBase64(bytes) {
  const parts = [];
  for (let i = 0; i < bytes.length; i += 24573) parts.push(btoa(String.fromCharCode.apply(null, bytes.subarray(i, i + 24573)))); // multiple of 3, so pieces join
  return parts.join('');
}
function fromBase64(text) {
  const bin = atob(text), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function pack(json) {
  const bytes = new TextEncoder().encode(json);
  if (typeof CompressionStream === 'function') {
    try { return 'RW1z.' + toBase64(await pipe(bytes, new CompressionStream('gzip'), Infinity)); } catch { /* use plain text */ }
  }
  return 'RW1j.' + toBase64(bytes);
}
async function unpack(code) {
  const text = String(code ?? '').replace(/\s+/g, '');
  if (!text) throw new Error('Paste a save code first.');
  const m = /^RW(\d+)([a-z])\.(.*)$/.exec(text);
  if (!m) throw new Error('That is not a Regolith Works code. Codes start with "RW1".');
  if (Number(m[1]) > SAVE_V || !'zj'.includes(m[2])) throw new Error('This code comes from a newer version of the game. Reload the page and try again.');
  if (m[2] === 'z' && typeof DecompressionStream !== 'function') throw new Error('This browser is too old to read compressed codes.');
  try {
    const bytes = fromBase64(m[3]);
    return new TextDecoder('utf-8', { fatal: true }).decode(m[2] === 'z' ? await pipe(bytes, new DecompressionStream('gzip'), MAX_JSON) : bytes);
  } catch (e) {
    throw new Error('The code is incomplete or was changed while copying. Copy the whole thing and try again.', { cause: e });
  }
}

export async function exportCode(game) { return pack(JSON.stringify(game.serialize())); }

export async function importCode(code) {
  const json = await unpack(code);
  let data;
  try { data = JSON.parse(json); } catch (e) {
    throw new Error('The code is incomplete or was changed while copying. Copy the whole thing and try again.', { cause: e });
  }
  return revive(data);
}
