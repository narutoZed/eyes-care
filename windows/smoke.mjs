// Exercise the real desktop program on a disposable Windows runner.
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {mkdtemp, readFile, writeFile} from 'node:fs/promises';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

if (process.platform !== 'win32' || !process.env.CI) throw Error('Run on a Windows CI runner.');
const appDir = path.dirname(fileURLToPath(import.meta.url));
const runtime = JSON.parse(await readFile(path.join(appDir,'runtime.json'),'utf8'));
const packaged = process.argv[2] && path.resolve(process.argv[2]);
const exe = packaged || path.join(process.env.LOCALAPPDATA,'eye-care','runtime',runtime.version+'-'+process.arch,'electron.exe');
const profile = await mkdtemp(path.join(os.tmpdir(),'eye-care-'));
const listener = net.createServer();
await new Promise(resolve => listener.listen(0,'127.0.0.1',resolve));
const port = listener.address().port;
await new Promise(resolve => listener.close(resolve));
const child = spawn(exe,[...(packaged ? [] : [appDir]),'--user-data-dir='+profile,'--remote-debugging-port='+port,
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
  const contexts=new Map();
  function settle(id,error,result){
    const job=pending.get(id);
    if(!job)return;
    clearTimeout(job.timer);pending.delete(id);
    if(error)job.fail(error);else job.ok(result);
  }
  socket.onclose=()=>{for(const id of pending.keys())settle(id,Error('Desktop target closed'));};
  socket.onmessage=event => {
    const msg=JSON.parse(event.data);
    if(msg.method==='Runtime.executionContextCreated'){
      const c=msg.params.context;
      if(c.auxData?.isDefault)contexts.set(c.auxData.frameId,c.id);
    }
    if(msg.method==='Runtime.exceptionThrown')console.error(JSON.stringify(msg.params.exceptionDetails));
    if(msg.id)settle(msg.id,msg.error?Error(msg.error.message):null,msg.result);
  };
  const send=(method,params={}) => new Promise((ok,fail) => {
    if(socket.readyState!==WebSocket.OPEN){fail(Error('Desktop target is closed'));return;}
    const id=++serial;
    const timer=setTimeout(()=>settle(id,Error('No reply to '+method)),18000);
    pending.set(id,{ok,fail,timer});socket.send(JSON.stringify({id,method,params}));
  });
  await send('Runtime.enable');await send('Page.enable');
  async function evaluate(expression,contextId) {
    const result=await send('Runtime.evaluate',{expression,contextId,awaitPromise:true,returnByValue:true,timeout:12000});
    if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
    return result.result.value;
  }
  evaluate.captureContent=async file=>{
    await evaluate('document.fonts.ready.then(()=>true)');
    const clip=await evaluate(`(()=>{
      const top=document.querySelector('main').getBoundingClientRect().top;
      return {x:0,y:top,width:innerWidth,height:innerHeight-top,scale:1};
    })()`);
    const {data}=await send('Page.captureScreenshot',{format:'png',clip,captureBeyondViewport:false});
    await writeFile(file,Buffer.from(data,'base64'));
  };
  evaluate.scene=async name=>{
    const {frameTree}=await send('Page.getFrameTree');
    const child=frameTree.childFrames?.find(f=>decodeURIComponent(f.frame.url).endsWith('/'+name+'.html'));
    const context=child && contexts.get(child.frame.id);
    if(!context)throw Error('Missing scene context '+name);
    return expression=>evaluate(expression,context);
  };
  return evaluate;
}
try {
  const targets=async()=> (await fetch('http://127.0.0.1:'+port+'/json/list',{signal:AbortSignal.timeout(4000)})).json();
  const find=async name=>(await targets()).find(t=>t.url.endsWith('/ui/'+name+'.html'));
  const main=await connect(await until(()=>find('main'),'main window'));
  await until(()=>main("document.querySelector('#schedule')?.getAttribute('aria-pressed') === 'true'"),'work mode');
  const layout=await main(`(()=>{
    const dial=document.querySelector('.dial').getBoundingClientRect(),card=document.querySelector('.timetable').getBoundingClientRect();
    return [document.querySelectorAll('#ticks line').length,Array.from(document.querySelectorAll('.slots li'),item=>item.textContent),
      innerWidth<=600||dial.right<=card.left,document.documentElement.scrollWidth<=innerWidth];
  })()`);
  assert.deepEqual(layout,[60,['09:45','10:30','11:15','12:00','14:15','15:00','15:45','16:30','17:15','18:00'],true,true]);
  assert.ok(await main(`['wallpaper','screensaver'].every(id=>{
    const b=document.getElementById(id);return b.closest('footer') && b.getBoundingClientRect().width>0 && b.tabIndex===0;
  }) && !document.querySelector('footer').textContent.includes('北京时间')`));
  if(process.arch==='x64')await main.captureContent('windows-main.png');
  await main("document.querySelector('#scenes').click()");
  await until(()=>main("document.querySelector('#scene-menu').matches(':popover-open')"),'open scenery menu');
  assert.equal(await main("document.querySelectorAll('[role=menuitemradio]').length"),7);
  assert.equal(await main("document.querySelectorAll('#scene-menu button').length"),7);
  await main("document.querySelector('[data-scene=lake]').click()");
  await until(()=>main("document.querySelector('#scene-label').textContent==='风景 · 晨雾山湖'"),'select lake');
  await main("document.querySelector('#scenes').click();document.querySelector('[data-scene=rotate]').click()");
  await until(()=>main("document.querySelector('#scene-label').textContent==='风景 · 依次轮换'"),'restore rotation');
  await main("document.querySelector('#toggle').click()");
  await until(()=>main("document.querySelector('#toggle').textContent==='恢复提醒'"),'pause schedule');
  await main("document.querySelector('#toggle').click()");
  await until(()=>main("document.querySelector('#toggle').textContent==='暂停提醒'"),'resume schedule');
  await main("document.querySelector('#manual').click()");
  await until(()=>main("document.querySelector('#manual').getAttribute('aria-pressed') === 'true'"),'manual mode');
  await main("document.querySelector('#toggle').click()");
  await until(()=>main("document.querySelector('#toggle').textContent === '暂停专注'"),'manual start');
  await main("document.querySelector('#toggle').click()");
  await until(()=>main("document.querySelector('#toggle').textContent==='继续专注' && !document.querySelector('#reset').hidden"),'pause manual focus');
  await main("document.querySelector('#reset').click()");
  await until(()=>main("document.querySelector('#time').textContent==='45:00' && document.querySelector('#reset').hidden"),'reset manual focus');
  await main("document.querySelector('#toggle').click()");
  await until(()=>main("document.querySelector('#toggle').textContent==='暂停专注'"),'resume manual test');
  await main("document.querySelector('#rest').click()");
  const restTarget=await until(()=>find('rest'),'rest window');
  const rest=await connect(restTarget);
  await until(()=>rest("document.querySelector('#opening')?.naturalWidth > 0"),'opening frame');
  const media=await rest(`(async()=>{
    const r=await fetch('/scene/'+encodeURIComponent('桌面')+'/lake.mp4',{headers:{Range:'bytes=0-63'}});
    const data=new Uint8Array(await r.arrayBuffer());
    return [r.status,data.length,String.fromCharCode(...data.slice(4,8))];
  })()`);
  assert.deepEqual(media,[206,64,'ftyp']);
  const renderer=await until(()=>rest("document.querySelector('iframe.visible')?.contentDocument?.documentElement.dataset.renderer"),'first live scene');
  console.log('First scene rendered with',renderer);
  const lake=await rest.scene('雾湖');
  const detail=await lake(`(async()=>{
    await WoodlandMammals.prepare();
    // Hosted Windows runners use a software adapter. Also compile and draw the
    // actual skinned GPU materials on a small target, independently of the UI's
    // choice of renderer for the entire landscape.
    const T=World.T,render=new T.WebGLRenderer({canvas:document.createElement('canvas'),antialias:true});
    render.setSize(160,120,false);
    render.debug.onShaderError=(gl,program)=>{throw Error(gl.getProgramInfoLog(program)||'Mammal shader failed');};
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(40,4/3,.02,30);
    const light=new T.DirectionalLight(0xffead0,2);
    light.position.set(-2,3,4);scene.add(light,new T.HemisphereLight(0xffffff,0x7b725a,1.1));
    const gl=render.getContext(),pixels=new Uint8Array(160*120*4);
    const details=['doe','rabbit'].map(kind=>{
      const animal=WoodlandMammals.create(kind,()=>0);
      const body=animal.meshes.find(m=>m.material.name===(kind==='doe'?'Body':'Rabbit'));
      const skin=body.geometry.getAttribute('_coatflow');
      animal.update(1.3);const a=animal.bones.fLp.getWorldPosition(new World.T.Vector3());
      animal.update(3.21);const b=animal.bones.fLp.getWorldPosition(new World.T.Vector3());
      scene.add(animal.root);animal.setDetail(200);
      const centre=animal.root.position.clone();centre.y+=kind==='doe'?.68:.25;
      camera.position.copy(centre).add(new T.Vector3(0,.10,kind==='doe'?2.8:1.3));camera.lookAt(centre);
      render.render(scene,camera);gl.readPixels(0,0,160,120,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      let lit=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i]>35||pixels[i+1]>35)lit++;
      scene.remove(animal.root);animal.meshes.forEach(m=>m.skeleton.dispose());
      return [kind,body.skeleton.bones.length,body.material.map.image.width,skin.count,a.distanceTo(b),lit];
    });
    render.dispose();render.forceContextLoss();return details;
  })()`);
  assert.equal(detail.length,2);
  for(const [name,bones,width,vertices,travel,lit] of detail){
    assert.ok(bones>=30&&width===2048&&vertices>500&&travel>.02&&lit>60,name+' textured moving mesh');
  }
  console.log('Verified rig, coat and foot motion:',JSON.stringify(detail));
  await rest("window.wangyuanViewport.set(10,.74,.57)");
  assert.equal(await lake("wangyuanViewport.state.zoom"),10);
  await rest("window.wangyuanViewport.set(10,.75,.56,true)");
  await until(()=>lake("Math.abs(wangyuanViewport.state.x-.75)<.00001"),'magnified pan');
  await rest("window.wangyuanViewport.set(1,.5,.5)");
  console.log('10x pan and reset passed');
  const next=await until(()=>rest("Array.from(document.querySelectorAll('iframe.visible')).find(f=>f.title==='竹雨')?.contentDocument?.documentElement.dataset.renderer"),'scene dissolve');
  console.log('Second scene rendered with',next);
  await until(async()=> !(await targets()).some(t=>t.id===restTarget.id),'automatic end of minute',55000);
  assert.ok(await main("window.focusApp.state().then(s=>s.mode==='manual' && s.deadline>Date.now())"));
  await main("document.querySelector('#rest').click()");
  await until(()=>main("document.querySelector('#toggle').textContent==='结束休息'"),'main rest controls');
  await main("document.querySelector('#toggle').click()");
  await until(()=>main("window.focusApp.state().then(s=>!s.end && s.deadline>Date.now())"),'finish break from main');
  console.log('Verified dial, reminder grid, scenery menu, pause, reset, and return from a break.');
  console.log('Passed focus start, opening frame, live scenes, 10x zoom, transition, timed close and resume.');
} finally {
  for(const socket of sockets) socket.close();
  if(child.pid && child.exitCode===null) spawnSync('taskkill',['/pid',String(child.pid),'/t','/f'],{stdio:'ignore'});
}
