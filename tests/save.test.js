import test, { before } from 'node:test';
import assert from 'node:assert/strict';

// Enough of IndexedDB for save.js: one database, whole-value get/put/delete, structured clone on put.
function fakeIndexedDB(delay = 0) {
  const data = new Map(), log = { puts: 0, open: 0, most: 0 };
  const later = f => setTimeout(f, delay);
  const transaction = () => {
    const tx = {};
    const req = fn => { const r = {}; queueMicrotask(() => { r.result = fn(); r.onsuccess?.(); }); return r; };
    log.open++; log.most = Math.max(log.most, log.open);
    later(() => { log.open--; tx.oncomplete?.(); });
    tx.objectStore = () => ({
      get: k => req(() => structuredClone(data.get(k))),
      put: (v, k) => { const c = structuredClone(v); if (!k.endsWith(':meta')) log.puts++; return req(() => { data.set(k, c); }); },
      delete: k => req(() => { data.delete(k); }),
    });
    return tx;
  };
  return {
    data, log,
    open() {
      const r = { result: { transaction, createObjectStore() {}, close() {} } };
      later(() => { r.onupgradeneeded?.(); r.onsuccess?.(); });
      return r;
    },
  };
}
const fakeLocal = () => {
  const m = new Map();
  return { m, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); } };
};
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
let copy = 0;
async function fresh({ idb, local } = {}) {           // a new copy of the module, as after a page reload
  define('indexedDB', idb); define('localStorage', local);
  return import('../src/save.js?copy=' + copy++);
}

let Game, R;
before(async () => { ({ Game } = await import('../src/sim/game.js')); ({ R } = await import('../src/data.js')); });
function sample(seed = 5) {
  const g = new Game({ seed, mode: 'sandbox' });
  const ops = [];
  for (let k = 0; k < 12; k++) ops.push({ op: 'place', type: 1, x: 246 + k, y: 250, rot: 0 });
  g.apply(ops, {});
  for (let k = 0; k < 90; k++) g.tick();
  return g;
}
const same = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a.serialize())), JSON.parse(JSON.stringify(b.serialize())));

test('codes survive a round trip, also when mangled by a chat app line wrap', async () => {
  const s = await fresh(), g = sample(), code = await s.exportCode(g);
  assert.match(code, /^RW1z\.[A-Za-z0-9+/]+=*$/);
  same(await s.importCode(code), g);
  same(await s.importCode('  ' + code.replace(/(.{76})/g, '$1\r\n') + '\n'), g);
});

test('without CompressionStream the code is plain and still loads', async () => {
  const s = await fresh(), g = sample(), keep = globalThis.CompressionStream;
  globalThis.CompressionStream = undefined;
  try {
    const code = await s.exportCode(g);
    assert.match(code, /^RW1j\./);
    same(await s.importCode(code), g);
  } finally { globalThis.CompressionStream = keep; }
});

test('bad codes give a readable message', async () => {
  const s = await fresh(), code = await s.exportCode(sample());
  const pack = o => 'RW1j.' + btoa(JSON.stringify(o));
  for (const [bad, says] of [
    ['', /Paste/], [null, /Paste/], ['hello', /not a Regolith/], ['RW9z.abc', /newer/],
    [code.slice(0, code.length >> 1), /incomplete/], [code.slice(0, 40) + (code[40] === 'A' ? 'B' : 'A') + code.slice(41), /incomplete|damaged/],
    ['RW1j.!!!', /incomplete/], [pack({ v: 1 }), /damaged/], [pack([]), /damaged/], [pack({ v: 2 }), /newer/],
  ]) await assert.rejects(s.importCode(bad), says, String(bad).slice(0, 30));
});

test('IndexedDB: autosave, reload, slots, clear', async () => {
  const idb = fakeIndexedDB(), g = sample();
  let s = await fresh({ idb });
  assert.equal(await s.loadLatest(), null);
  assert.equal((await s.autosave(g)).where, 'indexeddb');
  assert.equal((await s.slots.save(2, g)).ok, true);
  s = await fresh({ idb });
  same(await s.loadLatest(), g);
  assert.deepEqual((await s.slots.list()).map(x => x.empty), [true, false, true]);
  same(await s.slots.load(2), g);
  await assert.rejects(s.slots.load(1), /empty/);
  await assert.rejects(s.slots.load(7), /no such/);
  await s.clearSave();
  assert.equal(await s.loadLatest(), null);
  same(await s.slots.load(2), g);
  await s.slots.clear(2);
  assert.ok((await s.slots.list()).every(x => x.empty));
});

test('autosaves never overlap and extra calls collapse into one', async () => {
  const idb = fakeIndexedDB(5), s = await fresh({ idb }), g = sample();
  await s.storageKind();
  const all = await Promise.all(Array.from({ length: 10 }, () => s.autosave(g)));
  assert.ok(all.every(r => r.ok));
  assert.equal(idb.log.puts, 2);
  assert.equal(idb.log.most, 1);
});

test('falls back to localStorage, then memory', async () => {
  const g = sample(), local = fakeLocal();
  let s = await fresh({ idb: { open() { throw new Error('SecurityError'); } }, local });
  assert.equal((await s.autosave(g)).where, 'localstorage');
  s = await fresh({ local });
  same(await s.loadLatest(), g);
  s = await fresh();
  assert.equal((await s.autosave(g)).where, 'memory');
  same(await s.loadLatest(), g);
});

test('a full disk is reported, not thrown', async () => {
  const local = fakeLocal(), set = local.setItem;
  const s = await fresh({ local });
  await s.storageKind();
  local.setItem = () => { throw new Error('Quota exceeded'); };
  const r = await s.autosave(sample());
  assert.equal(r.ok, false);
  assert.match(r.error, /Quota/);
  local.setItem = set;
  assert.equal((await s.autosave(sample())).ok, true);
});

test('an unreadable autosave is set aside, not lost', async () => {
  const idb = fakeIndexedDB(), s = await fresh({ idb }), warn = console.warn;
  idb.data.set('auto', { savedAt: 1, data: { v: 1, junk: true } });
  console.warn = () => {};
  try { assert.equal(await s.loadLatest(), null); } finally { console.warn = warn; }
  assert.equal(idb.data.get('broken').data.junk, true);
});

test('audio does nothing, quietly, where there is no sound', async () => {
  define('localStorage', fakeLocal());
  const { audio } = await import('../src/audio.js');
  audio.unlock(); audio.play('place'); audio.play('nonsense'); audio.ambience(0.5);
  audio.setVolume(2); assert.equal(audio.getVolume(), 1);
  audio.setVolume(0.3); assert.equal(audio.getVolume(), 0.3);
  audio.setVolume('x'); assert.equal(audio.getVolume(), 0.3);
});
