// Stick-to-rate curves. Formulas follow the publicly documented Betaflight
// rate models (Betaflight is GPL-3; this is an independent implementation of
// the math, no code copied). Output in deg/s.

const RC_RATE_INCREMENTAL = 14.54;

export function betaflightRate(x, rcRate, superRate, expo) {
  const ax = Math.abs(x);
  let cmd = x;
  if (expo) cmd = x * ax * ax * ax * expo + x * (1 - expo);
  let rc = rcRate;
  if (rc > 2) rc += RC_RATE_INCREMENTAL * (rc - 2);
  let rate = 200 * rc * cmd;
  if (superRate) {
    const factor = 1 / Math.min(1, Math.max(0.01, 1 - ax * superRate));
    rate *= factor;
  }
  return rate;
}

// Betaflight "Actual" rates: centre sensitivity and max rate in deg/s, expo 0..1.
export function actualRate(x, center, max, expo) {
  const ax = Math.abs(x);
  const x5 = x * x * x * x * x;
  const expof = ax * (x5 * expo + x * (1 - expo));
  const stickMovement = Math.max(0, max - center);
  return x * center + stickMovement * expof;
}

export const DEFAULT_RATES = {
  type: 'actual',
  roll: { center: 180, max: 670, expo: 0.5 },
  pitch: { center: 180, max: 670, expo: 0.5 },
  yaw: { center: 160, max: 500, expo: 0.35 },
  // Betaflight-style alternative, used when type === 'betaflight'
  bf: {
    roll: { rcRate: 1.0, superRate: 0.7, expo: 0.0 },
    pitch: { rcRate: 1.0, superRate: 0.7, expo: 0.0 },
    yaw: { rcRate: 1.0, superRate: 0.65, expo: 0.0 },
  },
};

export function rateFor(axis, x, rates) {
  if (rates.type === 'betaflight') {
    const r = rates.bf[axis];
    return betaflightRate(x, r.rcRate, r.superRate, r.expo);
  }
  const r = rates[axis];
  return actualRate(x, r.center, r.max, r.expo);
}

export function maxRateFor(axis, rates) {
  return Math.abs(rateFor(axis, 1, rates));
}
