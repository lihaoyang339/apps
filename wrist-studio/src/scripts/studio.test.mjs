import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeNotification, decodeStudio } from '../src/protocol.ts'
import { Fusion, align, apply, mountAxes, norm, sub } from '../src/fusion.ts'
import { Recorder, analyze, csv, gestureFeatures, gestureScore, parseRecording, indexAt } from '../src/studio.ts'
const packet = new DataView(new ArrayBuffer(20))
packet.setUint8(0,0xa2);packet.setUint8(1,0x80);packet.setUint16(2,65535,true)
packet.setUint32(4,4294967280,true);packet.setInt16(12,16384,true);packet.setInt16(14,26200,true)
const frame=(i,angle=0)=>({timestamp:1000+i*20,deviceMs:i*20,
  acceleration:[0,Math.sin(angle),Math.cos(angle)],gyroscope:[angle===0?0:180,0,0]})
test('real packet formats, units and failures',()=>{
  assert.deepEqual(decodeNotification(packet,1001).gyroscope,[400,0,0])
  assert.deepEqual(decodeNotification(packet,1001).acceleration,[0,0,1])
  assert.equal(decodeNotification(packet,1001).sequence,65535)
  packet.setUint8(0,0xa1)
  assert.equal(decodeNotification(packet).gyroscope[0],200)
  packet.setUint8(1,1)
  assert.equal(decodeNotification(packet),null)
  const sample=decodeStudio({connected:true,sensorOk:true,timestamp:11.1,accel:[1,0,0],gyro:[7,5,1]})
  assert.equal(sample.timestamp,11100)
  assert.equal(decodeStudio({connected:true,timestamp:4,accel:[1,0,0],gyro:[null,null,null]}),null)
})
test('6D orientation stays finite during complete turns and timestamp wrap',()=>{
  const filter=new Fusion()
  filter.push({...frame(0),deviceMs:4294967280})
  const wrap=filter.push({...frame(1),deviceMs:4})
  assert.equal(wrap.gap,false)
  const f=new Fusion()
  f.push(frame(0))
  let r
  for(let i=1;i<=100;i++)r=f.push(frame(i,i*Math.PI/50))
  assert(Math.abs(r.pose[0])>.992)
  assert(Math.abs(Math.hypot(...r.pose)-1)<1e-9)
  assert.equal(f.push(frame(120)).gap,true)
  assert(norm(sub(apply(align([0,0,-1],[0,0,1]),[0,0,-1]),[0,0,1]))<1e-7)
  const axes=mountAxes([0,0,1],[-.5,0,.866],[0,-.5,.866])
  assert.deepEqual(axes[0].map(n=>n+0),[1,0,0])
  assert.equal(mountAxes([0,0,1],[-.5,0,.866],[0,.5,.866]),null)
})
test('recording pause, markers, CSV, validated round-trip, seek and analysis',()=>{
  const fusion=new Fusion()
  const rec=new Recorder('Test','ESP32-C3 IMU',false,fusion.calibration)
  for(let i=0;i<70;i++){if(i===20)rec.toggle();if(i===42)rec.toggle();rec.capture(fusion.push(frame(i,i*.04)))}
  rec.mark('end')
  const take=parseRecording(JSON.stringify(rec.finish()))
  assert.equal(take.frames.length,48)
  assert.equal(take.marks[0].text,'end')
  assert(take.samplingHz>=49)
  assert(csv(take).includes('qw,qx,qy,qz'))
  assert.equal(indexAt(take.frames,-1),0)
  assert.equal(indexAt(take.frames,20),take.frames.length-1)
  assert(analyze(take.frames,0,.35).peakGyro>100)
  assert.throws(()=>parseRecording('{"version":1,"frames":[]}'))
})
test('time-series match distinguishes the same and opposite actions',()=>{
  const f=new Fusion(),g=new Fusion()
  const original=Array.from({length:90},(_,i)=>f.push(frame(i,i*.025)))
  const opposite=Array.from({length:90},(_,i)=>g.push({...frame(i,-i*.025),gyroscope:[-180,0,0]}))
  const x=gestureFeatures(original),y=gestureFeatures(opposite)
  assert.equal(gestureScore(x,x),1)
  assert(gestureScore(x,y)<.2)
})
