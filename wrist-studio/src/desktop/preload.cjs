const { contextBridge, ipcRenderer } = require('electron')
const subscribe = (channel, callback) => {
  const listener=(_event,value)=>callback(value)
  ipcRenderer.on(channel,listener)
  return ()=>ipcRenderer.removeListener(channel,listener)
}
const call = channel => (...args) => ipcRenderer.invoke(channel,...args)
contextBridge.exposeInMainWorld('desktop', {
  bluetoothDevices: cb=>subscribe('bluetooth-devices',cb), chooseBluetooth:call('choose-bluetooth'),
  bridgeFrame:cb=>subscribe('bridge-frame',cb), bridgeStart:call('bridge-start'),bridgeStop:call('bridge-stop'),
  bridgeConnect:call('bridge-connect'),bridgeDisconnect:call('bridge-disconnect'),bridgeOptions:call('bridge-options'),
  libraryPath:call('library-path'),libraryChoose:call('library-choose'),libraryList:call('library-list'),
  librarySave:call('library-save'),libraryRead:call('library-read'),importRecording:call('import-recording'),
  exportRecording:call('export-recording'),fullscreen:call('fullscreen')
})
