import type { SensorFrame, Vec, Quat } from './protocol.ts'
export const zero: Vec = [0,0,0]
export const identity: Quat = [1,0,0,0]
export const norm = (a: Vec) => Math.hypot(...a)
export const dot = (a: Vec,b: Vec) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
export const add = (a: Vec,b: Vec): Vec => [a[0]+b[0],a[1]+b[1],a[2]+b[2]]
export const scale = (a: Vec,k: number): Vec => [a[0]*k,a[1]*k,a[2]*k]
export const sub = (a: Vec,b: Vec): Vec => add(a,scale(b,-1))
export const cross = (a: Vec,b: Vec): Vec => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
export const unit = (a: Vec): Vec => scale(a,1/Math.max(norm(a),1e-12))
export const inverse = ([w,x,y,z]: Quat): Quat => [w,-x,-y,-z]
export function multiply([a,b,c,d]: Quat,[w,x,y,z]: Quat): Quat {
  return [a*w-b*x-c*y-d*z,a*x+b*w+c*z-d*y,a*y-b*z+c*w+d*x,a*z+b*y-c*x+d*w]
}
export function apply([w,x,y,z]: Quat,v: Vec): Vec {
  const axis: Vec = [x,y,z], twice = scale(cross(axis,v),2)
  return add(v,add(scale(twice,w),cross(axis,twice)))
}
export const normalizeQuat = (q: Quat) => q.map(v => v/Math.hypot(...q)) as Quat
export function turn(v: Vec): Quat {
  const angle = norm(v)
  return angle > 1e-10 ? [Math.cos(angle/2),...scale(v,Math.sin(angle/2)/angle)] : [...identity]
}
export function angles([w,x,y,z]: Quat): Vec {
  const deg = 180/Math.PI
  return [
    Math.atan2(2*(w*x+y*z),1-2*(x*x+y*y))*deg,
    Math.asin(Math.max(-1,Math.min(1,2*(w*y-z*x))))*deg,
    Math.atan2(2*(w*z+x*y),1-2*(y*y+z*z))*deg
  ]
}
export function align(a: Vec,b: Vec): Quat {
  a=unit(a); b=unit(b)
  const d=dot(a,b)
  if (d < -0.99999) return turn(scale(unit(cross(a,Math.abs(a[0])<0.8?[1,0,0]:[0,1,0])),Math.PI))
  return normalizeQuat([1+d,...cross(a,b)])
}

export interface Calibration {
  bias: Vec
  offset: Vec
  gain: Vec
  neutral?: Quat
  alignment: Quat
  axes?: [Vec,Vec,Vec]
}
export const defaultCalibration = (): Calibration => ({
  bias:[0,0,0], offset:[0,0,0], gain:[1,1,1], alignment:[...identity]
})
export interface MotionFrame extends SensorFrame {
  corrected: Vec
  pose: Quat
  worldPose: Quat
  euler: Vec
  stationary: boolean
  bias: Vec
  gap: boolean
}
export function mountAxes(neutral: Vec, forwardDown: Vec, leftDown: Vec): [Vec,Vec,Vec] | null {
  const up=unit(neutral)
  const f=unit(sub(scale(up,dot(forwardDown,up)),forwardDown))
  const l=unit(sub(scale(up,dot(leftDown,up)),leftDown))
  const left=unit(cross(up,f))
  return norm(f)>0.9 && dot(left,l)>0.68 ? [f,left,up] : null
}
export class Fusion {
  calibration: Calibration
  q: Quat = [...identity]
  private previous?: SensorFrame
  private quiet = 0
  private gravity = 1
  bias: Vec
  constructor(calibration: Calibration = defaultCalibration()) {
    this.calibration=calibration
    this.bias=[...calibration.bias]
  }
  configure(value: Calibration) {
    this.calibration=value
    this.bias=[...value.bias]
  }
  push(frame: SensorFrame): MotionFrame {
    const prev=this.previous, {offset,gain}=this.calibration
    const corrected=frame.acceleration.map((v,i)=>(v-offset[i])*gain[i]) as Vec
    const magnitude=norm(corrected), up:Vec=[0,0,1]
    const dt=prev?.deviceMs!==undefined && frame.deviceMs!==undefined
      ? ((frame.deviceMs-prev.deviceMs)|0)/1000 : prev ? (frame.timestamp-prev.timestamp)/1000 : 0
    const gap=Boolean(prev && (dt<0 || dt>0.16))
    if (!prev && magnitude>0.4) {
      const neutral=this.calibration.neutral
      this.q=neutral?normalizeQuat(multiply(neutral,align(corrected,apply(inverse(neutral),up)))):align(corrected,up)
      this.gravity=Math.max(0.75,Math.min(1.25,magnitude))
    }
    const gyro=sub(frame.gyroscope,this.bias), rate=norm(gyro)
    if (dt>0 && !gap) {
      const predicted=apply(inverse(this.q),up)
      const still=rate<2.2 && magnitude>0.6 && Math.abs(magnitude-this.gravity)<0.065
        && dot(unit(corrected),predicted)>0.993
      this.quiet=still?this.quiet+dt:0
      if (this.quiet>0.30) {
        this.bias=add(this.bias,scale(gyro,-Math.expm1(-dt/4)))
        this.gravity+=(magnitude-this.gravity)*(-Math.expm1(-dt/4))
      } else {
        const trust=Math.max(0,1-Math.abs(magnitude-this.gravity)/0.22)/(1+(rate/70)**2)
        const error=magnitude>0.45?cross(unit(corrected),predicted):zero
        this.q=normalizeQuat(multiply(this.q,turn(scale(add(scale(gyro,Math.PI/180),scale(error,2.6*trust)),dt))))
      }
    } else if (gap) this.quiet=0
    this.previous=frame
    const relative=multiply(inverse(this.calibration.neutral??identity),this.q)
    const axes=this.calibration.axes
    const v=relative.slice(1) as Vec
    const pose=normalizeQuat(multiply(axes?[relative[0],...axes.map(axis=>dot(axis,v)) as Vec]:relative,this.calibration.alignment))
    return {...frame,corrected,pose,worldPose:[...this.q],euler:angles(pose),stationary:this.quiet>0.30,bias:[...this.bias],gap}
  }
}
