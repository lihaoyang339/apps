'use strict';

const { app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage,
  Notification, screen, Tray } = require('electron');
const path = require('node:path');
const { Store } = require('./store.cjs');

const icon = path.join(__dirname, '../assets/icon.png');
let store, workspace, line, tray;
let quitting = false;
let edgeSince = null;
let leaveSince = null;
let until = 0;
let notifications = new Set();
let shortcutEnabled;
const t = (zh, en) => store?.state.preferences.language === 'en' ? en : zh;

function createWindow(file, options) {
  const win = new BrowserWindow({
    show: false,
    icon,
    ...options,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true,
      nodeIntegration: false, sandbox: true
    }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.loadFile(path.join(__dirname, '../renderer/index.html'), { query: { view: file } });
  return win;
}

function openWorkspace(action, id) {
  line?.hide();
  workspace.show();
  workspace.focus();
  if (action) workspace.webContents.send('action', { action, id });
}

function showLine() {
  if (!store.state.preferences.language || store.loadError) return openWorkspace();
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const { x, y, width, height } = display.workArea;
  line.setBounds({ x, y, width, height: Math.min(400, Math.round(height * 0.55)) });
  line.showInactive();
  until = Date.now() + 2200;
  leaveSince = null;
}

function pollPointer() {
  if (!store.state.preferences.language || store.loadError) return;
  const now = Date.now();
  const point = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(point);
  if (line.isVisible()) {
    const { x, y, width, height } = line.getBounds();
    const inside = point.x >= x && point.x < x + width && point.y >= y && point.y < y + height;
    leaveSince = inside ? null : (leaveSince ?? now);
    if (leaveSince !== null && now > until && now - leaveSince > 280) line.hide();
  } else {
    const edge = display.workArea.y;
    if (!store.state.preferences.autoReveal || point.y < edge || point.y > edge + 2) {
      edgeSince = null;
    } else {
      edgeSince ??= now;
      if (now - edgeSince > 350) { edgeSince = null; showLine(); }
    }
  }
}

function refreshControls() {
  if (shortcutEnabled !== store.state.preferences.shortcut) {
    globalShortcut.unregisterAll();
    shortcutEnabled = store.state.preferences.shortcut;
    if (shortcutEnabled) globalShortcut.register('Control+Alt+N', () => openWorkspace('new'));
  }
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: t('打开待办', 'Open My Notes'), click: () => openWorkspace() },
    { label: t('新增便签', 'New Note'), click: () => openWorkspace('new') },
    { label: t('查看晾衣绳', 'Show Clothesline'), click: showLine },
    { type: 'separator' },
    { label: t('退出 HangNotes', 'Quit HangNotes'), click: () => app.quit() }
  ]));
}

function checkDeadlines() {
  if (!Notification.isSupported() || store.loadError) return;
  const now = Date.now();
  const active = new Set();
  for (const note of store.state.notes) {
    if (note.completedAt || note.deletedAt || !note.dueAt) continue;
    const time = Date.parse(note.dueAt);
    const key = note.id + note.dueAt;
    active.add(key);
    if (time > now || time < now - 60_000 || notifications.has(key)) continue;
    notifications.add(key);
    const notification = new Notification({ title: t('HangNotes · 已到截止时间', 'HangNotes · Deadline reached'),
      body: note.text.slice(0, 150), icon });
    notification.on('click', () => openWorkspace('edit', note.id));
    notification.show();
  }
  notifications = new Set([...notifications].filter(key => active.has(key)));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (workspace) openWorkspace(); });
  app.on('before-quit', () => { quitting = true; globalShortcut.unregisterAll(); });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    app.setAppUserModelId('com.hangnotes.windows');
    store = new Store(app.getPath('userData'));
    workspace = createWindow('workspace', { width: 1000, height: 690, minWidth: 680, minHeight: 500, title: 'HangNotes' });
    line = createWindow('line', { width: 800, height: 380, frame: false, skipTaskbar: true,
      alwaysOnTop: true, resizable: false, movable: false, maximizable: false, title: 'HangNotes Clothesline' });
    workspace.once('ready-to-show', () => workspace.show());
    workspace.on('close', event => {
      if (quitting) return;
      event.preventDefault();
      if (store.state.preferences.closeToTray) workspace.hide();
      else app.quit();
    });
    tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 20, height: 20 }));
    tray.setToolTip('HangNotes');
    tray.on('click', () => openWorkspace());
    refreshControls();
    const trusted = event => [workspace, line].some(win =>
      event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame);
    ipcMain.handle('state', event => {
      if (!trusted(event)) return { error: 'UNAUTHORIZED' };
      try { return { state: store.snapshot() }; } catch { return { error: 'LOAD_FAILED' }; }
    });
    ipcMain.handle('command', (event, command) => {
      if (!trusted(event)) return { error: 'UNAUTHORIZED' };
      try {
        const result = store.dispatch(command);
        for (const win of [workspace, line]) win.webContents.send('state-changed', result.state);
        if (command.type === 'preferences') refreshControls();
        return result;
      } catch (error) {
        return { error: ['LOAD_FAILED', 'SAVE_FAILED', 'CONFLICT'].includes(error.message) ? error.message : 'INVALID' };
      }
    });
    ipcMain.on('view', (event, action, id) => {
      if (!trusted(event)) return;
      if (action === 'line') showLine();
      if (action === 'close-line') line.hide();
      if (action === 'new') openWorkspace('new');
      if (action === 'workspace') openWorkspace();
      if (action === 'edit' && store.state.notes.some(note => note.id === id)) openWorkspace('edit', id);
    });
    setInterval(pollPointer, 90).unref();
    setInterval(checkDeadlines, 10000).unref();
  });
}
