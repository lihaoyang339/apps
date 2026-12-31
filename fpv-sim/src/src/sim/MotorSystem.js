// Four brushless motors with first-order spool dynamics, thrust/torque from
// rotor speed, and electrical current draw.

export class MotorSystem {
  constructor(cfg) {
    this.omega = new Float64Array(4);      // rad/s
    this.omegaCmd = new Float64Array(4);
    this.omegaDot = new Float64Array(4);
    this.thrust = new Float64Array(4);     // N
    this.yawTorque = new Float64Array(4);  // N m about body +Y
    this.configure(cfg);
  }

  configure(cfg) {
    this.cfg = cfg;
  }

  reset() {
    this.omega.fill(0);
    this.omegaCmd.fill(0);
    this.omegaDot.fill(0);
    this.thrust.fill(0);
    this.yawTorque.fill(0);
  }

  // Max achievable rotor speed scales with loaded pack voltage.
  omegaMaxAt(voltage) {
    return this.cfg.omegaMax * Math.max(0.3, voltage / this.cfg.nominalVoltage);
  }

  // outputs: motor command 0..1 (ESC throttle), already linearized by the FC.
  // efficiency: per-step thrust multiplier from aerodynamics (inflow, ground effect, propwash).
  step(outputs, voltage, efficiency, dt) {
    const cfg = this.cfg;
    const omegaMax = this.omegaMaxAt(voltage);
    let powerMech = 0;
    for (let i = 0; i < 4; i++) {
      const target = outputs[i] * omegaMax;
      this.omegaCmd[i] = target;
      const w = this.omega[i];
      const tau = target > w ? cfg.motorTauUp : cfg.motorTauDown;
      let wDot = (target - w) / tau;
      if (wDot > cfg.motorMaxAccel) wDot = cfg.motorMaxAccel;
      else if (wDot < -cfg.motorMaxAccel * 1.4) wDot = -cfg.motorMaxAccel * 1.4;
      let wNew = w + wDot * dt;
      if (wNew < 0) wNew = 0;
      this.omegaDot[i] = (wNew - w) / dt;
      this.omega[i] = wNew;
      const staticThrust = cfg.kThrust * wNew * wNew;
      const eff = efficiency[i];
      this.thrust[i] = staticThrust * eff;
      // Prop torque falls off with inflow more slowly than thrust does.
      const dragTorque = cfg.torqueToThrust * staticThrust * (0.55 + 0.45 * Math.min(1.2, eff));
      const spin = cfg.motors[i].spin;
      // Prop drag reaction plus rotor-acceleration reaction, both opposite to prop spin.
      this.yawTorque[i] = spin * (dragTorque + cfg.rotorInertia * this.omegaDot[i]);
      powerMech += dragTorque * wNew;
    }
    const spinning = this.omega[0] + this.omega[1] + this.omega[2] + this.omega[3] > 1;
    const idleLoss = spinning ? 6 : 0;
    const powerElec = powerMech / cfg.motorEfficiency + idleLoss;
    return powerElec / Math.max(voltage, 1) + cfg.avionicsCurrent;
  }

  get averageRpm() {
    return ((this.omega[0] + this.omega[1] + this.omega[2] + this.omega[3]) / 4) * 60 / (2 * Math.PI);
  }

  rpm(i) {
    return (this.omega[i] * 60) / (2 * Math.PI);
  }

  // Net rotor angular momentum about body +Y (props spin about -Y when CW from above).
  rotorMomentumY() {
    let h = 0;
    for (let i = 0; i < 4; i++) h -= this.cfg.motors[i].spin * this.cfg.rotorInertia * this.omega[i];
    return h;
  }
}
