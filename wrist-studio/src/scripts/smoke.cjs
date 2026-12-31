// Runs the real Electron window against the locally connected IMU Studio.
const { app } = require('electron')
const { mkdtempSync, writeFileSync, readdirSync, existsSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const scratch = mkdtempSync(path.join(tmpdir(), 'wrist-studio-test-'))
app.setPath('userData', scratch)
app.setPath('documents', scratch)
require('../desktop/main.cjs')
app.on('browser-window-created', (_, win) => {
  const failures = []
  win.webContents.on('console-message', (event, details) => {
    if (details?.level === 'error') failures.push(details.message)
  })
  win.webContents.on('preload-error', (_event, _preload, error) => failures.push(String(error)))
  win.webContents.once('did-finish-load', async () => {
    try {
      const evaluate = code => win.webContents.executeJavaScript(code)
      const waitFor = async (code, attempts = 40) => {
        for (let i = 0; i < attempts; i++) {
          if (await evaluate(code)) return
          await new Promise(resolve => setTimeout(resolve,150))
        }
        throw new Error('Timeout: '+code+' '+JSON.stringify(failures))
      }
      await waitFor("document.querySelector('#scene canvas') && !document.querySelector('#liveChart canvas').hidden")
      const live = await evaluate("new Promise(resolve=>{const wait=()=>resolve(document.querySelector('#feed').textContent);setTimeout(wait,1300)})")
      if(live==='LIVE'){
        await waitFor("document.querySelector('#gyro strong').textContent !== '—'")
        const reading = await evaluate("({ gyro:[...document.querySelectorAll('#gyro strong')].map(el=>el.textContent), fps:document.querySelector('#fps').textContent, link:document.querySelector('#receivedHz').textContent })")
        console.log('LIVE', reading)
      }else console.log('LIVE hardware unavailable in this run:', live, failures)
      const screenshot = process.env.WRIST_SCREENSHOT
      if(screenshot)writeFileSync(screenshot,(await win.webContents.capturePage()).toPNG())
      if(live!=='LIVE')await evaluate("document.querySelector('#simulation').click()")
      await waitFor("['LIVE','SIMULATION MODE'].includes(document.querySelector('#feed').textContent) && !document.querySelector('#startRecording').disabled")
      await evaluate("document.querySelector('#startRecording').click(); document.querySelector('#nameValue').value='Smoke test';document.querySelector('#nameForm').requestSubmit()")
      await new Promise(resolve=>setTimeout(resolve,750))
      await evaluate("[...document.querySelectorAll('#liveActions button')].at(-1).click()")
      const folder = path.join(scratch,'Wrist Motion Studio')
      for(let i=0;i<22 && (!existsSync(folder)||!readdirSync(folder).some(name=>name.endsWith('.motion.json')));i++)
        await new Promise(resolve=>setTimeout(resolve,130))
      assert(existsSync(folder)&&readdirSync(folder).some(name=>name.endsWith('.motion.json')))
      await evaluate("document.querySelector('[data-page=recordings]').click();document.querySelector('#playTake').click()")
      await waitFor("parseFloat(document.querySelector('#playClock').textContent)>0.2")
      await evaluate("document.querySelector('#analyzeTake').click()")
      await waitFor("document.querySelectorAll('#stats strong').length>=7")
      if(live==='LIVE')await evaluate("document.querySelector('#simulation').click()")
      await evaluate("document.querySelector('[data-page=live]').click()")
      await waitFor("document.querySelector('#feed').textContent === 'SIMULATION MODE'")
      await evaluate("document.querySelector('[data-page=gestures]').click();document.querySelector('#gestureName').value='Demo';document.querySelector('#trainGesture').click()")
      await waitFor("document.querySelector('#gestureList').textContent.includes('Demo')")
      await evaluate("document.querySelector('[data-page=calibration]').click()")
      await waitFor("document.querySelector('#calBias').textContent.includes('°/s')")
      if(live==='LIVE') {
        await evaluate("document.querySelector('[data-page=live]').click();document.querySelector('#bridge').click();document.querySelector('#bridgeAttach').click()")
        await waitFor("document.querySelector('#feed').textContent === 'LIVE'")
      }
      if(failures.length) console.log('Renderer diagnostics',failures)
      console.log('PASS: 3D renderer, simulation labeling, recording to disk, playback, analysis, gesture training, calibration UI')
      app.exit(0)
    }catch(error){console.error(error.stack);app.exit(1)}
  })
})
setTimeout(()=>app.exit(124),35000).unref()
