// LiPo pack model: open-circuit voltage from state of charge, ohmic sag, coulomb counting.

const OCV_TABLE = [
  [0.0, 3.2], [0.05, 3.4], [0.1, 3.55], [0.2, 3.66], [0.3, 3.71], [0.4, 3.75],
  [0.5, 3.79], [0.6, 3.84], [0.7, 3.9], [0.8, 3.98], [0.9, 4.08], [1.0, 4.2],
];

export function cellOCV(soc) {
  const s = Math.min(1, Math.max(0, soc));
  for (let i = 1; i < OCV_TABLE.length; i++) {
    const [s1, v1] = OCV_TABLE[i];
    if (s <= s1) {
      const [s0, v0] = OCV_TABLE[i - 1];
      return v0 + ((s - s0) / (s1 - s0)) * (v1 - v0);
    }
  }
  return 4.2;
}

export class Battery {
  constructor(cfg) {
    this.configure(cfg);
    this.reset();
  }

  configure(cfg) {
    this.cells = cfg.cells;
    this.capacityAh = cfg.capacityAh;
    this.cellResistance = cfg.cellResistance;
  }

  reset(soc = 1) {
    this.soc = soc;
    this.current = 0;
    this.mAhUsed = 0;
    this.voltage = this.cells * cellOCV(soc);
    this.minCellVoltage = cellOCV(soc);
  }

  // Internal resistance rises as the pack empties.
  get resistance() {
    return this.cells * this.cellResistance * (1 + 0.8 * (1 - this.soc) * (1 - this.soc));
  }

  get openCircuitVoltage() {
    return this.cells * cellOCV(this.soc);
  }

  // current in amps for this step
  step(current, dt) {
    this.current = current;
    const used = (current * dt) / 3600;
    this.soc = Math.max(0, this.soc - used / this.capacityAh);
    this.mAhUsed += used * 1000;
    this.voltage = Math.max(this.cells * 2.8, this.openCircuitVoltage - current * this.resistance);
    const cell = this.voltage / this.cells;
    // Sag-filtered minimum for warnings: ignore brief spikes.
    this.minCellVoltage += (cell - this.minCellVoltage) * Math.min(1, dt * 2);
  }

  get cellVoltage() {
    return this.voltage / this.cells;
  }

  get percent() {
    return Math.round(this.soc * 100);
  }
}
