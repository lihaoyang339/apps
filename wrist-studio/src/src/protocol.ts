export type Vec = [number, number, number]
export type Quat = [number, number, number, number] // w, x, y, z
export interface SensorFrame {
  timestamp: number
  acceleration: Vec
  gyroscope: Vec
  deviceMs?: number
  rawAcceleration?: Vec
  rawGyroscope?: Vec
  sequence?: number
}
export const SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e'
export const TELEMETRY = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'
export const IMU_NAME = 'ESP32-C3 IMU'

export function vector(value: unknown): value is Vec {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)
}
export function valid(frame: SensorFrame) {
  return Number.isFinite(frame.timestamp) && vector(frame.acceleration) && vector(frame.gyroscope)
    && frame.acceleration.every(x => Math.abs(x) <= 5) && frame.gyroscope.every(x => Math.abs(x) <= 600)
}
export function decodeNotification(bytes: DataView, timestamp = Date.now()): SensorFrame | null {
  const version = bytes.byteLength === 20 ? bytes.getUint8(0) : 0
  if (version === 0xa1 || version === 0xa2) {
    const status = bytes.getUint8(1)
    if (status & 0x7f) return null
    const rawAcceleration = [8, 10, 12].map(i => bytes.getInt16(i, true)) as Vec
    const gyroCounts = [14, 16, 18].map(i => bytes.getInt16(i, true)) as Vec
    const result: SensorFrame = {
      timestamp, deviceMs: bytes.getUint32(4, true), sequence: bytes.getUint16(2, true),
      rawAcceleration, acceleration: rawAcceleration.map(x => x / 16384) as Vec,
      gyroscope: gyroCounts.map(x => x / (version === 0xa2 ? 65.5 : 131)) as Vec,
      ...(status & 0x80 ? {} : { rawGyroscope: gyroCounts })
    }
    return valid(result) ? result : null
  }
  const fields = Object.fromEntries(new TextDecoder().decode(bytes).trim().split(',').map(pair => pair.split('=')))
  if (fields.ok !== undefined && Number(fields.ok) !== 1) return null
  const result: SensorFrame = {
    timestamp, acceleration: ['x','y','z'].map(k => Number(fields[k])) as Vec,
    gyroscope: ['gx','gy','gz'].map(k => Number(fields[k])) as Vec
  }
  return valid(result) ? result : null
}

export function decodeStudio(state: any): SensorFrame | null {
  if (!state?.connected || state.sensorOk === false) return null
  const result: SensorFrame = {
    timestamp: state.timestamp * 1000, deviceMs: state.deviceSampleMs ?? undefined,
    acceleration: state.accel, gyroscope: state.gyro,
    rawAcceleration: vector(state.raw) ? state.raw : undefined,
    rawGyroscope: vector(state.gyroRaw) ? state.gyroRaw : undefined
  }
  return valid(result) ? result : null
}
