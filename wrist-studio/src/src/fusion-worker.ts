import { Fusion } from './fusion'
import { valid } from './protocol'
import type { SensorFrame } from './protocol'
import type { Calibration } from './fusion'
let filter=new Fusion()
self.onmessage=({data}:{data:{reset?:boolean, calibration?:Calibration, frame?:SensorFrame}})=>{
  if(data.reset) filter=new Fusion(data.calibration)
  else if(data.calibration) filter.configure(data.calibration)
  if(data.frame && valid(data.frame)) self.postMessage(filter.push(data.frame))
}
