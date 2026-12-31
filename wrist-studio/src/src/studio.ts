import { angles, dot, norm, sub } from './fusion.ts'
import type { Calibration, MotionFrame } from './fusion.ts'
import { valid, vector } from './protocol.ts'
import type { Vec } from './protocol.ts'
export interface Entry extends MotionFrame { t:number }
export interface Recording {
  version:1
  name:string
  created:string
  source:string
  simulated:boolean
  calibration:Calibration
  samplingHz:number
  marks:{t:number,text:string}[]
  frames:Entry[]
}
export class Recorder {
  data:Recording
  paused=false
  private previous?:number
  private time=0
  constructor(name:string,source:string,simulated:boolean,calibration:Calibration) {
    this.data={version:1,name,created:new Date().toISOString(),source,simulated,calibration:structuredClone(calibration),samplingHz:0,marks:[],frames:[]}
  }
  capture(frame:MotionFrame) {
    if(this.paused)return
    if(this.previous!==undefined)this.time+=Math.max(0,(frame.timestamp-this.previous)/1000)
    this.previous=frame.timestamp
    this.data.frames.push({...frame,t:this.time})
  }
  toggle() {this.paused=!this.paused;this.previous=undefined}
  mark(text:string) {if(text.trim())this.data.marks.push({t:this.time,text:text.trim()})}
  finish(){
    const frames=this.data.frames
    if(frames.length>1&&this.time>0)this.data.samplingHz=(frames.length-1)/this.time
    return this.data
  }
}
export function parseRecording(text:string):Recording {
  const r=JSON.parse(text)
  if(r?.version!==1||typeof r.name!=='string'||!Array.isArray(r.frames)||r.frames.length<1
    ||r.frames.some((f:any,i:number)=>!valid(f)||!Number.isFinite(f.t)||f.t<0||(i>0&&f.t<r.frames[i-1].t)
      ||!Array.isArray(f.pose)||f.pose.length!==4||!f.pose.every(Number.isFinite)||Math.hypot(...f.pose)<.01)){
    throw new Error('Invalid motion recording')
  }
  r.marks=Array.isArray(r.marks)?r.marks.filter((m:any)=>typeof m?.text==='string'&&Number.isFinite(m.t)):[]
  for(const f of r.frames){if(!vector(f.euler))f.euler=angles(f.pose)}
  return r
}
export function csv(recording:Recording) {
  const header='time_s,timestamp_ms,ax_g,ay_g,az_g,gx_deg_s,gy_deg_s,gz_deg_s,qw,qx,qy,qz,raw_ax,raw_ay,raw_az,raw_gx,raw_gy,raw_gz,stationary'
  return [header,...recording.frames.map(f=>[f.t,f.timestamp,...f.acceleration,...f.gyroscope,...f.pose,
    ...(f.rawAcceleration??['','','']),...(f.rawGyroscope??['','','']),f.stationary?1:0].join(','))].join('\n')
}
export function indexAt(frames:Entry[],t:number) {
  let left=0,right=frames.length-1
  while(left<right){const middle=Math.ceil((left+right)/2);if(frames[middle].t<=t)left=middle;else right=middle-1}
  return left
}
export function analyze(input:Entry[],low=0,high=Infinity){
  const frames=input.filter(f=>f.t>=low&&f.t<=high)
  if(frames.length<2)return null
  const duration=frames.at(-1)!.t-frames[0].t
  let stationary=0,peakGyro=0,peakAccel=0,amount=0,jerk=0,jcount=0,onsets=0,active=false,positive=0,negative=0
  for(let i=0;i<frames.length;i++){
    const f=frames[i], speed=norm(f.gyroscope), previous=frames[i-1], dt=previous?f.t-previous.t:0
    peakGyro=Math.max(peakGyro,speed);peakAccel=Math.max(peakAccel,norm(f.acceleration))
    if(f.stationary)stationary+=dt
    if(f.gap)continue
    amount+=speed*dt
    const yaw=f.gyroscope[2]
    if(yaw>=0)positive+=yaw*dt;else negative-=yaw*dt
    if(!active&&speed>22){active=true;onsets++}
    else if(active&&speed<10)active=false
    if(previous&&dt>.002&&dt<.16){jerk+=norm(sub(f.gyroscope,previous.gyroscope))**2/dt**2;jcount++}
  }
  const base=frames[0].pose
  const range=frames.reduce((max,f)=>Math.max(max,2*Math.acos(Math.min(1,Math.abs(
    base.reduce((sum,value,i)=>sum+value*f.pose[i],0)
  )))*180/Math.PI),0)
  return {duration,stationary,peakGyro,peakAccel,amount,range,frequency:duration>0?onsets/duration:0,
    jerk:jcount?Math.sqrt(jerk/jcount):0,positive,negative,frames:frames.length}
}
export interface Gesture { name:string; examples:number[][][] }
export function gestureFeatures(frames:MotionFrame[], samples=18) {
  if(frames.length<8)return []
  const total=frames.at(-1)!.timestamp-frames[0].timestamp
  let j=0
  return Array.from({length:samples},(_,i)=>{
    const t=frames[0].timestamp+total*i/(samples-1)
    while(j<frames.length-2&&frames[j+1].timestamp<t)j++
    const a=frames[j],b=frames[j+1],weight=Math.max(0,Math.min(1,(t-a.timestamp)/Math.max(1,b.timestamp-a.timestamp)))
    return [...a.gyroscope.map((v,k)=>(v+(b.gyroscope[k]-v)*weight)/130),
      ...a.acceleration.map((v,k)=>(v+(b.acceleration[k]-v)*weight-frames[0].acceleration[k])/.34)]
  })
}
export function gestureScore(a:number[][],b:number[][]) {
  if(!a.length||!b.length)return 0
  let old=Array(b.length+1).fill(Infinity);old[0]=0
  for(let i=0;i<a.length;i++){
    const row=Array(b.length+1).fill(Infinity)
    for(let j=Math.max(0,i-3);j<Math.min(b.length,i+4);j++){
      const distance=a[i].reduce((sum,value,k)=>sum+(value-b[j][k])**2,0)/6
      row[j+1]=distance+Math.min(old[j],old[j+1],row[j])
    }
    old=row
  }
  return Math.exp(-2.9*Math.sqrt(old[b.length]/Math.max(a.length,b.length)))
}
