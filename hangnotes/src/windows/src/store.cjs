'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { emptyState, validateState, applyCommand, LIMITS } = require('./model.cjs');

function atomicWrite(file, contents, io = fs) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  let descriptor;
  try {
    descriptor = io.openSync(temporary, 'wx', 0o600);
    io.writeFileSync(descriptor, contents, 'utf8');
    io.fsyncSync(descriptor);
    io.closeSync(descriptor); descriptor = undefined;
    // Same-directory rename replaces the old file without an empty-file interval.
    io.renameSync(temporary, file);
  } finally {
    if (descriptor !== undefined) io.closeSync(descriptor);
    try { io.unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

class Store {
  constructor(directory, io = fs) {
    this.directory = directory;
    this.file = path.join(directory, 'notes.json');
    this.backup = path.join(directory, 'notes.previous.json');
    this.io = io;
    this.state = emptyState();
    this.loadError = null;
    this.load();
  }

  load() {
    try {
      this.io.mkdirSync(this.directory, { recursive: true });
      let state;
      try {
        if (this.io.statSync(this.file).size > LIMITS.bytes) throw new Error('File too large');
        state = validateState(JSON.parse(this.io.readFileSync(this.file, 'utf8')));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        // A remaining backup means this is not a first run. Never silently reset it.
        if (this.io.existsSync(this.backup)) throw new Error('Primary file missing');
        state = emptyState();
      }
      this.state = state;
      this.loadError = null;
    } catch {
      this.loadError = 'LOAD_FAILED';
    }
  }

  snapshot() {
    if (this.loadError) throw new Error(this.loadError);
    return structuredClone(this.state);
  }

  dispatch(command) {
    if (this.loadError) throw new Error(this.loadError);
    const result = applyCommand(this.state, command);
    try {
      if (this.io.existsSync(this.file)) {
        atomicWrite(this.backup, JSON.stringify(this.state), this.io);
      }
      atomicWrite(this.file, JSON.stringify(result.state), this.io);
    } catch {
      throw new Error('SAVE_FAILED');
    }
    // Only publish committed state. Failed saves keep the UI's draft and old state intact.
    this.state = result.state;
    return { state: this.snapshot(), id: result.id };
  }
}

module.exports = { Store, atomicWrite };
