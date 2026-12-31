'use strict';

const { randomUUID } = require('node:crypto');

const PAPERS = ['plain', 'ruled', 'grid', 'dotted', 'linen', 'manuscript'];
const SHADES = ['honey', 'sky', 'rose', 'mint', 'lilac', 'sand', 'olive', 'seaGlass', 'blush'];
const LIMITS = { notes: 2000, nodes: 1000, depth: 12, bytes: 8 * 1024 * 1024 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fail(message = 'Invalid data') { throw new Error(message); }
function assert(condition, message) { if (!condition) fail(message); }
function object(value, keys) {
  assert(value !== null && typeof value === 'object' && !Array.isArray(value));
  assert(Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
  assert(Object.keys(value).every(key => keys.includes(key)), 'Unknown field');
}
function exact(value, keys) {
  object(value, keys);
  assert(keys.every(key => Object.hasOwn(value, key)), 'Missing field');
}
function choice(value, values) { assert(values.includes(value)); }
function bool(value) { assert(typeof value === 'boolean'); }
function number(value, min, max) { assert(Number.isFinite(value) && value >= min && value <= max); }
function integer(value) { assert(Number.isSafeInteger(value) && value >= 0); }
function string(value, max, nonempty = false) {
  assert(typeof value === 'string' && value.length <= max && (!nonempty || value.trim().length > 0));
}
function id(value) { assert(typeof value === 'string' && UUID.test(value), 'Invalid ID'); }
function date(value, nullable = true) {
  if (nullable && value === null) return;
  assert(typeof value === 'string' && value.length <= 30 && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value, 'Invalid date');
}

const preferenceKeys = ['language', 'theme', 'paper', 'shade', 'scale', 'gap', 'autoReveal', 'closeToTray', 'reducedMotion', 'shortcut'];
function preferences(value, partial = false) {
  (partial ? object : exact)(value, preferenceKeys);
  for (const [key, val] of Object.entries(value)) {
    switch (key) {
      case 'language': choice(val, partial ? ['zh', 'en'] : [null, 'zh', 'en']); break;
      case 'theme': choice(val, ['system', 'light', 'dark']); break;
      case 'paper': choice(val, PAPERS); break;
      case 'shade': choice(val, SHADES); break;
      case 'scale': number(val, 0.75, 1.35); break;
      case 'gap': number(val, 12, 64); break;
      default: bool(val);
    }
  }
}

function subtasks(nodes, seen = new Set(), depth = 0, count = { value: 0 }) {
  assert(Array.isArray(nodes) && nodes.length <= LIMITS.nodes, 'Too many subtasks');
  assert(depth <= LIMITS.depth || nodes.length === 0, 'Subtask nesting limit reached');
  for (const node of nodes) {
    assert(++count.value <= LIMITS.nodes, 'Too many subtasks');
    exact(node, ['id', 'text', 'completed', 'children']);
    id(node.id);
    assert(!seen.has(node.id), 'Duplicate ID');
    seen.add(node.id);
    string(node.text, 2000, true);
    bool(node.completed);
    subtasks(node.children, seen, depth + 1, count);
  }
}

const noteKeys = ['id', 'revision', 'text', 'createdAt', 'updatedAt', 'dueAt', 'paper', 'shade', 'hanging', 'completedAt', 'deletedAt', 'subtasks', 'subtaskLayout'];
const editableKeys = ['text', 'dueAt', 'paper', 'shade', 'hanging', 'subtasks', 'subtaskLayout'];
function fields(value) {
  object(value, editableKeys);
  for (const [key, val] of Object.entries(value)) {
    switch (key) {
      case 'text': string(val, 20000, true); break;
      case 'dueAt': date(val); break;
      case 'paper': choice(val, PAPERS); break;
      case 'shade': choice(val, SHADES); break;
      case 'hanging': bool(val); break;
      case 'subtasks': subtasks(val); break;
      case 'subtaskLayout': choice(val, ['vertical', 'horizontal']); break;
    }
  }
}

function validateState(state) {
  exact(state, ['version', 'revision', 'preferences', 'notes']);
  assert(state.version === 1, 'Unsupported data version');
  integer(state.revision);
  preferences(state.preferences);
  assert(Array.isArray(state.notes) && state.notes.length <= LIMITS.notes, 'Too many notes');
  const seen = new Set();
  for (const note of state.notes) {
    exact(note, noteKeys);
    id(note.id);
    assert(!seen.has(note.id), 'Duplicate ID');
    seen.add(note.id);
    integer(note.revision);
    date(note.createdAt, false); date(note.updatedAt, false);
    date(note.completedAt); date(note.deletedAt);
    fields(Object.fromEntries(editableKeys.map(key => [key, note[key]])));
    assert(!(note.deletedAt || note.completedAt) || !note.hanging, 'Archived note cannot hang');
  }
  assert(Buffer.byteLength(JSON.stringify(state)) <= LIMITS.bytes, 'Data size limit reached');
  return state;
}

function emptyState() {
  return { version: 1, revision: 0, preferences: {
    language: null, theme: 'system', paper: 'plain', shade: 'honey', scale: 1, gap: 24,
    autoReveal: true, closeToTray: true, reducedMotion: false, shortcut: true
  }, notes: [] };
}

function active(note) { return note.completedAt === null && note.deletedAt === null; }
function visible(note, shelf) {
  switch (shelf) {
    case 'open': return active(note);
    case 'hanging': return active(note) && note.hanging;
    case 'completed': return note.completedAt !== null && note.deletedAt === null;
    case 'deleted': return note.deletedAt !== null;
    default: return false;
  }
}

function applyCommand(current, command, now = new Date().toISOString()) {
  object(command, ['type', 'id', 'revision', 'fields', 'targetId', 'placement']);
  const next = structuredClone(current);
  let resultId = null;
  switch (command.type) {
    case 'preferences':
      exact(command, ['type', 'fields']);
      preferences(command.fields, true);
      Object.assign(next.preferences, command.fields);
      break;
    case 'create': {
      exact(command, ['type', 'fields']); fields(command.fields);
      assert(Object.hasOwn(command.fields, 'text'), 'Text is required');
      assert(next.notes.length < LIMITS.notes, 'Too many notes');
      const note = {
        id: randomUUID(), revision: 0, text: '', createdAt: now, updatedAt: now, dueAt: null,
        paper: next.preferences.paper, shade: next.preferences.shade, hanging: true,
        completedAt: null, deletedAt: null, subtasks: [], subtaskLayout: 'vertical', ...command.fields
      };
      next.notes.push(note); resultId = note.id;
      break;
    }
    case 'reorder': {
      exact(command, ['type', 'id', 'targetId', 'placement']);
      id(command.id); id(command.targetId); choice(command.placement, ['before', 'after']);
      const source = next.notes.find(note => note.id === command.id);
      const target = next.notes.find(note => note.id === command.targetId);
      assert(source && target && visible(source, 'hanging') && visible(target, 'hanging'), 'Only hanging notes can be reordered');
      if (source.id !== target.id) {
        next.notes.splice(next.notes.indexOf(source), 1);
        next.notes.splice(next.notes.indexOf(target) + (command.placement === 'after' ? 1 : 0), 0, source);
      }
      break;
    }
    case 'update': case 'complete': case 'trash': case 'restore': case 'purge': {
      exact(command, command.type === 'update' ? ['type', 'id', 'revision', 'fields'] : ['type', 'id', 'revision']);
      id(command.id); integer(command.revision);
      const note = next.notes.find(item => item.id === command.id);
      assert(note, 'Note no longer exists');
      assert(note.revision === command.revision, 'CONFLICT');
      switch (command.type) {
        case 'update':
          assert(active(note), 'Reopen the note before editing');
          fields(command.fields); Object.assign(note, command.fields); break;
        case 'complete':
          assert(active(note), 'Note is not active'); note.completedAt = now; note.hanging = false; break;
        case 'trash':
          assert(!note.deletedAt, 'Note is already deleted'); note.deletedAt = now; note.hanging = false; break;
        case 'restore':
          note.completedAt = null; note.deletedAt = null; note.hanging = false; break;
        case 'purge':
          assert(note.deletedAt !== null, 'Move note to trash before deleting permanently');
          next.notes.splice(next.notes.indexOf(note), 1); break;
      }
      note.revision++; note.updatedAt = now; resultId = note.id;
      break;
    }
    default: fail('Unknown command');
  }
  next.revision++;
  return { state: validateState(next), id: resultId };
}

module.exports = { PAPERS, SHADES, LIMITS, emptyState, validateState, applyCommand, active, visible };
