import './style.css'
import { ArmViewport } from './arm'
import { SensorConnection } from './connection'
import type { LinkState } from './connection'
import { Timeline } from './timeline'
import { analyze, csv, gestureFeatures, gestureScore, indexAt, parseRecording, Recorder } from './studio'
import type { Entry, Gesture, Recording } from './studio'
import { defaultCalibration, mountAxes, norm, turn } from './fusion'
import type { Calibration, MotionFrame } from './fusion'
import { IMU_NAME } from './protocol'
import type { Vec } from './protocol'

const $=<T extends HTMLElement=HTMLElement>(selector:string)=>document.querySelector<T>(selector)!
const $$=(selector:string)=>Array.from(document.querySelectorAll<HTMLElement>(selector))
const action=(id:string,fn:()=>void)=>{$('#'+id).onclick=fn}
const safe=(v:unknown)=>String(v??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]!))
function stored<T>(key:string,fallback:T):T {try{return JSON.parse(localStorage.getItem(key)||'null')??fallback}catch{return fallback}}
const save=(key:string,value:unknown)=>localStorage.setItem(key,JSON.stringify(value))
const settings=stored('wrist-settings',{language:'zh',quality:'high',smooth:45,sensitivity:1,scale:1,axes:false,trail:false,bones:false})
const translation:Record<string,string>={
  '实时':'Live','录制与回放':'Recordings','分析':'Analysis','手势实验室':'Gesture Lab','校准':'Calibration',
  '连接蓝牙设备':'Connect BLE','断开':'Disconnect','未连接':'Disconnected','本机 Studio':'Local Studio',
  '传感器采样':'Sensor rate','接收频率':'Receive rate','丢包率':'Frame loss','数据年龄':'Data age',
  '电量':'Battery','启动模拟':'Start simulation','左腕 · 相对姿态':'Left wrist · relative orientation',
  '自由':'Orbit','正面':'Front','侧面':'Side','顶部':'Top','骨骼':'Bones','轨迹':'Trail','回中':'Recenter',
  '加速度':'Acceleration','角速度':'Angular velocity','姿态':'Orientation','相对':'relative',
  '单一 IMU 驱动腕部。肩肘使用固定姿势，Yaw 长期会漂移。':'One IMU drives the wrist. Shoulder and elbow are fixed. Yaw drifts over time.',
  '最近 12 秒':'Last 12 seconds','录制':'Record','数据保存在本机':'Local data only','六轴':'Six axes',
  '等待六轴数据':'Waiting for six-axis data','静止':'Still','运动中':'Moving','连接中':'Connecting',
  '连接':'Connect','关闭':'Close','取消':'Cancel','设置':'Settings','全屏':'Full screen','暂停':'Pause',
  '继续':'Resume','停止':'Stop','标记':'Mark','播放':'Play','对比':'Compare','导入 JSON':'Import JSON',
  '录制名称':'Recording name','动作记录':'Motion recordings','文本标记':'Text marker','保存':'Save',
  '选择记录':'Choose a recording','开始时间':'Start time','结束时间':'End time',
  '持续时间':'Duration','静止时间':'Time still','峰值角速度':'Peak angular velocity','峰值加速度':'Peak acceleration',
  '姿态幅度':'Orientation excursion','动作频率':'Motion frequency','角加速度 RMS':'Angular acceleration RMS',
  '绕传感器 Z 正向':'Positive about sensor Z','绕传感器 Z 负向':'Negative about sensor Z',
  '校准陀螺仪零偏':'Calibrate gyro bias','六面加速度校准':'Six-face acceleration','设置中立姿态':'Set neutral pose',
  '校准佩戴方向':'Calibrate mounting direction','模型对齐':'Model alignment','保存对齐':'Save alignment',
  '训练样本':'Train sample','动作名称':'Gesture name','识别测试':'Recognition test','删除模板':'Delete template',
  '记录测试结果':'Score a test sample',
  '样本数':'Samples','干净的六轴样本不足':'Insufficient clean six-axis samples',
  '数据保存路径':'Recording folder','选择文件夹':'Choose folder','渲染质量':'Render quality','高':'High','标准':'Standard',
  '姿态平滑':'Pose smoothing','动作灵敏度':'Motion sensitivity','模型比例':'Model scale','坐标轴':'Axes',
  '界面语言':'Language','未检测到运动':'No motion detected','实时识别':'Live recognition',
}
const t=(text:string)=>settings.language==='en'?(translation[text]||text):text
const phrase=(zh:string,en:string)=>settings.language==='en'?en:zh
let noticeTimer:number|undefined
function notice(zh:string,en=zh){
  $('#notice').textContent=phrase(zh,en);clearTimeout(noticeTimer)
  noticeTimer=window.setTimeout(()=>$('#notice').textContent='',6200)
}
function labelText(){
  $$('[data-i]').forEach(el=>el.textContent=t(el.dataset.i!))
  document.documentElement.lang=settings.language==='en'?'en':'zh-CN'
}
let viewport:ArmViewport|undefined
try {viewport=new ArmViewport($('#scene'))}
catch {
  $('#viewError').hidden=false;$('#viewError').textContent=phrase('当前图形设备无法启动 3D 视口。','Unable to initialize the 3D viewport.')
}
function configureView(){
  viewport?.configure(settings.smooth,settings.sensitivity,settings.quality,settings.scale,settings.axes)
  viewport?.skeleton(settings.bones);viewport?.trail(settings.trail)
  $('#bones').setAttribute('aria-pressed',String(settings.bones));$('#trail').setAttribute('aria-pressed',String(settings.trail))
}
configureView()
const liveChart=new Timeline($('#liveChart'),t)
let detailChart:Timeline|undefined
let page='live', latest:MotionFrame|undefined, link:LinkState={kind:'offline',status:'Disconnected',name:'—'}
let lastLinkKind=link.kind, lastLinkName=link.name
let calibration=defaultCalibration()
const calibrationStore=stored<Record<string,Calibration>>('wrist-calibrations',{})
const sourceKey=()=>link.kind==='simulation'?'simulation':link.kind==='offline'?'offline':link.name
let history:Entry[]=[]
let zeroTime=0
const worker=new Worker(new URL('./fusion-worker.ts',import.meta.url),{type:'module'})
let recorder:Recorder|undefined
let selected:Recording|undefined, compared:Recording|undefined
let playing=false, playTime=0, playSpeed=1, lastPlay=0
let selectionStart=0,selectionEnd=0
let gestureTemplates=stored<Gesture[]>('wrist-gestures',[])
const gestureWindow=2200
let training:{name:string,frames:MotionFrame[],until:number,validation:boolean}|undefined
let recognition=false, lastRecognition=0, recognizerNext=0
let lastGesture=''
const gestureAccuracy:Record<string,{hits:number,total:number}>={}
let bluetoothClose:(()=>void)|undefined
let captureSession:{mode:'gyro'|'accel'|'wrist',sample:MotionFrame[],faces:Map<string,Vec>,positions:Vec[]}|undefined

