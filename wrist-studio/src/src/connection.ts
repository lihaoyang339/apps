import { decodeNotification, decodeStudio, IMU_NAME, SERVICE, TELEMETRY } from './protocol'
import type { SensorFrame } from './protocol'
export interface LinkState {
  kind: 'offline'|'bridge'|'ble'|'simulation'
  status: string
  name: string
  receivedHz?: number
  sensorHz?: number
  lost?: number
  received?: number
  ageMs?: number
  battery?: number
}
export class SensorConnection {
  private generation=0
  private dispose?:()=>void
  private last=0
  constructor(private frame:(frame:SensorFrame)=>void,private status:(state:LinkState)=>void) {}
  stop() {
    this.generation++
    this.dispose?.(); this.dispose=undefined
    this.status({kind:'offline',status:'Disconnected',name:'—'})
  }
  bridge() {
    this.stop()
    const token=this.generation
    if(!window.desktop) return
    const unsubscribe=window.desktop.bridgeFrame((state:any)=>{
      if(token!==this.generation)return
      const frame=decodeStudio(state)
      this.status({
        kind:'bridge',status:frame?'Streaming':state.error||'Waiting for IMU Studio',
        name:state.mode==='ble'?IMU_NAME:(state.target||'IMU Studio'),
        sensorHz:state.protocol==='BLE 六轴 v2'||state.protocol==='USB D3'?100:undefined,
        receivedHz:state.sampleRate||undefined,received:state.receivedFrames??undefined,
        lost:state.droppedFrames??undefined,ageMs:frame?Math.max(0,Date.now()-frame.timestamp):undefined
      })
      if(frame && frame.timestamp!==this.last) {this.last=frame.timestamp;this.frame(frame)}
    })
    this.dispose=()=>{unsubscribe();void window.desktop.bridgeStop()}
    void window.desktop.bridgeStart()
  }
  async bluetooth() {
    this.stop()
    const current=this.generation
    const api=(navigator as any).bluetooth
    if(!api) {this.status({kind:'offline',status:'Bluetooth unavailable',name:'—'});return}
    this.status({kind:'ble',status:'Scanning…',name:IMU_NAME})
    let device:any
    try {
      device=await api.requestDevice({filters:[{namePrefix:'ESP32-C3 IMU'},{services:[SERVICE]}],
        optionalServices:[SERVICE,'battery_service']})
    } catch {
      if(current===this.generation)this.stop()
      return
    }
    if(current!==this.generation)return
    let characteristic:any, watchdog:number|undefined, retry:number|undefined
    let sequence:number|undefined, previousMs:number|undefined, received=0,lost=0
    let rateStart=performance.now(), frames=0, hz=0, battery:number|undefined
    let minClockDelta=Infinity, deviceEpoch=0, freshAt=0
    const name=device.name||IMU_NAME
    const notification=(event:any)=>{
      if(current!==this.generation)return
      const frame=decodeNotification(event.target.value)
      if(!frame)return
      if(frame.sequence!==undefined) {
        const delta=sequence===undefined?1:(frame.sequence-sequence)&65535
        if(delta===0)return
        if(delta<32768)lost+=delta-1
        sequence=frame.sequence
      }
      let ageMs: number|undefined
      if(frame.deviceMs!==undefined) {
        if(previousMs!==undefined){
          const delta=(frame.deviceMs-previousMs)>>>0
          if(frame.deviceMs<previousMs && delta<500)deviceEpoch+=4294967296
        }
        previousMs=frame.deviceMs
        const clockDelta=frame.timestamp-(frame.deviceMs+deviceEpoch)
        minClockDelta=Math.min(minClockDelta,clockDelta)
        ageMs=Math.max(0,clockDelta-minClockDelta)
      }
      received++;frames++;freshAt=performance.now()
      if(freshAt-rateStart>=1000){
        hz=frames*1000/(freshAt-rateStart)
        rateStart=freshAt;frames=0
      }
      this.frame(frame)
      this.status({kind:'ble',status:'Streaming',name,receivedHz:hz||undefined,
        sensorHz:event.target.value.byteLength===20&&event.target.value.getUint8(0)===0xa2?100:undefined,
        received,lost,ageMs,battery})
    }
    const reconnect=()=>{
      if(current!==this.generation)return
      this.status({kind:'ble',status:'Reconnecting…',name})
      clearTimeout(retry)
      retry=window.setTimeout(connect,900)
    }
    const connect=async()=>{
      if(current!==this.generation)return
      try{
        const gatt=await device.gatt.connect()
        if(current!==this.generation){gatt.disconnect();return}
        const service=await gatt.getPrimaryService(SERVICE)
        characteristic=await service.getCharacteristic(TELEMETRY)
        await characteristic.startNotifications()
        if(current!==this.generation){gatt.disconnect();return}
        sequence=previousMs=undefined;deviceEpoch=0;minClockDelta=Infinity
        rateStart=performance.now();frames=0;freshAt=rateStart
        characteristic.addEventListener('characteristicvaluechanged',notification)
        this.status({kind:'ble',status:'Waiting for six-axis data',name})
        void gatt.getPrimaryService('battery_service').then((s:any)=>s.getCharacteristic('battery_level'))
          .then((c:any)=>c.readValue()).then((v:DataView)=>battery=v.getUint8(0)).catch(()=>{})
      }catch{
        if(device.gatt.connected)device.gatt.disconnect()
        reconnect()
      }
    }
    device.addEventListener('gattserverdisconnected',reconnect)
    watchdog=window.setInterval(()=>{
      if(device.gatt.connected && characteristic && performance.now()-freshAt>2600){
        characteristic.removeEventListener('characteristicvaluechanged',notification)
        device.gatt.disconnect()
      }
    },450)
    this.dispose=()=>{
      clearTimeout(retry);clearInterval(watchdog)
      characteristic?.removeEventListener('characteristicvaluechanged',notification)
      device.removeEventListener('gattserverdisconnected',reconnect)
      if(device.gatt.connected)device.gatt.disconnect()
    }
    await connect()
  }
  simulate() {
    this.stop()
    const start=performance.now()
    this.status({kind:'simulation',status:'Simulation mode',name:'Deterministic demo',receivedHz:50,sensorHz:50})
    const timer=setInterval(()=>{
      const ms=performance.now()-start,t=ms/1000,a=.39*Math.sin(t*1.5)
      this.frame({timestamp:Date.now(),deviceMs:Math.round(ms),
        acceleration:[0,Math.sin(a),Math.cos(a)],gyroscope:[.39*1.5*Math.cos(t*1.5)*180/Math.PI,0,18*Math.sin(t*.7)]})
    },20)
    this.dispose=()=>clearInterval(timer)
  }
}
declare global {
  interface Window {
    desktop: Record<string,(...args:any[])=>any>
  }
}
