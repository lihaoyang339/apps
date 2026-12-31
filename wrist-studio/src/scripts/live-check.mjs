import { decodeStudio } from '../src/protocol.ts'

const seconds = Number(process.argv[2] || 60)
const controller = new AbortController()
const start = performance.now()
let last, first, frames = 0, maxGap = 0, status, interruptions = 0
const timer = setTimeout(()=>controller.abort(),seconds*1000)
try {
  const response = await fetch('http://127.0.0.1:8777/events',{signal:controller.signal})
  if(!response.ok)throw new Error('Unable to attach to Studio')
  let pending=''
  for await (const text of response.body.pipeThrough(new TextDecoderStream())) {
    pending+=text
    let end
    while((end=pending.indexOf('\n'))>=0){
      const line=pending.slice(0,end);pending=pending.slice(end+1)
      if(!line.startsWith('data: '))continue
      status=JSON.parse(line.slice(6))
      const frame=decodeStudio(status)
      if(!frame){interruptions++;continue}
      if(!first)first=frame
      if(last?.timestamp===frame.timestamp)continue
      if(last)maxGap=Math.max(maxGap,frame.timestamp-last.timestamp)
      last=frame;frames++
    }
  }
}catch(error){if(!controller.signal.aborted)throw error}
finally{clearTimeout(timer)}
const elapsed=(performance.now()-start)/1000
const result={elapsed_s:elapsed.toFixed(1),frames,receive_hz:(frames/elapsed).toFixed(1),max_gap_ms:maxGap.toFixed(1),
  bridge_interruptions:interruptions,device_drops:status?.droppedFrames??null,protocol:status?.protocol??null}
console.log(JSON.stringify(result))
if(!first||frames<elapsed*40||interruptions||maxGap>750)process.exitCode=1
