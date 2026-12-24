'use strict';

// Local subtitle files (srt.js). A Bilibili video without a readable Chinese
// caption track is a normal case, not an edge case, so the import path is a
// first-class part of the Bilibili support: these tests pin the conversion from
// a real-world SRT file to the cue format the engine already speaks, and the
// binding key that keeps one part's file off another part.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(ROOT, 'srt.js'), 'utf8');

// VM objects carry the VM's prototypes, so compare plain copies.
const plain = (value) => JSON.parse(JSON.stringify(value));

function load() {
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'srt.js' });
  return sandbox.YtdsSrt;
}

test('a plain SRT file becomes millisecond cues without losing the wording', () => {
  const srt = load();
  const parsed = srt.parse([
    '1',
    '00:00:01,200 --> 00:00:03,700',
    '今天我们来聊聊怎么学习德语。',
    '',
    '2',
    '00:00:03,800 --> 00:00:06,000',
    '首先，你需要每天坚持。',
    ''
  ].join('\n'));

  assert.deepEqual(plain(parsed.cues), [
    { start: 1200, dur: 2500, text: '今天我们来聊聊怎么学习德语。' },
    { start: 3800, dur: 2200, text: '首先，你需要每天坚持。' }
  ]);
  assert.equal(parsed.dropped, 0);
});

test('the parser accepts the time variants real files use', () => {
  const srt = load();
  // A dot decimal mark, a one-digit fraction (0.2s => 200ms) and an hour field
  // that is padded differently.
  const parsed = srt.parse([
    '1',
    '0:00:01.2 --> 0:00:02.5',
    '甲',
    '',
    '2',
    '01:02:03,004 --> 01:02:04,999',
    '乙',
    ''
  ].join('\n'));

  assert.deepEqual(plain(parsed.cues), [
    { start: 1200, dur: 1300, text: '甲' },
    { start: 3723004, dur: 1995, text: '乙' }
  ]);
});

test('malformed clocks are dropped instead of wrapping or matching only part of a timestamp', () => {
  const srt = load();
  const invalid = [
    '00:60:00,000 --> 01:01:00,000',
    '00:00:60,000 --> 00:02:00,000',
    '00:00:00,000 --> 00:60:00,000',
    '00:00:00,000 --> 00:00:60,000',
    '-00:00:01,000 --> 00:00:02,000',
    '1000:00:01,000 --> 00:00:02,000',
    '00:00:01,000 --> 00:00:02,0007'
  ];
  const blocks = invalid.map(time => time + '\nUngültig');
  assert.equal(srt.parse(blocks.join('\n\n')), null);

  // The maximum valid minute/second fields, short fields, dot fraction and
  // optional SRT positioning after the end time must all keep working.
  blocks.push('  100:59:59,999 --> 101:0:0.1 X1:0 X2:80 Y1:10 Y2:20\nGültig');
  const parsed = srt.parse(blocks.join('\n\n'));
  assert.deepEqual(plain(parsed.cues), [{ start: 363599999, dur: 101, text: 'Gültig' }]);
  assert.equal(parsed.dropped, invalid.length);
});

test('a backwards cue cannot hide a valid cue with the same start and text', () => {
  const srt = load();
  const reversed = '00:00:05,000 --> 00:00:04,999\nBeispiel';
  assert.equal(srt.toCues(reversed), null);
  const parsed = srt.parse([
    reversed,
    '00:00:05,000 --> 00:00:06,000\nBeispiel',
    '00:00:07,500 --> 00:00:07,500\nAugenblick'
  ].join('\n\n'));
  assert.deepEqual(plain(parsed.cues), [
    { start: 5000, dur: 1000, text: 'Beispiel' },
    { start: 7500, dur: 0, text: 'Augenblick' }
  ]);
  assert.equal(parsed.dropped, 1);
});

test('styling tags are removed but the sentence keeps its punctuation', () => {
  const srt = load();
  const parsed = srt.parse([
    '1',
    '00:00:01,000 --> 00:00:02,000',
    '{\\an8}<i>今天</i>我们来聊聊，<font color="#fff">怎么学习德语</font>。',
    ''
  ].join('\n'));

  assert.equal(parsed.cues.length, 1);
  assert.equal(parsed.cues[0].text, '今天我们来聊聊，怎么学习德语。');
});

test('empty bodies, duplicate cues and out-of-order blocks are handled and reported', () => {
  const srt = load();
  const parsed = srt.parse([
    '1',
    '00:00:05,000 --> 00:00:06,000',
    '第二句',
    '',
    '2',
    '00:00:05,000 --> 00:00:06,500',
    '第二句',
    '',
    '3',
    '00:00:02,000 --> 00:00:03,000',
    '   ',
    '',
    '4',
    '00:00:01,000 --> 00:00:02,000',
    '第一句',
    '',
    'this block has no timing line at all',
    ''
  ].join('\n'));

  // Sorted by start, the duplicate dropped, and the empty body, the untimed
  // block and the repeated cue all counted so the popup can say what it skipped.
  assert.deepEqual(plain(parsed.cues.map((c) => c.text)), ['第一句', '第二句']);
  assert.deepEqual(plain(parsed.cues.map((c) => c.start)), [1000, 5000]);
  assert.equal(parsed.dropped, 3);
});

test('a file with no usable cue is refused instead of producing an empty track', () => {
  const srt = load();
  assert.equal(srt.parse('no timings here'), null);
  assert.equal(srt.parse(''), null);
  assert.equal(srt.parse(null), null);
  assert.equal(srt.toCues('1\n00:00:01,000 --> 00:00:02,000\n\n'), null);
});

test('spaces and tabs on separator lines do not merge neighboring cues', () => {
  const parsed = load().parse([
    '1', '00:00:00,500 --> 00:00:01,500', 'Erste Zeile', 'zweite Zeile',
    '  ', '\t',
    '2', '00:00:02,000 --> 00:00:03,000', 'Zweiter Cue',
    ' \t',
    '3', '00:00:04,000 --> 00:00:04,500', 'Dritter Cue'
  ].join('\r\n'));

  assert.deepEqual(plain(parsed.cues), [
    { start: 500, dur: 1000, text: 'Erste Zeile zweite Zeile' },
    { start: 2000, dur: 1000, text: 'Zweiter Cue' },
    { start: 4000, dur: 500, text: 'Dritter Cue' }
  ]);
  assert.equal(parsed.dropped, 0);
});

test('a BOM and Windows line endings survive the round trip', () => {
  const srt = load();
  const parsed = srt.parse('\uFEFF1\r\n00:00:00,500 --> 00:00:01,500\r\n你好\r\n');
  assert.deepEqual(plain(parsed.cues), [{ start: 500, dur: 1000, text: '你好' }]);
});

test('the binding key carries the video and the part', () => {
  const srt = load();
  assert.equal(srt.storageKey('BV1xx411c7mD#p1'), 'ytdsSrtV1:BV1xx411c7mD#p1');
  assert.notEqual(srt.storageKey('BV1xx411c7mD#p1'), srt.storageKey('BV1xx411c7mD#p2'));
  assert.equal(srt.storageKey(''), 'ytdsSrtV1:');
});

test('the module is pure and its size limit is finite', () => {
  const srt = load();
  assert.equal(typeof srt.MAX_BYTES, 'number');
  assert.ok(srt.MAX_BYTES > 0 && srt.MAX_BYTES <= 8 * 1024 * 1024);
  // No DOM, no storage, no network: the file's text is all this needs.
  const code = source.replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(code, /document\.|chrome\.storage|fetch\(|XMLHttpRequest/);
});
