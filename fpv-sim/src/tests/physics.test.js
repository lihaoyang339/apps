import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Quaternion, Euler } from 'three';
import { Simulation, SIM_HZ } from '../src/sim/Simulation.js';
import { actualRate, betaflightRate } from '../src/sim/Rates.js';
import { CollisionSystem } from '../src/world/CollisionSystem.js';

function run(sim, seconds, sticksFn) {
  const n = Math.round(seconds * SIM_HZ);
  for (let i = 0; i < n; i++) {
    if (sticksFn) Object.assign(sim.sticks, sticksFn(i / SIM_HZ, sim));
    sim.step();
  }
}

function airborne(alt = 20) {
  const sim = new Simulation();
  sim.setSpawn(new Vector3(0, alt, 0), 0);
  sim.reset();
  sim.arm();
  return sim;
}

test('actual rates hit centre/max', () => {
  assert.equal(actualRate(1, 180, 670, 0.5), 670);
  assert.equal(actualRate(-1, 180, 670, 0.5), -670);
  assert.equal(actualRate(0, 180, 670, 0.5), 0);
  // small deflection dominated by centre sensitivity
  assert.ok(Math.abs(actualRate(0.1, 180, 670, 0.5) - 18) < 3);
  // Betaflight rates: rc 1.0, super 0.7, full stick = 200/(1-0.7) = 666.7
  assert.ok(Math.abs(betaflightRate(1, 1.0, 0.7, 0) - 666.67) < 0.1);
});

test('hover throttle is in a plausible 5" range', () => {
  // binary search the throttle that holds altitude
  let lo = 0.1, hi = 0.6;
  for (let it = 0; it < 18; it++) {
    const mid = (lo + hi) / 2;
    const sim = airborne(50);
    sim.fc.mode = 'angle';
    run(sim, 1.5, () => ({ throttle: mid }));
    const vy = sim.physics.velocity.y;
    if (vy < 0) lo = mid; else hi = mid;
  }
  const hover = (lo + hi) / 2;
  console.log('hover throttle', hover.toFixed(3));
  assert.ok(hover > 0.2 && hover < 0.38, `hover ${hover}`);
});

test('motors spool up within tens of milliseconds', () => {
  const sim = airborne(50);
  run(sim, 0.3, () => ({ throttle: 0 }));
  const idle = sim.motors.averageRpm;
  run(sim, 0.06, () => ({ throttle: 1 }));
  const after60ms = sim.motors.averageRpm;
  console.log('idle rpm', idle.toFixed(0), 'after 60 ms', after60ms.toFixed(0));
  assert.ok(after60ms > 0.8 * 31500 * 0.95, `rpm ${after60ms}`);
});

test('acro: centred sticks hold attitude, no self-levelling', () => {
  const sim = airborne(100);
  sim.fc.mode = 'acro';
  // roll right for 0.25 s at full stick then release
  run(sim, 0.25, () => ({ roll: 0.35, throttle: 0.35 }));
  run(sim, 0.4, () => ({ roll: 0, throttle: 0.35 }));
  const e1 = new Euler().setFromQuaternion(sim.physics.quaternion, 'YXZ');
  run(sim, 0.5, () => ({ roll: 0, throttle: 0.35 }));
  const e2 = new Euler().setFromQuaternion(sim.physics.quaternion, 'YXZ');
  console.log('acro roll angle after release', (e1.z * 180 / Math.PI).toFixed(1), (e2.z * 180 / Math.PI).toFixed(1));
  assert.ok(Math.abs(e1.z) > 0.3, 'drone should be banked');
  assert.ok(Math.abs(e2.z - e1.z) < 0.05, 'acro must not self-level');
});

test('acro: full roll stick reaches max rate quickly (flip in < 0.8 s)', () => {
  const sim = airborne(100);
  run(sim, 0.2, () => ({ throttle: 0.4 }));
  let maxRate = 0;
  run(sim, 0.4, (t, s) => { maxRate = Math.max(maxRate, Math.abs(s.physics.omega.z)); return { roll: 1, throttle: 0.4 }; });
  const deg = (maxRate * 180) / Math.PI;
  console.log('peak roll rate deg/s', deg.toFixed(0));
  assert.ok(deg > 620 && deg < 715, `rate ${deg}`);
});

test('angle mode self-levels', () => {
  const sim = airborne(100);
  sim.fc.mode = 'angle';
  sim.physics.quaternion.setFromEuler(new Euler(0.6, 0, 0.8, 'YXZ'));
  run(sim, 1.0, () => ({ throttle: 0.3 }));
  const up = new Vector3(0, 1, 0).applyQuaternion(sim.physics.quaternion);
  console.log('angle mode up.y after 1 s', up.y.toFixed(4));
  assert.ok(up.y > 0.995);
});

test('angle mode holds commanded tilt', () => {
  const sim = airborne(100);
  sim.fc.mode = 'angle';
  run(sim, 1.0, () => ({ pitch: 1, throttle: 0.45 }));
  const fwd = new Vector3(0, 0, -1).applyQuaternion(sim.physics.quaternion);
  const tilt = Math.asin(-fwd.y) * 180 / Math.PI;
  console.log('angle-mode nose-down tilt', tilt.toFixed(1));
  assert.ok(Math.abs(tilt - 55) < 3);
});

