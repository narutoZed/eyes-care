'use strict';

const {app, BrowserWindow, Tray, Menu, screen, ipcMain, protocol, net} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {Readable} = require('node:stream');
const desktopControls=require('./desktop.cjs');
const {Clock, FOCUS, SCENES, isScene, following} = require('./clock.cjs');

app.setName('望远');
app.setAppUserModelId('local.wangyuan.eye-care');
protocol.registerSchemesAsPrivileged([{scheme:'eye-care', privileges:{standard:true, secure:true, supportFetchAPI:true,stream:true}}]);

const origin = 'eye-care://local';
const icon = path.join(__dirname, 'icon.png');
const settings = path.join(app.getPath('userData'), 'focus.json');
let saved;
try { saved = JSON.parse(fs.readFileSync(settings, 'utf8')); } catch {}
const clock = new Clock(saved || {});
let main, rest, tray, display, timer, standby, warmName, quitting = false;
let wallpaperEnabled=!!saved?.lakeWallpaper,desktopBusy=false;
const desktop=desktopControls(app.getPath('userData'),app.getVersion(),()=>{
  wallpaperEnabled=false;if(!quitting){persist();publish();}
});

function persist() {
  try {
    fs.mkdirSync(path.dirname(settings), {recursive:true});
    fs.writeFileSync(settings + '.tmp', JSON.stringify({...clock.save(),lakeWallpaper:wallpaperEnabled}));
    fs.renameSync(settings + '.tmp', settings);
  } catch (err) { console.error('保存计时设置失败', err.message); }
}

async function movie(request) {
  const file=path.join(__dirname,'../src/桌面/lake.mp4');
  const {size}=await fs.promises.stat(file),range=request.headers.get('range');
  const headers={'Content-Type':'video/mp4','Accept-Ranges':'bytes'};
  let start=0,end=size-1;
  if(range){
    const m=/^bytes=(\d*)-(\d*)$/.exec(range);
    if(m && (m[1]||m[2])){
      if(m[1]){start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]));}
      else start=Math.max(0,size-Number(m[2]));
    }else start=size;
    if(start>end)return new Response(null,{status:416,headers:{...headers,'Content-Range':'bytes */'+size}});
    headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
  }
  headers['Content-Length']=String(end-start+1);
  const body=request.method==='HEAD'?null:Readable.toWeb(fs.createReadStream(file,{start,end}));
  return new Response(body,{status:range?206:200,headers});
}
function serve(request) {
  const url = new URL(request.url);
  if (!['GET','HEAD'].includes(request.method) || url.host !== 'local') return new Response(null, {status:403});
  let parts;
  try { parts = decodeURIComponent(url.pathname).slice(1).split('/'); }
  catch { return new Response(null, {status:400}); }
  if(parts.join('/')==='scene/桌面/lake.mp4')return movie(request).catch(()=>new Response(null,{status:404}));
  const dir = parts.shift();
  if (!['ui','scene'].includes(dir) || !parts.length ||
      parts.some(p => !p || p === '.' || p === '..' || /[\\:\x00]/.test(p)) ||
      !/\.(html|css|js|png|jpg|webp|woff2)$/i.test(parts.at(-1))) return new Response(null, {status:404});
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
    const area=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workAreaSize;
    main = makeWindow('main', {title:'望远', width:Math.min(920,area.width), height:Math.min(566,area.height),
      minWidth:Math.min(360,area.width), minHeight:Math.min(360,area.height), backgroundColor:'#f8f7f0',
      titleBarStyle:'hidden', titleBarOverlay:{color:'#f8f7f0',symbolColor:'#19332b',height:32}});

    main.once('ready-to-show', () => main?.show());
    main.on('close', e => { if (!quitting) { e.preventDefault(); main.hide(); } });
    main.on('closed', () => { main = null; });
  } else { if (main.isMinimized()) main.restore(); main.show(); main.focus(); }
}

const snapshot = () => ({...clock.snapshot(Date.now()),display,warmName,wallpaperEnabled,desktopBusy});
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

