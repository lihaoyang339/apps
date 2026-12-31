'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const test = require('node:test');
const { Store } = require('../src/store.cjs');

function storeFor(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hangnotes-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return new Store(directory);
}

test('clean install has no notes or selected language', t => {
  const store = storeFor(t);
  assert.deepEqual(store.snapshot().notes, []);
  assert.equal(store.snapshot().preferences.language, null);
  assert.equal(fs.existsSync(store.file), false);
});

test('language, deadline and nested tasks persist on restart', t => {
  const store = storeFor(t);
  store.dispatch({ type: 'preferences', fields: { language: 'en' } });
  const subtasks = [{ id: randomUUID(), text: 'Read', completed: false, children: [
    { id: randomUUID(), text: 'Review', completed: true, children: [] }
  ] }];
  const dueAt = '2030-01-01T12:00:00.000Z';
  const result = store.dispatch({ type: 'create', fields: { text: 'Plan', dueAt, subtasks, paper: 'grid' } });
  const loaded = new Store(store.directory).snapshot();
  assert.equal(loaded.preferences.language, 'en');
  assert.equal(loaded.notes[0].id, result.id);
  assert.equal(loaded.notes[0].dueAt, dueAt);
  assert.equal(loaded.notes[0].paper, 'grid');
  assert.deepEqual(loaded.notes[0].subtasks, subtasks);
});

test('adjacent notes swap in both directions', t => {
  const store = storeFor(t);
  const ids = ['A', 'B', 'C'].map(text => store.dispatch({ type: 'create', fields: { text } }).id);
  const order = () => store.snapshot().notes.map(note => note.text).join('');
  store.dispatch({ type: 'reorder', id: ids[0], targetId: ids[1], placement: 'after' });
  assert.equal(order(), 'BAC');
  store.dispatch({ type: 'reorder', id: ids[0], targetId: ids[1], placement: 'before' });
  assert.equal(order(), 'ABC');
});

test('archive and restore lifecycle rejects stale edits', t => {
  const store = storeFor(t);
  const { id } = store.dispatch({ type: 'create', fields: { text: 'Task' } });
  store.dispatch({ type: 'complete', id, revision: 0 });
  assert.equal(store.snapshot().notes[0].hanging, false);
  assert.throws(() => store.dispatch({ type: 'update', id, revision: 0, fields: { text: 'Stale' } }), /CONFLICT/);
  store.dispatch({ type: 'trash', id, revision: 1 });
  store.dispatch({ type: 'restore', id, revision: 2 });
  assert.equal(store.snapshot().notes[0].completedAt, null);
  assert.equal(store.snapshot().notes[0].deletedAt, null);
  assert.equal(store.snapshot().notes[0].text, 'Task');
});

test('corrupt file stays intact and prevents writes', t => {
  const store = storeFor(t);
  fs.writeFileSync(store.file, '{broken data');
  const reloaded = new Store(store.directory);
  assert.throws(() => reloaded.dispatch({ type: 'create', fields: { text: 'Task' } }), /LOAD_FAILED/);
  assert.equal(fs.readFileSync(store.file, 'utf8'), '{broken data');
});
