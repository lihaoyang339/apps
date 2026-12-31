import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Euler } from 'three';
import { KeyboardController } from '../src/input/KeyboardController.js';
import { Simulation, SIM_DT } from '../src/sim/Simulation.js';

const NONE = {};
function hold(kb, held, seconds, fps = 60, opts = {}) {
  const dt = 1 / fps;
  for (let i = 0; i < Math.round(seconds * fps); i++) kb.update(held, dt, opts);
  return kb.cmd;
}

test('each key drives only its own channel with the documented sign', () => {
  const cases = [
    ['pitchForward', 'pitch', 1], ['pitchBack', 'pitch', -1], ['rollRight', 'roll', 1], ['rollLeft', 'roll', -1],
    ['yawRight', 'yaw', 1], ['yawLeft', 'yaw', -1],
  ];
  for (const [key, ch, sign] of cases) {
    const kb = new KeyboardController();
    const c = hold(kb, { [key]: true }, 1);
    for (const other of ['pitch', 'roll', 'yaw']) {
      if (other === ch) assert.ok(Math.sign(c[other]) === sign && Math.abs(c[other]) > 0.65, `${key} -> ${other} ${c[other]}`);
      else assert.equal(c[other], 0, `${key} leaked into ${other}`);
    }
    assert.equal(c.throttle, 0);
  }
});

test('throttle: W raises progressively, S lowers, value is kept when released', () => {
  const kb = new KeyboardController();
  hold(kb, { throttleUp: true }, 0.05);
  const tap = kb.cmd.throttle;
  assert.ok(tap > 0 && tap < 0.02, `a tap is a fine step (${tap})`);
  hold(kb, NONE, 0.2);
  hold(kb, { throttleUp: true }, 1.0);
  const after = kb.cmd.throttle;
  assert.ok(after > 0.35 && after < 0.6, `1 s hold ${after}`);
  hold(kb, NONE, 3);
  assert.equal(kb.cmd.throttle, after, 'throttle must not drift when keys are released');
  hold(kb, { throttleDown: true }, 0.5);
  assert.ok(kb.cmd.throttle < after);
  hold(kb, { throttleDown: true }, 5);
  assert.equal(kb.cmd.throttle, 0);
});

test('smoothing ramps in and back to neutral, independent of frame rate', () => {
  const a = new KeyboardController(), b = new KeyboardController();
  hold(a, { pitchForward: true }, 0.1, 30);
  hold(b, { pitchForward: true }, 0.1, 240);
  assert.ok(Math.abs(a.cmd.pitch - b.cmd.pitch) < 0.01, `30 vs 240 fps: ${a.cmd.pitch} ${b.cmd.pitch}`);
  assert.ok(a.cmd.pitch > 0.3 && a.cmd.pitch < 0.75, 'ramping, not instant');
  hold(a, NONE, 0.5);
  assert.equal(a.cmd.pitch, 0);
  const inst = new KeyboardController({ smoothing: 0 });
  inst.update({ rollRight: true }, 1 / 60);
  assert.equal(inst.cmd.roll, 0.75);
});

test('simultaneous combinations are independent', () => {
  const kb = new KeyboardController();
  const c = hold(kb, { throttleUp: true, pitchForward: true, rollLeft: true, yawRight: true }, 1);
  assert.ok(c.throttle > 0.3);
  assert.ok(c.pitch > 0.7 && c.roll < -0.7 && c.yaw > 0.65);
  const kb2 = new KeyboardController();
  const c2 = hold(kb2, { throttleUp: true, yawLeft: true }, 1);
  assert.ok(c2.throttle > 0.3 && c2.yaw < -0.65 && c2.pitch === 0 && c2.roll === 0);
  // opposite keys cancel
  const kb3 = new KeyboardController();
  assert.equal(hold(kb3, { rollLeft: true, rollRight: true }, 1).roll, 0);
});

test('precision mode scales pitch/roll/yaw smoothly and leaves throttle alone', () => {
  const kb = new KeyboardController();
  hold(kb, { pitchForward: true, throttleUp: true }, 1);
  const full = kb.cmd.pitch;
  kb.update({ pitchForward: true, precision: true }, 1 / 60);
  assert.ok(kb.cmd.pitch < full && kb.cmd.pitch > full * 0.6, 'transition is gradual');
  const thr = kb.cmd.throttle;
  hold(kb, { pitchForward: true, precision: true }, 1);
  assert.ok(Math.abs(kb.cmd.pitch - full * 0.45) < 0.01, `precision ${kb.cmd.pitch}`);
  assert.equal(kb.cmd.throttle, thr);
  hold(kb, { pitchForward: true }, 1);
  assert.ok(Math.abs(kb.cmd.pitch - full) < 0.01);
});

test('inversion flips only the chosen axis', () => {
  const kb = new KeyboardController({ invertPitch: true });
  const c = hold(kb, { pitchForward: true, rollRight: true }, 1);
  assert.ok(c.pitch < 0 && c.roll > 0);
});

test('clearDirectional zeroes sticks but keeps throttle; hover assist only when allowed', () => {
  const kb = new KeyboardController({ hoverAssist: true });
  hold(kb, { throttleUp: true, rollRight: true }, 1.4);
  const t = kb.cmd.throttle;
  kb.clearDirectional();
  assert.equal(kb.cmd.roll, 0);
  assert.equal(kb.cmd.throttle, t);
  hold(kb, NONE, 2, 60, { hoverThrottle: 0.3, assistAllowed: false });
  assert.equal(kb.cmd.throttle, t, 'no assist in Acro');
  hold(kb, NONE, 3, 60, { hoverThrottle: 0.3, assistAllowed: true });
  assert.ok(Math.abs(kb.cmd.throttle - 0.3) < 0.02, 'assist pulls towards hover in Angle mode');
});

test('acro via keyboard: pitch key commands a rate, release holds attitude', () => {
  const sim = new Simulation();
  sim.setSpawn(new Vector3(0, 80, 0), 0);
  sim.reset();
  sim.arm();
  sim.fc.mode = 'acro';
  const kb = new KeyboardController();
  kb.setThrottle(0.3);
  const frame = (held, seconds) => {
    const frames = Math.round(seconds * 60);
    for (let f = 0; f < frames; f++) {
      Object.assign(sim.sticks, kb.update(held, 1 / 60));
      for (let i = 0; i < Math.round(1 / 60 / SIM_DT); i++) sim.step();
    }
  };
  frame({ pitchForward: true }, 0.12);
  const rate = -sim.physics.omega.x * 180 / Math.PI;
  assert.ok(rate > 100, `nose-down rate while held: ${rate.toFixed(0)} deg/s`);
  frame(NONE, 0.4);
  const e1 = new Euler().setFromQuaternion(sim.physics.quaternion, 'YXZ').x;
  frame(NONE, 0.6);
  const e2 = new Euler().setFromQuaternion(sim.physics.quaternion, 'YXZ').x;
  assert.ok(e1 < -0.2, `pitched nose down (${(e1 * 57.3).toFixed(1)} deg)`);
  assert.ok(Math.abs(e2 - e1) < 0.04, 'no self-levelling in Acro after release');
  assert.ok(Math.abs(sim.physics.omega.x) < 0.05, 'rotation stops when the key is released');
});