function setCalibration(next:Calibration){
  calibration=next
  calibrationStore[sourceKey()]=next
  save('wrist-calibrations',calibrationStore)
  worker.postMessage({calibration:next})
}
function showLink(state:LinkState){
  const sourceChanged=lastLinkKind!==state.kind
    || (state.name!=='—' && lastLinkName!=='—' && lastLinkName!==state.name && state.status==='Streaming')
  link=state;lastLinkKind=state.kind;lastLinkName=state.name
  if(sourceChanged){
    if(recorder)void stopRecord()
    latest=undefined;history=[];zeroTime=0
    captureSession=undefined;training=undefined;viewport?.clearTrail()
    calibration=calibrationStore[sourceKey()]||defaultCalibration()
    worker.postMessage({reset:true,calibration})
  }
}
const connection=new SensorConnection(frame=>worker.postMessage({frame}),showLink)
worker.onmessage=({data:frame}:{data:MotionFrame})=>{
  latest=frame
  if(!zeroTime)zeroTime=frame.timestamp
  const relative=(frame.timestamp-zeroTime)/1000
  history.push({...frame,t:relative})
  while(history.length>1600&&history[0].t<relative-14)history.shift()
  recorder?.capture(frame)
  if(captureSession) collectCalibration(frame)
  if(training && frame.timestamp<=training.until)training.frames.push(frame)
  if(training&&frame.timestamp>training.until)completeTraining()
  if(recognition&&frame.timestamp>=recognizerNext){
    recognizerNext=frame.timestamp+125
    recognize(history.filter(f=>f.timestamp>frame.timestamp-gestureWindow),frame.timestamp)
  }
  if(!showingRecording())viewport?.pose(frame.pose)
}
const showingRecording=()=>Boolean(selected&&(page==='recordings'||page==='analysis'))
function currentFrame(){return showingRecording()?selected!.frames[indexAt(selected!.frames,playTime)]:latest}
function setPage(name:string){
  page=name
  if(name!=='recordings'&&name!=='analysis')playing=false
  $$('[data-page]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.page===name)))
  $$('.view-page').forEach(el=>el.hidden=el.id!==name)
  detailChart=undefined
  if(name==='recordings')void renderRecordings()
  if(name==='analysis')renderAnalysis()
  if(name==='gestures')renderGestures()
  if(name==='calibration')renderCalibration()
  const frame=currentFrame();if(frame)viewport?.pose(frame.pose)
}
$$('[data-page]').forEach(el=>el.onclick=()=>setPage(el.dataset.page!))
$$('[data-view]').forEach(el=>el.onclick=()=>{
  $$('[data-view]').forEach(o=>o.setAttribute('aria-pressed',String(o===el)));viewport?.view(el.dataset.view!)
})
action('bones',()=>{settings.bones=!settings.bones;save('wrist-settings',settings);configureView()})
action('trail',()=>{settings.trail=!settings.trail;save('wrist-settings',settings);configureView()})
action('zero',()=>{
  if(!latest)return
  setCalibration({...calibration,neutral:[...latest.worldPose]})
  viewport?.clearTrail();notice('姿态已回中','Orientation recentered')
})
action('fullscreen',()=>{if(window.desktop)void window.desktop.fullscreen();else if(document.fullscreenElement)void document.exitFullscreen();else void document.documentElement.requestFullscreen()})
function modal(title:string,body:string){
  const dialog=$<HTMLDialogElement>('#dialog')
  if(dialog.open)dialog.close()
  dialog.innerHTML=`<h3>${safe(title)}</h3>${body}`
  dialog.showModal()
  return dialog
}
action('connect',()=>{
  if(!window.desktop){notice('请使用 macOS 桌面版连接蓝牙。','Open the desktop app to connect BLE.');return}
  if(link.kind==='bridge'&&link.status==='Streaming'){
    notice('手表正在由本机 Studio 连接。请先在本机 Studio 断开，再切换到直连。','Disconnect the watch in Local Studio before using direct BLE.')
    return
  }
  const dialog=modal(t('连接蓝牙设备'),`<p class="quiet">${phrase('正在扫描 ESP32-C3 IMU…','Scanning for ESP32-C3 IMU…')}</p><ul class="list" id="scanList"></ul><div class="row"><button id="scanCancel">${t('取消')}</button></div>`)
  const done=()=>{bluetoothClose?.();bluetoothClose=undefined}
  bluetoothClose=window.desktop.bluetoothDevices((devices:any[])=>{
    if(!dialog.open)return
    const list=$('#scanList');list.replaceChildren()
    for(const device of devices){
      const item=document.createElement('li'),button=document.createElement('button')
      button.textContent=device.deviceName||IMU_NAME;item.append(button);list.append(item)
      button.onclick=()=>{void window.desktop.chooseBluetooth(device.deviceId);done();dialog.close()}
    }
  })
  action('scanCancel',()=>{void window.desktop.chooseBluetooth('');done();dialog.close()})
  dialog.oncancel=()=>{if(bluetoothClose){void window.desktop.chooseBluetooth('');done()}}
  void connection.bluetooth().finally(()=>{if(bluetoothClose){done();if(dialog.open)dialog.close()}})
})
action('disconnect',()=>{
  if(link.kind==='bridge')void window.desktop.bridgeDisconnect().catch(()=>{})
  connection.stop()
})
action('bridge',()=>{
  if(!window.desktop)return
  const dialog=modal(t('本机 Studio'),`<div class="body-panel"><p class="quiet">${phrase('连接已有的本机 IMU Studio 服务。','Use the existing local IMU Studio connection.')}</p>
    <div class="row"><button id="bridgeAttach">${phrase('接收现有连接','Use active stream')}</button><button id="bridgeBLE">BLE · ${t('连接')}</button></div>
    <div class="row"><select id="bridgePorts"><option value="">USB · auto</option></select><button id="bridgeUSB">USB · ${t('连接')}</button></div>
    <div class="row"><button id="closeBridge">${t('关闭')}</button></div></div>`)
  void window.desktop.bridgeOptions().then((o:any)=>{
    if(dialog.open && $('#bridgePorts'))for(const p of o.ports||[])$<HTMLSelectElement>('#bridgePorts').add(new Option(p.device,p.device))
  }).catch(()=>{})
  action('bridgeAttach',()=>{dialog.close();connection.bridge()})
  const open=(mode:string,device:string)=>{
    dialog.close();connection.bridge()
    void window.desktop.bridgeConnect(mode,device).catch(()=>notice('本机 Studio 服务不可用。','Local IMU Studio is unavailable.'))
  }
  action('bridgeBLE',()=>open('ble',IMU_NAME))
  action('bridgeUSB',()=>open('usb',$<HTMLSelectElement>('#bridgePorts').value))
  action('closeBridge',()=>dialog.close())
})
action('simulation',()=>{link.kind==='simulation'?connection.stop():connection.simulate()})

function readouts(){
  const frame=currentFrame(), active=link.status==='Streaming', sim=link.kind==='simulation'
  $('#deviceName').textContent=link.name==='—'?IMU_NAME:link.name
  $('#linkStatus').dataset.live=String(active||sim)
  const linkMessages:Record<string,string>={'Streaming':'实时连接','Disconnected':'未连接','Scanning…':'正在扫描…','Reconnecting…':'正在重连…',
    'Waiting for IMU Studio':'等待本机 Studio','Waiting for six-axis data':'等待六轴数据','Simulation mode':'模拟模式',
    'Local IMU Studio is unavailable':'本机 Studio 服务不可用','Bluetooth unavailable':'蓝牙不可用'}
  $('#linkStatus span').textContent=settings.language==='en'?link.status:(linkMessages[link.status]||link.status)
  const formatHz=(v?:number)=>v===undefined?'—':v.toFixed(1)+' Hz'
  $('#sensorHz').textContent=formatHz(link.sensorHz)
  $('#sensorHz').title=phrase('固件设定的采样频率','Configured firmware sample rate')
  $('#receivedHz').textContent=formatHz(link.receivedHz)
  $('#loss').textContent=link.received&&link.lost!==undefined?(100*link.lost/(link.received+link.lost)).toFixed(2)+'%':'—'
  $('#age').textContent=link.ageMs===undefined?'—':Math.round(link.ageMs)+' ms'
  $('#ageLabel').textContent=link.kind==='ble'?phrase('传输延迟估计','Link delay estimate'):t('数据年龄')
  $('#ageLabel').title=phrase('BLE 为相对于最短样本到达时间的延迟估计。','BLE delay relative to the shortest observed arrival time.')
  $('#batteryRow').hidden=link.battery===undefined;$('#battery').textContent=(link.battery??0)+'%'
  $('#feed').dataset.state=showingRecording()?(selected?.simulated?'simulation':'playback'):sim?'simulation':active?'live':'offline'
  $('#feed').textContent=showingRecording()?(selected?.simulated?'SIMULATION PLAYBACK':'PLAYBACK'):sim?'SIMULATION MODE':active?'LIVE':'OFFLINE'
  $('#simulation').textContent=sim?phrase('退出模拟','Stop simulation'):t('启动模拟')
  $('#fps').textContent=viewport?Math.round(viewport.fps)+' FPS':'— FPS'
  for(const [id,values,precision] of [['accel',frame?.acceleration,3],['gyro',frame?.gyroscope,1]] as const){
    $$('#'+id+' strong').forEach((el,i)=>el.textContent=values?values[i].toFixed(precision):'—')
  }
  $('#roll').textContent=frame?frame.euler[0].toFixed(1)+'°':'—'
  $('#pitch').textContent=frame?frame.euler[1].toFixed(1)+'°':'—'
  $('#yaw').textContent=frame?frame.euler[2].toFixed(1)+'°':'—'
  $('#movement').textContent=frame?t(frame.stationary?'静止':'运动中'):'—'
  $('button#zero')?.toggleAttribute('disabled',!latest||showingRecording())
  if($('#startRecording'))$('#startRecording').toggleAttribute('disabled',!latest||(!active&&!sim))
}

function recordControls(){
  const box=$('#liveActions');box.replaceChildren()
  for(const [label,handler] of recorder
    ? [[recorder.paused?'继续':'暂停',()=>{recorder?.toggle();recordControls();if(page==='recordings')void renderRecordings()}],['标记',markRecording],['停止',stopRecord]] as const
    : [['录制',beginRecord]] as const){
    const button=document.createElement('button');button.textContent=t(label);button.onclick=()=>void handler()
    if(label==='录制')button.id='startRecording'
    box.append(button)
  }
}
function ask(title:string,placeholder:string,callback:(value:string)=>void,value=''){
  const dialog=modal(title,`<form id="nameForm"><input id="nameValue" type="text" maxlength="90" value="${safe(value)}" placeholder="${safe(placeholder)}" required><div class="row"><button class="primary" type="submit">${t('保存')}</button><button id="cancelName" type="button">${t('取消')}</button></div></form>`)
  $<HTMLFormElement>('#nameForm').onsubmit=event=>{event.preventDefault();const text=$<HTMLInputElement>('#nameValue').value.trim();if(!text)return;dialog.close();callback(text)}
  action('cancelName',()=>dialog.close());$('#nameValue').focus()
}
function beginRecord(){
  if(!latest || (link.status!=='Streaming'&&link.kind!=='simulation'))return
  ask(t('录制名称'),t('录制名称'),name=>{
    recorder=new Recorder(name,link.name,link.kind==='simulation',calibration)
    recordControls();notice('开始录制六轴数据。','Recording six-axis data.')
    if(page==='recordings')void renderRecordings()
  },'Wrist '+new Date().toLocaleTimeString())
}
function markRecording(){
  if(recorder)ask(t('文本标记'),t('文本标记'),text=>recorder?.mark(text))
}
async function stopRecord(){
  if(!recorder)return
  const data=recorder.finish();recorder=undefined;recordControls()
  if(!data.frames.length){notice('录制中没有样本。','No samples recorded.');return}
  selected=data;compared=undefined;playTime=0;playing=false
  try {
    if(window.desktop)await window.desktop.librarySave(data.name,JSON.stringify(data))
    else save('wrist-last-recording',data)
    notice(`已保存 ${data.frames.length} 帧。`,`Saved ${data.frames.length} frames.`)
  }catch{notice('自动保存失败。可从回放页手动导出。','Local save failed. Export manually from Recordings.')}
  if(page==='recordings')void renderRecordings()
}
async function exportTake(mode:'csv'|'json'){
  if(!selected)return
  const content=mode==='csv'?csv(selected):JSON.stringify(selected,null,2)
  if(window.desktop){
    try{if(await window.desktop.exportRecording(selected.name,mode,content))notice('已导出。','Exported.')}
    catch{notice('导出失败。','Export failed.')}
  }else{
    const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([content]));link.download=selected.name+'.'+mode
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
  }
}
function openTake(take:Recording,compare=false){
  if(compare){compared=take;playing=false}
  else{selected=take;playTime=0;playing=false}
  if(page==='recordings')void renderRecordings();else setPage('recordings')
  if(selected)viewport?.pose(selected.frames[indexAt(selected.frames,playTime)].pose)
}
async function renderRecordings(){
  const target=$('#recordings')
  const take=selected
  const span=take?.frames.at(-1)?.t||0
  target.innerHTML=`<div class="section-head"><div><h2>MOTION RECORDINGS</h2><p>${safe(take?.name||t('选择记录'))}${take?.simulated?' · SIMULATION MODE':''}</p></div>
    <div class="section-actions"><button id="recordHere">${t(recorder?'停止':'录制')}</button><button id="importTake">${t('导入 JSON')}</button><button id="exportCSV" ${take?'':'disabled'}>CSV</button><button id="exportJSON" ${take?'':'disabled'}>JSON</button></div></div>
    <div class="body-panel">
    ${recorder?`<div class="row"><button id="recPause">${t(recorder.paused?'继续':'暂停')}</button><button id="recMark">${t('标记')}</button><span class="quiet">${safe(recorder.data.name)}</span></div>`:''}
    ${take?`<div class="row"><button id="playTake">${t(playing?'暂停':'播放')}</button><button id="stopTake">${t('停止')}</button>
      <select id="speed" aria-label="Playback speed">${[.25,.5,1,2].map(n=>`<option value="${n}" ${n===playSpeed?'selected':''}>${n}×</option>`).join('')}</select>
      <input type="range" id="scrub" min="0" max="${span||0.01}" step="any" value="${playTime}" aria-label="Playback time"><span id="playClock"></span>
      <button id="analyzeTake">${t('分析')}</button></div><div class="chart-wrap" id="takeChart"></div>
      ${take.marks.length?`<div class="row">${take.marks.map(m=>`<button data-mark="${m.t}">${m.t.toFixed(1)}s · ${safe(m.text)}</button>`).join('')}</div>`:''}
      ${compared?`<p class="quiet">${t('对比')} · ${safe(compared.name)}${compared.simulated?' · SIMULATION MODE':''} <button id="clearCompare">×</button></p>`:''}`:''}
    <ul id="takeList" class="list"></ul></div>`
  action('recordHere',()=>recorder?void stopRecord():beginRecord())
  action('importTake',()=>void importTake())
  action('exportCSV',()=>void exportTake('csv'));action('exportJSON',()=>void exportTake('json'))
  if(recorder){action('recPause',()=>{recorder?.toggle();recordControls();void renderRecordings()});action('recMark',markRecording)}
  if(take){
    detailChart=new Timeline($('#takeChart'),t)
    action('playTake',()=>{
      if(playTime>=span)playTime=0
      playing=!playing;lastPlay=performance.now();$('#playTake').textContent=t(playing?'暂停':'播放')
    })
    action('stopTake',()=>{playing=false;seek(0);$('#playTake').textContent=t('播放')})
    action('analyzeTake',()=>{selectionStart=0;selectionEnd=span;setPage('analysis')})
    $<HTMLSelectElement>('#speed').onchange=event=>playSpeed=Number((event.target as HTMLSelectElement).value)
    $<HTMLInputElement>('#scrub').oninput=event=>seek(Number((event.target as HTMLInputElement).value))
    $$('[data-mark]').forEach(b=>b.onclick=()=>seek(Number(b.dataset.mark)))
    if(compared)action('clearCompare',()=>{compared=undefined;void renderRecordings()})
  }
  const list=$('#takeList'),listItem=(name:string,load:()=>Promise<Recording>)=>{
    const item=document.createElement('li');item.className='row'
    const main=document.createElement('button');main.className='grow';main.textContent=name
    main.onclick=()=>void load().then(r=>openTake(r)).catch(()=>notice('录制文件无效。','Invalid recording.'))
    item.append(main)
    if(take){
      const compare=document.createElement('button');compare.textContent=t('对比');compare.onclick=()=>void load().then(r=>openTake(r,true)).catch(()=>notice('录制文件无效。','Invalid recording.'))
      item.append(compare)
    }
    list.append(item)
  }
  try{
    if(window.desktop){
      for(const name of await window.desktop.libraryList() as string[]){
        if(!list.isConnected)return
        listItem(name.replace('.motion.json',''),async()=>parseRecording(await window.desktop.libraryRead(name)))
      }
    }else{
      const data=stored<Recording|null>('wrist-last-recording',null)
      if(data)listItem(data.name,async()=>data)
    }
  }catch {notice('无法读取录制文件夹。','Could not read the recordings folder.')}
}
async function importTake(){
  if(window.desktop){
    try{const text=await window.desktop.importRecording();if(text)openTake(parseRecording(text))}
    catch{notice('录制文件无效。','Invalid recording.')}
  }else{
    const input=document.createElement('input');input.type='file';input.accept='.json'
    input.onchange=async()=>{try{if(input.files?.[0])openTake(parseRecording(await input.files[0].text()))}catch{notice('录制文件无效。','Invalid recording.')}}
    input.click()
  }
}
function seek(seconds:number){
  playTime=seconds
  if(selected)viewport?.pose(selected.frames[indexAt(selected.frames,seconds)].pose)
}
function renderAnalysis(){
  const take=selected
  const span=take?.frames.at(-1)?.t||0
  if(!selectionEnd||selectionEnd>span)selectionEnd=span
  if(selectionStart>selectionEnd)selectionStart=0
  $('#analysis').innerHTML=`<div class="section-head"><div><h2>MOTION ANALYSIS</h2><p>${safe(take?.name||t('选择记录'))}</p></div><button id="chooseAnalysis">${t('选择记录')}</button></div>
    ${take?`<div class="body-panel"><div class="row">
      <label>${t('开始时间')} <input id="rangeStart" type="number" step=".1" min="0" max="${span}" value="${selectionStart.toFixed(2)}"></label>
      <label>${t('结束时间')} <input id="rangeEnd" type="number" step=".1" min="0" max="${span}" value="${selectionEnd.toFixed(2)}"></label>
      </div><div class="grid-stats" id="stats"></div><div class="chart-wrap" id="analysisChart"></div></div>`:''}`
  action('chooseAnalysis',()=>setPage('recordings'))
  if(take){
    detailChart=new Timeline($('#analysisChart'),t)
    const update=()=>{
      selectionStart=Math.max(0,Math.min(span,Number($<HTMLInputElement>('#rangeStart').value)))
      selectionEnd=Math.max(selectionStart,Math.min(span,Number($<HTMLInputElement>('#rangeEnd').value)))
      updateStats()
    }
    $<HTMLInputElement>('#rangeStart').oninput=update;$<HTMLInputElement>('#rangeEnd').oninput=update
    updateStats()
  }
}
function updateStats(){
  if(!selected)return
  const result=analyze(selected.frames,selectionStart,selectionEnd)
  const aside=compared?analyze(compared.frames,selectionStart,selectionEnd):null
  if(!result){$('#stats').textContent=t('干净的六轴样本不足');return}
  const metrics=[['持续时间','duration','s'],['静止时间','stationary','s'],['峰值角速度','peakGyro','°/s'],['峰值加速度','peakAccel','g'],
    ['姿态幅度','range','°'],['动作频率','frequency','Hz'],['角加速度 RMS','jerk','°/s²'],
    ...(result.positive+result.negative>2?[['绕传感器 Z 正向','positive','°'],['绕传感器 Z 负向','negative','°']]:[])] as [string,keyof typeof result,string][]
  $('#stats').innerHTML=metrics.map(([name,key,unit])=>`<div class="stat-box">${t(name)}<strong>${result[key].toFixed(2)} ${unit}</strong>${aside?`<small>${t('对比')} ${aside[key].toFixed(2)} ${unit}</small>`:''}</div>`).join('')
}
function renderGestures(){
  $('#gestures').innerHTML=`<div class="section-head"><div><h2>GESTURE LAB</h2><p>${phrase('用重复动作训练时间序列模板。','Train a time-series template with repeated motions.')}</p></div></div>
    <div class="body-panel"><div class="row"><input id="gestureName" placeholder="${t('动作名称')}" maxlength="60" type="text">
    <button id="trainGesture">${t('训练样本')}</button><button id="validateGesture">${t('记录测试结果')}</button>
    <button id="toggleRecognition">${recognition?t('停止'):t('识别测试')}</button>
    <span id="gestureStatus" class="quiet" role="status"></span></div><ul class="list" id="gestureList"></ul></div>`
  const capture=(validation:boolean)=>{
    const name=$<HTMLInputElement>('#gestureName').value.trim()
    if(!name||!latest||training){notice('请输入动作名称并连接六轴数据。','Enter a name and connect a six-axis device.');return}
    const template=gestureTemplates.find(g=>g.name===name)
    if(validation&&!template){notice('请先选择已训练的动作。','Choose a trained gesture first.');return}
    if(!validation&&template&&template.examples.length>=8){notice('该手势已有 8 个样本。','This gesture already contains 8 samples.');return}
    recognition=false
    training={name,frames:[],until:latest.timestamp+gestureWindow,validation}
    lastGesture=phrase('正在录制，完成一次动作。','Recording. Perform the gesture once.')
    $('#gestureStatus').textContent=lastGesture
    setTimeout(()=>{if(training?.name===name&&Date.now()>training.until)completeTraining()},2400)
  }
  action('trainGesture',()=>capture(false))
  action('validateGesture',()=>capture(true))
  action('toggleRecognition',()=>{
    if(training)return
    if(!gestureTemplates.length){notice('请先录入动作样本。','Record gesture examples first.');return}
    recognition=!recognition
    lastGesture=recognition?t('实时识别'):''
    $('#toggleRecognition').textContent=t(recognition?'停止':'识别测试')
  })
  for(const g of gestureTemplates){
    const li=document.createElement('li');li.className='row'
    const pick=document.createElement('button');pick.className='grow'
    const accuracy=gestureAccuracy[g.name]
    pick.textContent=`${g.name} · ${g.examples.length} ${t('样本数')}`+(accuracy?` · ${accuracy.hits}/${accuracy.total}`:'')
    pick.onclick=()=>{$<HTMLInputElement>('#gestureName').value=g.name}
    const del=document.createElement('button');del.textContent=t('删除模板');del.onclick=()=>{
      gestureTemplates=gestureTemplates.filter(x=>x!==g);save('wrist-gestures',gestureTemplates);renderGestures()
    }
    li.append(pick,del);$('#gestureList').append(li)
  }
}
function completeTraining(){
  if(!training)return
  const {name,frames,validation}=training;training=undefined
  if(frames.length<20||frames.some(f=>f.gap)){
    lastGesture=t('干净的六轴样本不足')
    return
  }
  if(validation){
    const prediction=compareGestures(gestureFeatures(frames))
    const tally=gestureAccuracy[name]??={hits:0,total:0}
    const success=prediction.best>=.72&&prediction.best-prediction.runner>.08&&prediction.name===name
    tally.total++;if(success)tally.hits++
    lastGesture=phrase(`正确 ${tally.hits} / ${tally.total} · 当前匹配 ${Math.round(prediction.best*100)}%`,
      `Correct ${tally.hits} / ${tally.total} · match ${Math.round(prediction.best*100)}%`)
    if(page==='gestures'){renderGestures();$<HTMLInputElement>('#gestureName').value=name}
    return
  }
  let entry=gestureTemplates.find(g=>g.name===name)
  if(!entry){entry={name,examples:[]};gestureTemplates.push(entry)}
  entry.examples.push(gestureFeatures(frames))
  save('wrist-gestures',gestureTemplates)
  lastGesture=`${name} · ${entry.examples.length} ${t('样本数')}`
  if(page==='gestures'){renderGestures();$<HTMLInputElement>('#gestureName').value=name}
}
function compareGestures(features:number[][]){
  let best=0,name='',runner=0
  for(const template of gestureTemplates){
    const scores=template.examples.map(example=>gestureScore(features,example)).sort((a,b)=>b-a)
    const score=scores.length>1?(scores[0]+scores[1])/2:scores[0]
    if(score>best){runner=best;best=score;name=template.name}else runner=Math.max(runner,score)
  }
  return {name,best,runner}
}
function recognize(frames:MotionFrame[],timestamp:number){
  if(timestamp<lastRecognition||frames.length<35||frames.some(f=>f.gap))return
  const features=gestureFeatures(frames),{name,best,runner}=compareGestures(features)
  const quiet=frames.filter(f=>norm(f.gyroscope)<5).length/frames.length
  if(best>=.72 && best-runner>.08 && (quiet<.90 || features.every(f=>Math.hypot(...f)<.30))){
    lastGesture=`${name} · ${Math.round(best*100)}%`
    lastRecognition=timestamp+1500
  }else lastGesture=`${t('实时识别')} · ${Math.round(best*100)}%`
}

