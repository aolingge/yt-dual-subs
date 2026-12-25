'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MiB = 1024 * 1024;
const MAX_BYTES = 12 * MiB;

// Exercise both the popup's registered file handlers and the real storage worker.
// Only browser UI, extension messaging transport, and persistent storage are faked.
function popup() {
  let persisted = [], receiver, onStatus, importCalls = 0;
  const elements = new Map(), downloads = [];
  class Element {
    constructor() { this.handlers = new Map(); this.dataset = {}; this.classList = { add() {}, remove() {} }; }
    addEventListener(name, fn) { this.handlers.set(name, fn); }
    appendChild(node) { return node; }
    setAttribute() {}
    remove() {}
    click() { return this.handlers.get('click')?.(); }
  }
  function el(id) {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  }
  Object.defineProperty(el('studyMsg'), 'textContent', {
    set(message) { this.value = message; onStatus?.(message); },
    get() { return this.value; }
  });
  const document = { getElementById: el, createElement: () => new Element(),
    body: new Element(), addEventListener() {}, hidden: true };
  const runtime = {
    onMessage: { addListener(fn) { receiver = fn; } },
    sendMessage(message) {
      if (message.operation === 'import') importCalls++;
      return new Promise(resolve => receiver(message, {}, resolve));
    }
  };
  const context = vm.createContext({ document, window: { addEventListener() {} }, Blob,
    chrome: { runtime, storage: { local: {
      get: async () => ({ studyCardsV1: persisted }),
      set: async value => { persisted = value.studyCardsV1; }
    }, onChanged: { addListener() {} } } },
    extensionSender: () => true, YtdsSettings: { get: (v, cb) => cb(v) },
    STUDY_TAB_ID: null, t: key => key, setTimeout() {}, setInterval() {}, clearInterval() {},
    URL: { createObjectURL(blob) { downloads.push(blob); return 'blob:synthetic'; }, revokeObjectURL() {} }
  });
  for (const script of ['study-export.js', 'study-store.js', 'study.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', script), 'utf8'), context, { filename: script });
  }
  return {
    downloads, get cards() { return persisted; }, clear() { persisted = []; },
    get importCalls() { return importCalls; },
    seed: cards => runtime.sendMessage({ type: 'studyCards', operation: 'import', cards }),
    async exportFile() { await el('studyExport').click(); return el('studyMsg').textContent; },
    async importFile(file) {
      const status = new Promise(resolve => { onStatus = m => { onStatus = null; resolve(m); }; });
      el('studyImportFile').handlers.get('change')({ target: { files: [file], value: 'study.json' } });
      return status;
    }
  };
}

function cards(count, width) {
  return Array.from({ length: count }, (_, i) => ({
    id: 'ytds:synthetic:' + i, videoId: 'speechde001', index: i, start: i * 1000, savedAt: 1,
    text: '学'.repeat(width), rawOriginal: '学'.repeat(width), trans: '译'.repeat(width), sourceLang: 'de'
  }));
}
function envelope(cards) { return { format: 'yt-dual-subs-study', version: 1, cards }; }

test('a saved library above 8 MiB round-trips through the downloaded v1 backup', async () => {
  const ui = popup();
  assert.equal((await ui.seed(cards(930, 1000))).ok, true);
  const original = JSON.stringify(ui.cards);
  assert.ok(Buffer.byteLength(original) < 10 * MiB); // fits normal storage.local
  assert.equal(await ui.exportFile(), 'studyExportDone');
  const [backup] = ui.downloads;
  assert.ok(backup.size > 8 * MiB && backup.size <= MAX_BYTES);
  ui.clear();
  assert.match(await ui.importFile(new File([backup], 'study.json')), /studyImportDone \(930\)/);
  assert.equal(JSON.stringify(ui.cards), original);
});

test('export falls back to compact v1 JSON when only formatting exceeds the file limit', async () => {
  const ui = popup();
  assert.equal((await ui.seed(cards(1000, 1360))).ok, true);
  const data = envelope(ui.cards);
  const compact = JSON.stringify(data);
  assert.ok(Buffer.byteLength(compact) <= MAX_BYTES && Buffer.byteLength(JSON.stringify(data, null, 2)) > MAX_BYTES);
  assert.equal(await ui.exportFile(), 'studyExportDone');
  const [blob] = ui.downloads;
  assert.equal(blob.size, Buffer.byteLength(compact));
  ui.clear();
  assert.match(await ui.importFile(new File([blob], 'compact.json')), /studyImportDone \(1000\)/);
  assert.equal(JSON.stringify(envelope(ui.cards)), compact);
});

test('an oversized export never starts a download or removes saved cards', async () => {
  const ui = popup();
  assert.equal((await ui.seed(cards(790, 1800))).ok, true);
  assert.ok(Buffer.byteLength(JSON.stringify(envelope(ui.cards))) > MAX_BYTES);
  const before = JSON.stringify(ui.cards);
  assert.equal(await ui.exportFile(), 'studyExportTooLarge');
  assert.equal(ui.downloads.length, 0);
  assert.equal(JSON.stringify(ui.cards), before);
});

test('imports at the byte boundary are parsed; larger files are rejected before reading or writing', async () => {
  const ui = popup(), base = JSON.stringify(envelope(cards(1, 5)));
  const atLimit = new File([base, ' '.repeat(MAX_BYTES - Buffer.byteLength(base))], 'legacy-pretty.json');
  assert.match(await ui.importFile(atLimit), /studyImportDone \(1\)/);
  const calls = ui.importCalls, before = JSON.stringify(ui.cards);
  let read = false;
  const tooLarge = { size: MAX_BYTES + 1, async text() { read = true; return base; } };
  assert.equal(await ui.importFile(tooLarge), 'studyImportTooLarge');
  assert.equal(read, false);
  assert.equal(ui.importCalls, calls);
  assert.equal(JSON.stringify(ui.cards), before);
});