function restBounds(){
  const {x,y,width:w,height:h}=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width=Math.floor(Math.min(1480,w*.94,h*.90*16/9)),height=Math.floor(width*9/16);
  return {x:x+Math.floor((w-width)/2),y:y+Math.floor((h-height)/2),width,height};
}
const paintedRest=new WeakSet();
function revealRest(win){
  if(rest!==win||win.isDestroyed())return;
  win.webContents.send('rest-display',display);
  win.show();win.focus();
}
function newRest(){
  const win=makeWindow('rest',{title:'望远 · 休息一下',frame:false,backgroundColor:'#536963',...restBounds()});
  win.once('ready-to-show',()=>{paintedRest.add(win);revealRest(win);});
  return win;
}
function prepareRest(){
  if(quitting||rest||clock.end)return;
  const name=SCENES[clock.scene==='rotate'?following(clock.last):clock.scene];
  if(standby&&name===warmName)return;
  if(standby){standby.destroy();standby=null;}
  warmName=name;
  // Preload a single paused page; the same BrowserWindow is revealed on demand.
  standby=newRest();
}
function showRest(){
  const first=SCENES[clock.last];
  display={end:clock.end,first,next:clock.scene==='rotate'?SCENES[following(clock.last)]:null};
  if(standby&&warmName!==first){standby.destroy();standby=null;}
  const win=standby||newRest();standby=null;warmName=null;rest=win;
  win.setBounds(restBounds());
  if(paintedRest.has(win))revealRest(win);
  win.on('closed',()=>{
    rest=null;display=null;
    if(clock.finish(Date.now()))changed();
    if(!quitting)setImmediate(prepareRest);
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
  if (event.sender === standby?.webContents) return 'standby';
  return '';
}
ipcMain.handle('state', event => source(event) ? snapshot() : null);
ipcMain.handle('act', async (event, action, value) => {
  const from = source(event);
  if (from === 'rest') {
    if (action === 'finish') finishRest();
    if (action === 'advanced' && display?.next && SCENES[clock.last] !== display.next) {
      clock.last = following(clock.last); persist();
    }
  } else if (from === 'main') {
    if(action==='wallpaper'||action==='screensaver'){
      if(desktopBusy)return;
      desktopBusy=true;publish();
      try{
        if(action==='screensaver')await desktop.screensaver();
        else if(wallpaperEnabled){desktop.stop();wallpaperEnabled=false;persist();}
        else{await desktop.wallpaper();wallpaperEnabled=true;persist();}
      }finally{desktopBusy=false;publish();}
      return;
    }
    if (action === 'rest') return startRest();
    if (action === 'finish' && clock.end) return finishRest();
    if (clock.end) return;
    if (action === 'mode') clock.setMode(value);
    else if (action === 'toggle') clock.toggle(Date.now());
    else if (action === 'reset' && clock.mode === 'manual') { clock.left = FOCUS; clock.deadline = 0; }
    else if (action === 'scene' && (value === 'rotate' || isScene(value))) clock.scene = value;
    else return;
    changed();
    if(action==='scene')prepareRest();
  }
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (app.isReady()) openMain(); });
  app.on('before-quit', () => { quitting = true; desktop.stop();clearInterval(timer); });
  app.whenReady().then(() => {
    protocol.handle('eye-care', serve);
    const {session} = require('electron');
    session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'fullscreen'));
    session.defaultSession.webRequest.onBeforeRequest((details, cb) =>
      cb({cancel: /^(https?|wss?|ftp):/i.test(details.url)}));
    tray = new Tray(icon); tray.setToolTip('望远 · 专注与休息');
    tray.on('click', openMain); refreshTray(); openMain();
    main.once('ready-to-show',prepareRest);
    if(wallpaperEnabled)desktop.wallpaper().catch(err=>{console.warn(err.message);wallpaperEnabled=false;persist();publish();});
    timer = setInterval(() => {
      const event = clock.tick(Date.now());
      if (event === 'rest') showRest();
      else if (event === 'finish') finishRest();
      else if (event) changed();
      else publish();
    }, 500);
  });
}
