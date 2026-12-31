import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { Simulation, SIM_DT } from '../src/sim/Simulation.js';
import { CollisionSystem } from '../src/world/CollisionSystem.js';

const DEG = 180 / Math.PI;

function normalSim({ alt = 50, home = [0, 0, 0], ground = false, assist = {} } = {}) {
  const sim = new Simulation();
  if (ground) {
    const col = new CollisionSystem();
    col.addPlane(0);
    sim.collision = col;
  }
  sim.setDroneMode('normal');
  sim.assist.configure({ altHold: true, posHold: true, maxSpeed: 8, maxPitch: 20, maxRoll: 25, maxClimb: 2.5, ...assist });
  sim.setSpawn(new Vector3(0, alt, 0), 0);
  sim.setHome(new Vector3(...home));
  sim.reset();
  sim.arm();
  return sim;
}

function run(sim, seconds, sticks = {}, onStep = null) {
  const n = Math.round(seconds / SIM_DT);
  for (let i = 0; i < n; i++) {
    Object.assign(sim.sticks, { roll: 0, pitch: 0, yaw: 0, throttle: 0, climb: 0 }, sticks);
    if (sim.collision && i % 20 === 0) sim.updateGroundProbe();
    sim.step();
    if (onStep) onStep(sim, i * SIM_DT);
  }
}

function tiltDeg(sim) {
  const up = new Vector3(0, 1, 0).applyQuaternion(sim.physics.quaternion);
  return Math.acos(Math.max(-1, Math.min(1, up.y))) * DEG;
}

test('normal mode: altitude hold keeps altitude with neutral climb', () => {
  const sim = normalSim({ alt: 50 });
  run(sim, 2, { climb: 1 });          // spool up and establish a climb
  const h0 = sim.physics.position.y;
  assert.ok(h0 > 50, 'climb command climbs');
  run(sim, 6, { climb: 0 });
  const h1 = sim.physics.position.y;
  console.log('normal alt hold', h0.toFixed(2), '->', h1.toFixed(2));
  assert.ok(Math.abs(h1 - h0) < 1.5, `altitude drift ${(h1 - h0).toFixed(2)} m`);
  assert.ok(Math.abs(sim.physics.velocity.y) < 0.35, `vertical speed ${sim.physics.velocity.y.toFixed(2)}`);
});

test('normal mode: pitch is capped by maxPitch, roll by maxRoll', () => {
  const sim = normalSim({ alt: 120, assist: { maxPitch: 20, maxRoll: 25 } });
  run(sim, 2, { climb: 0.5 });
  let maxTiltPitch = 0, maxTiltRoll = 0;
  run(sim, 6, { pitch: 1 }, (s) => { maxTiltPitch = Math.max(maxTiltPitch, tiltDeg(s)); });
  console.log('pitch limit max tilt', maxTiltPitch.toFixed(1));
  assert.ok(maxTiltPitch > 14, `pitch command should reach a useful angle (${maxTiltPitch})`);
  assert.ok(maxTiltPitch < 26, `pitch overshoot beyond maxPitch+6° (${maxTiltPitch})`);

  run(sim, 6, { roll: 1 }, (s) => { maxTiltRoll = Math.max(maxTiltRoll, tiltDeg(s)); });
  console.log('roll limit max tilt', maxTiltRoll.toFixed(1));
  assert.ok(maxTiltRoll > 15, `roll command should reach a useful angle (${maxTiltRoll})`);
  assert.ok(maxTiltRoll < 32, `roll overshoot beyond maxRoll+7° (${maxTiltRoll})`);
});

test('normal mode: releasing the sticks brakes and position hold resists drift', () => {
  const sim = normalSim({ alt: 60 });
  run(sim, 2, { climb: 0.6 });
  run(sim, 3, { pitch: 0.6 });
  const moved = Math.hypot(sim.physics.position.x, sim.physics.position.z);
  assert.ok(moved > 1.5, `should have moved (${moved.toFixed(2)} m)`);
  run(sim, 7, {});
  const p1 = sim.physics.position.clone();
  const speed = Math.hypot(sim.physics.velocity.x, sim.physics.velocity.z);
  console.log('position hold speed', speed.toFixed(3), 'height', sim.physics.position.y.toFixed(1));
  assert.ok(speed < 0.4, `residual horizontal speed ${speed}`);
  run(sim, 4, {});
  const drift = Math.hypot(sim.physics.position.x - p1.x, sim.physics.position.z - p1.z);
  assert.ok(drift < 0.8, `position drift ${drift.toFixed(2)} m`);
});

test('normal mode: position hold can be disabled (braking only, no return to hold point)', () => {
  const sim = normalSim({ alt: 60, assist: { posHold: false } });
  run(sim, 2, { climb: 0.6 });
  run(sim, 3, { pitch: 0.6 });
  run(sim, 4, {});
  const v = Math.hypot(sim.physics.velocity.x, sim.physics.velocity.z);
  assert.ok(v < 0.5, `brakes without position hold (${v})`);
});

test('normal mode: return-to-home flies home, descends and disarms', () => {
  const sim = normalSim({ alt: 12, home: [0, 0, 0], ground: true });
  run(sim, 1.5, { climb: 0.8 });
  // move away from home
  run(sim, 3, { pitch: 0.8 });
  const away = Math.hypot(sim.physics.position.x, sim.physics.position.z);
  assert.ok(away > 2, `moved away (${away.toFixed(1)} m)`);
  sim.assist.requestRTH();
  run(sim, 25, {}, null);
  const dist = Math.hypot(sim.physics.position.x, sim.physics.position.z);
  console.log('RTH distance', dist.toFixed(2), 'alt', sim.physics.position.y.toFixed(2), 'armed', sim.fc.armed);
  assert.ok(dist < 2.5, `returned home (${dist.toFixed(2)} m)`);
  assert.ok(sim.physics.position.y < 1.5, 'landed');
  assert.equal(sim.fc.armed, false, 'disarmed after landing');
});

test('normal mode: switching modes clears assist throttle override and restarts safely', () => {
  const sim = normalSim({ alt: 40 });
  run(sim, 2, { climb: 0.5 });
  sim.setDroneMode('fpv');
  assert.equal(sim.fc.mode, 'acro');
  assert.equal(sim.fc.throttleOverride, null);
  sim.setDroneMode('normal');
  assert.equal(sim.fc.mode, 'assist');
  assert.equal(sim.assist.rth, 'off');
  assert.equal(sim.assist.landed, false);
});
