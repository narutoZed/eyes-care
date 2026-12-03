// Exercise the real desktop program on a disposable Windows runner.
import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import {mkdtemp, readFile} from 'node:fs/promises';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

if (process.platform !== 'win32' || !process.env.CI) throw Error('Run on a Windows CI runner.');
const appDir = path.dirname(fileURLToPath(import.meta.url));
const runtime = JSON.parse(await readFile(path.join(appDir,'runtime.json'),'utf8'));
const exe = path.join(process.env.LOCALAPPDATA,'eye-care','runtime',runtime.version+'-'+process.arch,'electron.exe');
const profile = await mkdtemp(path.join(os.tmpdir(),'eye-care-'));
const listener = net.createServer();
await new Promise(resolve => listener.listen(0,'127.0.0.1',resolve));
const port = listener.address().port;
await new Promise(resolve => listener.close(resolve));
const child = spawn(exe,[appDir,'--user-data-dir='+profile,'--remote-debugging-port='+port,
  '--use-angle=swiftshader','--enable-unsafe-swiftshader'],{stdio:'inherit'});
const sockets = [];
async function until(fn, label, timeout=55000) {
  const limit = Date.now()+timeout;
  let last;
  while (Date.now()<limit) {
    if (child.exitCode !== null) throw Error('App exited '+child.exitCode);
    try { const value = await fn(); if (value) return value; } catch (e) { last=e; }
    await sleep(250);
  }
  throw Error(label + (last ? ' ('+ last.message +')' : ''));
}
async function connect(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  sockets.push(socket);
  await new Promise((ok,fail) => {socket.onopen=ok; socket.onerror=fail;});
  let serial=0;
  const pending=new Map();
  socket.onmessage=event => {
    const msg=JSON.parse(event.data);
    if (msg.method === 'Runtime.exceptionThrown') console.error(JSON.stringify(msg.params.exceptionDetails));
    if (!pending.has(msg.id)) return;
    const {ok,fail}=pending.get(msg.id); pending.delete(msg.id);
    if (msg.error) fail(Error(msg.error.message)); else ok(msg.result);
  };
  const send=(method,params={}) => new Promise((ok,fail) => {
    const id=++serial; pending.set(id,{ok,fail}); socket.send(JSON.stringify({id,method,params}));
  });
  await send('Runtime.enable');
  return async expression => {
    const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,timeout:10000});
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
}
try {
  const targets=async()=> (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  const find=async name=>(await targets()).find(t=>t.url.endsWith('/ui/'+name+'.html'));
  const main=await connect(await until(()=>find('main'),'main window'));
  await until(()=>main("document.querySelector('#schedule')?.getAttribute('aria-pressed') === 'true'"),'work mode');
  await main("document.querySelector('#manual').click()");
  await until(()=>main("document.querySelector('#manual').getAttribute('aria-pressed') === 'true'"),'manual mode');
  await main("document.querySelector('#toggle').click()");
  await until(()=>main("document.querySelector('#toggle').textContent === '暂停专注'"),'manual start');
  await main("document.querySelector('#rest').click()");
  const rest=await connect(await until(()=>find('rest'),'rest window'));
  await until(()=>rest("document.querySelector('#opening')?.naturalWidth > 0"),'opening frame');
  const renderer=await until(()=>rest("document.querySelector('iframe.visible')?.contentDocument?.documentElement.dataset.renderer"),'first live scene');
  console.log('First scene rendered with',renderer);
  await rest("window.wangyuanViewport.set(10,.5,.5)");
  assert.equal(await rest("document.querySelector('iframe.visible').contentWindow.wangyuanViewport.state.zoom"),10);
  const next=await until(()=>rest("Array.from(document.querySelectorAll('iframe.visible')).find(f=>f.title==='竹雨')?.contentDocument?.documentElement.dataset.renderer"),'scene dissolve');
  console.log('Second scene rendered with',next);
  await until(async()=> !(await find('rest')),'automatic end of minute',55000);
  assert.ok(await main("window.focusApp.state().then(s=>s.mode==='manual' && s.deadline>Date.now())"));
  console.log('Passed focus start, opening frame, live scenes, 10x zoom, transition, timed close and resume.');
} finally {
  for(const socket of sockets) socket.close();
  if(child.pid && child.exitCode===null) execFileSync('taskkill',['/pid',String(child.pid),'/t','/f'],{stdio:'ignore'});
}
