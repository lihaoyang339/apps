// Physical parameters for a 5-inch FPV quadcopter.
// Units: SI (kg, m, s, N, rad). Values are plausible starting points for a
// 6S 5" freestyle build, not a validated model of a specific aircraft.

export const DRONE_PRESETS = {
  freestyle6s: {
    label: '5" Freestyle — 6S 1950KV',
    mass: 0.65,                 // all-up weight incl. battery
    armLength: 0.1125,          // motor-to-centre (225 mm motor-to-motor diagonal)
    inertia: [0.0018, 0.0032, 0.0020], // Ixx (pitch), Iyy (yaw), Izz (roll), body frame
    maxThrustPerMotor: 16.5,    // N, static, full fresh pack (~1.68 kgf)
    maxRpm: 31500,              // loaded full-throttle RPM at 25.2 V
    torqueToThrust: 0.0125,     // m, prop drag torque / thrust
    rotorInertia: 2.6e-6,       // kg m^2, prop + bell
    motorTauUp: 0.022,          // s, spool-up time constant
    motorTauDown: 0.030,        // s, spool-down (active braking)
    motorMaxAccel: 70000,       // rad/s^2 current-limited slew
    propPitch: 0.0762,          // m per rev (3.0")
    propRadius: 0.0648,         // m (5.1")
    inflowGain: 1.75,           // effective pitch-speed multiplier (empirical)
    dragArea: [0.012, 0.022, 0.009], // Cd*A (m^2) along body x (side), y (top), z (front)
    rotorDrag: 0.11,            // N per m/s planar velocity at hover RPM
    angularDamping: 2.0e-4,     // N m per rad/s
    cells: 6,
    capacityAh: 1.1,
    cellResistance: 0.0045,     // ohm per cell
    avionicsCurrent: 0.7,       // A (FC + digital VTX + RX)
    motorEfficiency: 0.78,
    cameraOffset: [0, 0.028, -0.052], // FPV camera position in body frame (x right, y up, z back)
  },
  race6s: {
    label: '5" Race — 6S 2100KV, light',
    mass: 0.56,
    armLength: 0.1125,
    inertia: [0.0015, 0.0027, 0.0016],
    maxThrustPerMotor: 17.5,
    maxRpm: 33500,
    torqueToThrust: 0.0120,
    rotorInertia: 2.3e-6,
    motorTauUp: 0.019,
    motorTauDown: 0.026,
    motorMaxAccel: 80000,
    propPitch: 0.0864,
    propRadius: 0.0635,
    inflowGain: 1.75,
    dragArea: [0.010, 0.018, 0.008],
    rotorDrag: 0.10,
    angularDamping: 1.8e-4,
    cells: 6,
    capacityAh: 1.0,
    cellResistance: 0.0045,
    avionicsCurrent: 0.6,
    motorEfficiency: 0.78,
    cameraOffset: [0, 0.026, -0.05],
  },
  freestyle4s: {
    label: '5" Freestyle — 4S 2550KV',
    mass: 0.62,
    armLength: 0.1125,
    inertia: [0.0018, 0.0031, 0.0019],
    maxThrustPerMotor: 14.0,
    maxRpm: 30000,
    torqueToThrust: 0.0125,
    rotorInertia: 2.6e-6,
    motorTauUp: 0.026,
    motorTauDown: 0.034,
    motorMaxAccel: 60000,
    propPitch: 0.0762,
    propRadius: 0.0648,
    inflowGain: 1.75,
    dragArea: [0.012, 0.022, 0.009],
    rotorDrag: 0.11,
    angularDamping: 2.0e-4,
    cells: 4,
    capacityAh: 1.5,
    cellResistance: 0.005,
    avionicsCurrent: 0.7,
    motorEfficiency: 0.78,
    cameraOffset: [0, 0.028, -0.052],
  },
};

export const AIR_DENSITY = 1.225;
export const GRAVITY = 9.81;
export const CELL_FULL_VOLTAGE = 4.2;

// Builds the runtime config from a preset plus user overrides (from Drone Setup).
export function buildDroneConfig(presetId = 'freestyle6s', overrides = {}) {
  const base = DRONE_PRESETS[presetId] || DRONE_PRESETS.freestyle6s;
  const cfg = { ...base, ...overrides, presetId };
  cfg.massScale = cfg.mass / base.mass;
  // Inertia scales roughly with mass when the user changes AUW.
  cfg.inertia = base.inertia.map((v) => v * cfg.massScale);
  const omegaMax = (cfg.maxRpm * 2 * Math.PI) / 60;
  cfg.omegaMax = omegaMax;
  cfg.kThrust = cfg.maxThrustPerMotor / (omegaMax * omegaMax);
  cfg.nominalVoltage = cfg.cells * CELL_FULL_VOLTAGE;
  const a = cfg.armLength * Math.SQRT1_2;
  cfg.motorArm = a;
  // Betaflight Quad-X numbering, props-in: 1 RR (CW), 2 FR (CCW), 3 RL (CCW), 4 FL (CW).
  // Body frame: x right, y up, z back. spin = +1 for CW seen from above.
  cfg.motors = [
    { x: a, z: a, spin: 1 },
    { x: a, z: -a, spin: -1 },
    { x: -a, z: a, spin: -1 },
    { x: -a, z: -a, spin: 1 },
  ];
  const weight = cfg.mass * GRAVITY;
  cfg.hoverThrustFraction = weight / (4 * cfg.maxThrustPerMotor);
  cfg.hoverOmega = Math.sqrt(weight / 4 / cfg.kThrust);
  return cfg;
}