test('top speed in fast forward flight is plausible', () => {
  const sim = airborne(300);
  sim.fc.mode = 'angle';
  sim.fc.pids.angleLimit = 72;
  run(sim, 12, () => ({ pitch: 1, throttle: 1 }));
  const hs = Math.hypot(sim.physics.velocity.x, sim.physics.velocity.z) * 3.6;
  console.log('top speed km/h', hs.toFixed(0), 'vy', sim.physics.velocity.y.toFixed(1));
  assert.ok(hs > 100 && hs < 190, `speed ${hs}`);
});

test('battery drains and sags under load', () => {
  const sim = airborne(500);
  const v0 = sim.battery.voltage;
  run(sim, 2, () => ({ throttle: 1 }));
  console.log('full throttle current A', sim.battery.current.toFixed(0), 'V', sim.battery.voltage.toFixed(2), 'from', v0.toFixed(2));
  assert.ok(sim.battery.current > 60 && sim.battery.current < 200);
  assert.ok(sim.battery.voltage < v0 - 1);
  assert.ok(sim.battery.mAhUsed > 20);
});

test('ground contact: resting drone does not sink or bounce', () => {
  const sim = new Simulation();
  const col = new CollisionSystem();
  col.addPlane(0);
  sim.collision = col;
  sim.setSpawn(new Vector3(0, 0.2, 0), 0);
  sim.reset();
  run(sim, 2, () => ({ throttle: 0 }));
  const y = sim.physics.position.y;
  console.log('rest height', y.toFixed(4), 'speed', sim.speed.toFixed(4));
  assert.ok(y > 0.02 && y < 0.06);
  assert.ok(sim.speed < 0.05);
});

test('takeoff from the ground works', () => {
  const sim = new Simulation();
  const col = new CollisionSystem();
  col.addPlane(0);
  sim.collision = col;
  sim.setSpawn(new Vector3(0, 0.05, 0), 0);
  sim.reset();
  run(sim, 0.5, () => ({ throttle: 0 }));
  sim.arm();
  run(sim, 1.5, () => ({ throttle: 0.5 }));
  console.log('altitude after 1.5 s at 50%', sim.altitude.toFixed(2));
  assert.ok(sim.altitude > 3);
  assert.equal(sim.crashed, false);
});

test('fast impact into a wall: no tunnelling, crash detected', () => {
  const sim = airborne(5);
  const col = new CollisionSystem();
  col.addBox(new Vector3(0, 5, -20), new Vector3(10, 10, 0.25));
  sim.collision = col;
  sim.physics.velocity.set(0, 0, -40);
  sim.sticks.throttle = 0.25;
  sim.fc.mode = 'angle';
  run(sim, 1.0, () => ({ throttle: 0.25 }));
  console.log('z after impact', sim.physics.position.z.toFixed(2), 'crashed', sim.crashed);
  assert.ok(sim.physics.position.z > -19.8, 'must not pass through the wall');
  assert.equal(sim.crashed, true);
});

test('thin pole: prop strike at speed is caught', () => {
  const sim = airborne(5);
  const col = new CollisionSystem();
  col.addCapsule(new Vector3(0.1, 0, -15), new Vector3(0.1, 20, -15), 0.03);
  sim.collision = col;
  sim.physics.velocity.set(0, 0, -45);
  run(sim, 0.6, () => ({ throttle: 0.3 }));
  console.log('thin pole z', sim.physics.position.z.toFixed(2), 'crashed', sim.crashed);
  assert.equal(sim.crashed, true);
});

test('gentle touch is not a crash', () => {
  const sim = airborne(2);
  const col = new CollisionSystem();
  col.addBox(new Vector3(0, 2, -3), new Vector3(10, 10, 0.25));
  sim.collision = col;
  sim.fc.mode = 'angle';
  sim.physics.velocity.set(0, 0, -2);
  run(sim, 2, () => ({ throttle: 0.28 }));
  assert.equal(sim.crashed, false);
});

test('reset clears velocities and motor state', () => {
  const sim = airborne(30);
  run(sim, 1, () => ({ throttle: 1, roll: 1 }));
  sim.reset();
  assert.equal(sim.physics.velocity.length(), 0);
  assert.equal(sim.physics.omega.length(), 0);
  assert.equal(sim.motors.averageRpm, 0);
  assert.equal(sim.fc.armed, false);
  assert.equal(sim.fc.iterm[0], 0);
});

test('heightfield collision matches triangulation', () => {
  const col = new CollisionSystem();
  const nx = 3, nz = 3;
  const h = new Float32Array([0, 0, 0, 0, 1, 0, 0, 0, 0]);
  col.addHeightfield(h, nx, nz, 0, 0, 1);
  const hf = col.global[0];
  assert.equal(col.heightfieldAt(hf, 1, 1), 1);
  assert.equal(col.heightfieldAt(hf, 0.5, 0.5), 0.5);
  const d = col.raycast(new Vector3(1, 5, 1), new Vector3(0, -1, 0), 10);
  assert.ok(Math.abs(d - 4) < 0.01);
});