function renderCalibration(){
  $('#calibration').innerHTML=`<div class="section-head"><div><h2>CALIBRATION STUDIO</h2><p>${phrase('校准参数按数据源保存在本机。','Calibration is stored locally per source.')}</p></div></div>
    <div class="body-panel"><div class="row"><button id="calGyro">${t('校准陀螺仪零偏')}</button><button id="calAccel">${t('六面加速度校准')}</button>
    <button id="calWrist">${t('校准佩戴方向')}</button><button id="calNeutral">${t('设置中立姿态')}</button><button id="calStop">${t('取消')}</button></div>
    <p class="quiet" id="calHint" role="status"></p>
    <div class="row"><label>${t('模型对齐')} <select id="alignmentAxis"><option>X</option><option>Y</option><option>Z</option></select></label>
    <input id="alignmentAngle" type="number" min="-180" max="180" step="1" value="0" aria-label="Alignment degrees"><span>°</span><button id="saveAlign">${t('保存对齐')}</button></div>
    <p class="quiet" id="calBias"></p></div>`
  action('calGyro',()=>calibrate('gyro'))
  action('calAccel',()=>calibrate('accel'))
  action('calWrist',()=>calibrate('wrist'))
  action('calNeutral',()=>$('#zero').click())
  action('calStop',()=>{captureSession=undefined;$('#calHint').textContent=''})
  action('saveAlign',()=>{
    const angle=Number($<HTMLInputElement>('#alignmentAngle').value)
    if(!Number.isFinite(angle))return
    const axis='XYZ'.indexOf($<HTMLSelectElement>('#alignmentAxis').value)
    const vector:Vec=[0,0,0];vector[axis]=angle*Math.PI/180
    setCalibration({...calibration,alignment:turn(vector)})
    notice('模型对齐已保存。','Model alignment saved.')
  })
}
function calHint(zh:string,en:string){const hint=$('#calHint');if(hint)hint.textContent=phrase(zh,en)}
function calibrate(mode:'gyro'|'accel'|'wrist'){
  if(!latest){notice('请先连接六轴数据。','Connect a six-axis device first.');return}
  captureSession={mode,sample:[],faces:new Map(),positions:[]}
  if(mode==='gyro')calHint('保持静止约 1 秒。','Hold still for about 1 second.')
  else if(mode==='accel')calHint('让传感器逐一以 X、Y、Z 正负六面朝上，每面停约 1 秒。0 / 6','Place each of the six sensor faces up in turn. Hold each for 1 second. 0 / 6')
  else calHint('先将手腕置于你定义的中立方向并停约 1 秒。','Hold the wrist at your neutral orientation for about 1 second.')
}
function collectCalibration(frame:MotionFrame){
  const cap=captureSession!
  if(frame.gap||norm(frame.gyroscope)>19){cap.sample=[];return}
  const anchor=cap.sample[0]
  if(anchor && norm(frame.acceleration.map((v,i)=>v-anchor.acceleration[i]) as Vec)>.075)cap.sample=[]
  cap.sample.push(frame)
  if(cap.sample.length<15||frame.timestamp-cap.sample[0].timestamp<910)return
  const mean=(key:'acceleration'|'gyroscope')=>[0,1,2].map(i=>cap.sample.reduce((sum,f)=>sum+f[key][i],0)/cap.sample.length) as Vec
  const acceleration=mean('acceleration'), gyro=mean('gyroscope')
  cap.sample=[]
  if(cap.mode==='gyro'){
    setCalibration({...calibration,bias:gyro})
    captureSession=undefined;calHint('陀螺仪零偏已保存。','Gyroscope bias saved.');return
  }
  if(cap.mode==='accel'){
    const axis=acceleration.map(Math.abs).indexOf(Math.max(...acceleration.map(Math.abs)))
    if(Math.abs(acceleration[axis])<.8 || acceleration.some((v,i)=>i!==axis&&Math.abs(v)>.32))return
    cap.faces.set(axis+(acceleration[axis]>0?'+':'-'),acceleration)
    const faces=cap.faces.size
    if(faces===6){
      const offset:Vec=[0,0,0],gain:Vec=[1,1,1]
      for(let i=0;i<3;i++){const a=cap.faces.get(i+'+')![i],b=cap.faces.get(i+'-')![i];offset[i]=(a+b)/2;gain[i]=2/(a-b)}
      setCalibration({...calibration,offset,gain})
      captureSession=undefined;calHint('六面加速度校准已保存。','Six-face acceleration calibration saved.')
    }else{
      const remaining=['0+','0-','1+','1-','2+','2-'].filter(axis=>!cap.faces.has(axis)).map(a=>'XYZ'[Number(a[0])]+a[1]).join(' · ')
      calHint(`已录入 ${faces} / 6。剩余 ${remaining}`,`Captured ${faces} / 6. Remaining: ${remaining}`)
    }
    return
  }
  const v=acceleration.map((value,i)=>(value-calibration.offset[i])*calibration.gain[i]) as Vec,m=norm(v)
  if(m<.55)return
  const up=v.map(x=>x/m) as Vec
  if(!cap.positions.length){
    cap.positions.push(up)
    setCalibration({...calibration,neutral:[...frame.worldPose]})
    calHint('把你定义的前端向下倾斜至少 15°，保持静止。','Tilt the forward edge down at least 15° and hold.')
  } else {
    const d=up.reduce((sum,value,i)=>sum+value*cap.positions[0][i],0)
    if(d>.965 || d<.42)return
    if(cap.positions.length===1){
      cap.positions.push(up)
      calHint('先回到中立，再把左边压低至少 15°，保持静止。','Return to neutral, tilt the left edge down at least 15°, and hold.')
    }else{
      const axes=mountAxes(cap.positions[0],cap.positions[1],up)
      if(!axes){calHint('请回到中立，再单独把左边压低。','Return to neutral, then tilt only the left edge down.');return}
      setCalibration({...calibration,axes})
      captureSession=undefined;calHint('佩戴方向已保存，回到中立姿势即可。','Mounting direction saved. Return to neutral.')
    }
  }
}
action('settings',()=>{
  const dialog=modal(t('设置'),`<form id="settingsForm">
    <label>${t('界面语言')} <select id="lang"><option value="zh">中文</option><option value="en">English</option></select></label>
    <label>${t('渲染质量')} <select id="quality"><option value="high">${t('高')}</option><option value="standard">${t('标准')}</option></select></label>
    <label>${t('姿态平滑')} <input id="smooth" type="range" min="8" max="180" value="${settings.smooth}"></label>
    <label>${t('动作灵敏度')} <input id="sensitivity" type="range" min=".40" max="1.6" step=".05" value="${settings.sensitivity}"></label>
    <label>${t('模型比例')} <input id="scale" type="range" min=".65" max="1.3" step=".01" value="${settings.scale}"></label>
    <label>${t('坐标轴')} <input id="axes" type="checkbox" ${settings.axes?'checked':''}></label>
    <label>${t('骨骼')} <input id="showBones" type="checkbox" ${settings.bones?'checked':''}></label>
    <label>${t('轨迹')} <input id="showTrail" type="checkbox" ${settings.trail?'checked':''}></label>
    <div class="row"><button type="button" id="folder">${t('选择文件夹')}</button><span class="quiet" id="folderPath"></span></div>
    <div class="row"><button type="submit" class="primary">${t('保存')}</button><button id="closeSettings" type="button">${t('取消')}</button></div></form>`)
  $<HTMLSelectElement>('#lang').value=settings.language
  $<HTMLSelectElement>('#quality').value=settings.quality
  if(window.desktop)void window.desktop.libraryPath().then((v:string)=>{if($('#folderPath'))$('#folderPath').textContent=v})
  else $('#folder').setAttribute('disabled','')
  action('folder',()=>void window.desktop.libraryChoose().then((v:string)=>{if($('#folderPath'))$('#folderPath').textContent=v}))
  action('closeSettings',()=>dialog.close())
  $<HTMLFormElement>('#settingsForm').onsubmit=event=>{
    event.preventDefault()
    settings.language=$<HTMLSelectElement>('#lang').value;settings.quality=$<HTMLSelectElement>('#quality').value
    settings.smooth=Number($<HTMLInputElement>('#smooth').value);settings.sensitivity=Number($<HTMLInputElement>('#sensitivity').value)
    settings.scale=Number($<HTMLInputElement>('#scale').value)
    settings.axes=$<HTMLInputElement>('#axes').checked;settings.bones=$<HTMLInputElement>('#showBones').checked;settings.trail=$<HTMLInputElement>('#showTrail').checked
    save('wrist-settings',settings);configureView();labelText();liveChart.renderControls();recordControls();setPage(page);dialog.close()
  }
})
let lastRender=0
function render(now:number){
  if(playing&&selected){
    playTime=Math.min(selected.frames.at(-1)!.t,playTime+(now-lastPlay)*playSpeed/1000);lastPlay=now
    viewport?.pose(selected.frames[indexAt(selected.frames,playTime)].pose)
    if(playTime>=selected.frames.at(-1)!.t){playing=false;if($('#playTake'))$('#playTake').textContent=t('播放')}
  }
  if(now-lastRender>90){
    lastRender=now;readouts()
    if(page==='live'){const end=Math.max(12,history.at(-1)?.t||0);liveChart.draw(history,end-12,end)}
    else if(page==='recordings'&&selected){
      if($('#playClock'))$('#playClock').textContent=playTime.toFixed(2)+'s'
      if($('#scrub'))$<HTMLInputElement>('#scrub').value=String(playTime)
      detailChart?.draw(selected.frames,0,Math.max(.1,selected.frames.at(-1)!.t),playTime,compared?.frames)
    }else if(page==='analysis'&&selected){
      detailChart?.draw(selected.frames,selectionStart,Math.max(selectionStart+.01,selectionEnd),undefined,compared?.frames)
    }else if(page==='gestures'&&$('#gestureStatus'))$('#gestureStatus').textContent=lastGesture
    else if(page==='calibration'&&$('#calBias')){
      const bias=latest?.bias||calibration.bias
      const tail=history.at(-1)?.t||0
      const stable=history.filter(f=>f.t>tail-4&&f.stationary)
      const monitor=stable.length>20?stable.slice(1).reduce((sum,f,i)=>sum+Math.abs(((f.euler[2]-stable[i].euler[2]+540)%360)-180),0):null
      const text=monitor===null?'—':monitor.toFixed(2)+'°'
      $('#calBias').textContent=`${phrase('零偏估计','Estimated gyro bias')} · ${bias.map(v=>v.toFixed(3)).join(' / ')} °/s · ${phrase('近 4 秒静止偏航变化','Yaw movement while still, last 4 s')} ${text}`
    }
  }
  requestAnimationFrame(render)
}
labelText()
recordControls()
requestAnimationFrame(render)
if(window.desktop)connection.bridge()
