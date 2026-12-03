'use strict';

const {app, BrowserWindow, Tray, Menu, screen, ipcMain, protocol, net} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {Clock, FOCUS, SCENES, isScene, following} = require('./clock.cjs');

app.setName('望远');
app.setAppUserModelId('local.wangyuan.eye-care');
protocol.registerSchemesAsPrivileged([{scheme:'eye-care', privileges:{standard:true, secure:true, supportFetchAPI:true}}]);

const origin = 'eye-care://local';
const icon = path.join(__dirname, 'icon.png');
const settings = path.join(app.getPath('userData'), 'focus.json');
let saved;
try { saved = JSON.parse(fs.readFileSync(settings, 'utf8')); } catch {}
const clock = new Clock(saved || {});
let main, rest, tray, display, timer, quitting = false;

function persist() {
  try {
    fs.mkdirSync(path.dirname(settings), {recursive:true});
    fs.writeFileSync(settings + '.tmp', JSON.stringify(clock.save()));
    fs.renameSync(settings + '.tmp', settings);
  } catch (err) { console.error('保存计时设置失败', err.message); }
}

function serve(request) {
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.host !== 'local') return new Response(null, {status:403});
  let parts;
  try { parts = decodeURIComponent(url.pathname).slice(1).split('/'); }
  catch { return new Response(null, {status:400}); }
  const dir = parts.shift();
  if (!['ui','scene'].includes(dir) || !parts.length ||
      parts.some(p => !p || p === '.' || p === '..' || /[\\:\x00]/.test(p)) ||
      !/\.(html|css|js|png|jpg|webp)$/i.test(parts.at(-1))) return new Response(null, {status:404});
  const root = dir === 'ui' ? path.join(__dirname, 'ui') : path.join(__dirname, '..', 'src');
  return net.fetch(pathToFileURL(path.join(root, ...parts)).href)
    .catch(() => new Response(null, {status:404}));
}

function makeWindow(page, options) {
  const win = new BrowserWindow({...options, icon, show:false, autoHideMenuBar:true,
    webPreferences:{preload:path.join(__dirname, 'preload.cjs'), sandbox:true, contextIsolation:true, nodeIntegration:false}});
  const contents = win.webContents;
  contents.setAudioMuted(true);
  contents.setWindowOpenHandler(() => ({action:'deny'}));
  contents.on('will-navigate', event => event.preventDefault());
  contents.on('will-frame-navigate', event => {
    if (event.isMainFrame || !event.url.startsWith(origin + '/scene/')) event.preventDefault();
  });
  void win.loadURL(origin + '/ui/' + page + '.html');
  return win;
}

function openMain() {
  if (!main) {
    main = makeWindow('main', {title:'望远', width:456, height:550, minWidth:400, minHeight:505, backgroundColor:'#edf3eb'});
    main.once('ready-to-show', () => main?.show());
    main.on('close', e => { if (!quitting) { e.preventDefault(); main.hide(); } });
    main.on('closed', () => { main = null; });
  } else { if (main.isMinimized()) main.restore(); main.show(); main.focus(); }
}

const snapshot = () => ({...clock.snapshot(Date.now()), display});
function publish() {
  if (main?.isVisible() && !main.webContents.isLoadingMainFrame()) main.webContents.send('state', snapshot());
}
function refreshTray() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    {label:'打开望远', click:openMain}, {label:'休息一下', click:() => startRest()},
    {label:clock.mode === 'schedule' ? (clock.muted ? '恢复提醒' : '暂停提醒') : (clock.deadline ? '暂停专注' : '开始专注'),
      enabled:!clock.end, click:() => { clock.toggle(Date.now()); changed(); }},
    {type:'separator'}, {label:'退出望远', click:() => app.quit()}
  ]));
}
function changed() { persist(); refreshTray(); publish(); }

function showRest() {
  const {x, y, width:w, height:h} = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width = Math.floor(Math.min(1480, w * .94, h * .90 * 16/9)), height = Math.floor(width * 9/16);
  display = {end:clock.end, first:SCENES[clock.last],
    next:clock.scene === 'rotate' ? SCENES[following(clock.last)] : null};
  rest = makeWindow('rest', {title:'望远 · 休息一下', frame:false, backgroundColor:'#536963',
    x:x+Math.floor((w-width)/2), y:y+Math.floor((h-height)/2), width, height});
  const win = rest;
  win.once('ready-to-show', () => { if (!win.isDestroyed()) { win.show(); win.focus(); } });
  win.on('closed', () => {
    rest = null; display = null;
    if (clock.finish(Date.now())) changed();
  });
  changed();
}
function startRest() {
  if (clock.startRest(Date.now())) showRest();
  else if (rest) { rest.show(); rest.focus(); }
}
function finishRest() {
  clock.finish(Date.now());
  if (rest) rest.destroy();
  changed();
}

function source(event) {
  if (event.senderFrame !== event.sender.mainFrame) return '';
  if (event.sender === main?.webContents) return 'main';
  if (event.sender === rest?.webContents) return 'rest';
  return '';
}
ipcMain.handle('state', event => source(event) ? snapshot() : null);
ipcMain.handle('act', (event, action, value) => {
  const from = source(event);
  if (from === 'rest') {
    if (action === 'finish') finishRest();
    if (action === 'advanced' && display?.next && SCENES[clock.last] !== display.next) {
      clock.last = following(clock.last); persist();
    }
  } else if (from === 'main') {
    if (action === 'rest') return startRest();
    if (clock.end) return;
    if (action === 'mode') clock.setMode(value);
    else if (action === 'toggle') clock.toggle(Date.now());
    else if (action === 'reset' && clock.mode === 'manual') { clock.left = FOCUS; clock.deadline = 0; }
    else if (action === 'scene' && (value === 'rotate' || isScene(value))) clock.scene = value;
    else return;
    changed();
  }
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (app.isReady()) openMain(); });
  app.on('before-quit', () => { quitting = true; clearInterval(timer); });
  app.whenReady().then(() => {
    protocol.handle('eye-care', serve);
    const {session} = require('electron');
    session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'fullscreen'));
    session.defaultSession.webRequest.onBeforeRequest((details, cb) =>
      cb({cancel: /^(https?|wss?|ftp):/i.test(details.url)}));
    tray = new Tray(icon); tray.setToolTip('望远 · 专注与休息');
    tray.on('click', openMain); refreshTray(); openMain();
    timer = setInterval(() => {
      const event = clock.tick(Date.now());
      if (event === 'rest') showRest();
      else if (event === 'finish') finishRest();
      else if (event) changed();
      else publish();
    }, 500);
  });
}
