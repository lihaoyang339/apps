const { app, BrowserWindow, dialog, ipcMain } = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')

let window
let selectDevice
let bridge
let recordingFolder
const folder = () => recordingFolder || path.join(app.getPath('documents'), 'Wrist Motion Studio')
const safeName = (name) => String(name).normalize().replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0, 90)
const shutdownBridge = () => { bridge?.abort(); bridge = undefined }

function trusted(event) {
  return window && event.sender === window.webContents && event.senderFrame === window.webContents.mainFrame
}
function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!trusted(event)) throw new Error('Untrusted request')
    return fn(...args)
  })
}

function createWindow() {
  window = new BrowserWindow({
    width: 1440, height: 940, minWidth: 790, minHeight: 630,
    title: 'DIGITAL TWIN — Wrist Motion Studio',
    backgroundColor: '#0d1218',
    titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 21 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true,
      sandbox: true, nodeIntegration: false, backgroundThrottling: false
    }
  })
  window.webContents.setWindowOpenHandler(() => ({action:'deny'}))
  window.webContents.on('will-navigate', event => event.preventDefault())
  window.webContents.on('select-bluetooth-device', (event, devices, callback) => {
    event.preventDefault()
    selectDevice = callback
    window.webContents.send('bluetooth-devices', devices.map(({deviceId,deviceName})=>({deviceId,deviceName})))
  })
  window.on('closed', () => { shutdownBridge(); selectDevice?.(''); selectDevice=undefined; window=undefined })
  window.loadFile(path.join(__dirname,'../dist/index.html'))
}

async function streamStudio(signal) {
  while (!signal.aborted) {
    try {
      const response = await fetch('http://127.0.0.1:8777/events', { signal })
      if (!response.ok || !response.body) throw new Error('Studio unavailable')
      const decoder = new TextDecoder()
      let remaining = ''
      for await (const chunk of response.body) {
        remaining += decoder.decode(chunk, {stream:true})
        let split
        while ((split=remaining.indexOf('\n'))>=0) {
          const line=remaining.slice(0,split).trimEnd()
          remaining=remaining.slice(split+1)
          if (line.startsWith('data: ')) {
            try { window?.webContents.send('bridge-frame', JSON.parse(line.slice(6))) } catch {}
          }
        }
      }
    } catch {
      if (!signal.aborted) window?.webContents.send('bridge-frame', {connected:false,error:'Local IMU Studio is unavailable'})
    }
    if (!signal.aborted) await new Promise(resolve=>setTimeout(resolve,1000))
  }
}

handle('choose-bluetooth', id => {
  if (typeof id !== 'string') return
  const callback=selectDevice
  selectDevice=undefined
  callback?.(id)
})
handle('bridge-start', () => {
  shutdownBridge()
  bridge=new AbortController()
  void streamStudio(bridge.signal)
})
handle('bridge-stop', shutdownBridge)
handle('bridge-connect', async (mode, value) => {
  if (!['ble','usb'].includes(mode) || typeof value !== 'string' || value.length>160) throw new Error('Invalid connection')
  const response=await fetch('http://127.0.0.1:8777/api/connect',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(mode==='usb'?{mode,port:value}:{mode,name:value}),signal:AbortSignal.timeout(4000)
  })
  if(!response.ok) throw new Error((await response.json()).message)
  return response.json()
})
handle('bridge-disconnect', async () => {
  await fetch('http://127.0.0.1:8777/api/disconnect',{method:'POST',signal:AbortSignal.timeout(3500)})
})
handle('bridge-options', async () => {
  const response=await fetch('http://127.0.0.1:8777/api/options',{signal:AbortSignal.timeout(2400)})
  return response.json()
})
handle('library-path', () => folder())
handle('library-choose', async () => {
  const result=await dialog.showOpenDialog(window,{properties:['openDirectory','createDirectory'],defaultPath:folder()})
  if(!result.canceled) {
    recordingFolder=result.filePaths[0]
    await fs.mkdir(app.getPath('userData'),{recursive:true})
    await fs.writeFile(path.join(app.getPath('userData'),'recording-folder'),recordingFolder)
  }
  return folder()
})
handle('library-list', async () => {
  await fs.mkdir(folder(),{recursive:true})
  const items=await fs.readdir(folder(),{withFileTypes:true})
  return items.filter(item=>item.isFile() && item.name.endsWith('.motion.json')).map(item=>item.name).sort().reverse()
})
handle('library-save', async (title, contents) => {
  if(typeof contents!=='string') throw new Error('Invalid recording')
  await fs.mkdir(folder(),{recursive:true})
  const stamp=new Date().toISOString().replace(/[:.]/g,'-')
  const name=`${stamp} ${safeName(title)||'Motion'}.motion.json`
  const file=path.join(folder(),name), pending=file+'.pending'
  await fs.writeFile(pending,contents)
  await fs.rename(pending,file)
  return name
})
handle('library-read', async name => {
  if(typeof name!=='string'||path.basename(name)!==name||!name.endsWith('.motion.json')) throw new Error('Invalid filename')
  return fs.readFile(path.join(folder(),name),'utf8')
})
handle('import-recording', async () => {
  const result=await dialog.showOpenDialog(window,{properties:['openFile'],filters:[{name:'Motion Recording',extensions:['json']}]})
  return result.canceled?null:fs.readFile(result.filePaths[0],'utf8')
})
handle('export-recording', async (title, format, contents) => {
  if (!['csv','json'].includes(format)||typeof contents!=='string') throw new Error('Invalid export')
  const result=await dialog.showSaveDialog(window,{defaultPath:path.join(folder(),(safeName(title)||'Motion')+'.'+format)})
  if(!result.canceled) await fs.writeFile(result.filePath,contents)
  return !result.canceled
})
handle('fullscreen', () => window.setFullScreen(!window.isFullScreen()))
app.whenReady().then(async () => {
  try { recordingFolder=await fs.readFile(path.join(app.getPath('userData'),'recording-folder'),'utf8') } catch {}
  createWindow()
  app.on('activate',()=>{if(!window)createWindow()})
})
app.on('window-all-closed', () => app.quit())
