// Optional hardware check. It expects the watch to be available to a new Bluetooth client.
const { app } = require('electron')
const { mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
app.setPath('userData', mkdtempSync(path.join(tmpdir(),'wrist-ble-test-')))
require('../desktop/main.cjs')
app.on('browser-window-created', (_,win) => win.webContents.once('did-finish-load',async()=>{
  const ui=code=>win.webContents.executeJavaScript(code,true)
  let status=''
  try {
    await new Promise(resolve=>setTimeout(resolve,700))
    await ui("document.querySelector('#connect').click()")
    for(let i=0;i<64;i++){
      await new Promise(resolve=>setTimeout(resolve,250))
      const current=await ui(`({status:document.querySelector('#linkStatus span').textContent,
        live:document.querySelector('#feed').textContent, choose:!!document.querySelector('#dialog[open] #scanList button'),
        sample:document.querySelector('#gyro strong').textContent, hz:document.querySelector('#receivedHz').textContent})`)
      status=current.status
      if(current.choose){await ui("document.querySelector('#scanList button').click()");console.log('Direct BLE device discovered');continue}
      if(current.live==='LIVE' && current.sample!=='—' && current.hz!=='—'){
        console.log('PASS: Direct desktop BLE services, notification, validation and six-axis streaming', current)
        app.exit(0);return
      }
    }
    console.error('Direct BLE did not finish the connection:',status)
    app.exit(2)
  }catch(error){console.error(error.stack);app.exit(1)}
}))
setTimeout(()=>app.exit(124),24000).unref()
