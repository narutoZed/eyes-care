// Bake the very same lit meshes for systems without WebGL. Run with Node 22
// and a Chromium executable. The browser runs headless in a disposable profile.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath, pathToFileURL} from 'node:url';

const src=fileURLToPath(new URL('../src/',import.meta.url));
const chrome=process.argv[2];
if(!chrome)throw Error('Pass the path to a Chromium executable');
const profile=await fs.mkdtemp(path.join(os.tmpdir(),'eye-care-bank-'));
const child=spawn(chrome,['--headless','--mute-audio','--no-first-run','--disable-extensions',
  '--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
const stopped=once(child,'exit');
try {
  let port;
  for(let i=0;i<150&&!port;i++){
    try { port=(await fs.readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]; }
    catch { await delay(100); }
  }
  if(!port)throw Error('Headless browser did not start');
  const target=await (await fetch('http://127.0.0.1:'+port+'/json/new?about:blank',{method:'PUT'})).json();
  const socket=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok,fail)=>{socket.onopen=ok;socket.onerror=fail;});
  const jobs=new Map();let serial=0;
  socket.onmessage=e=>{
    const m=JSON.parse(e.data);const job=jobs.get(m.id);if(!job)return;
    jobs.delete(m.id);if(m.error)job.reject(Error(m.error.message));else job.resolve(m.result);
  };
  const send=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++serial;jobs.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));
  });
  async function evaluate(expression){
    const m=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if(m.exceptionDetails)throw Error(m.exceptionDetails.exception?.description||m.exceptionDetails.text);
    return m.result.value;
  }
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument',{source:`
    window.wangyuanNativeViewer=true;window.wangyuanScenePlaying=false;
    document.addEventListener('load',e=>{
      if(e.target.tagName!=='SCRIPT'||!decodeURI(e.target.src).endsWith('晨雾天际.js'))return;
      const build=World.builders.lake;World.builders.lake=async w=>{await build(w);window.bankBakeWorld=w;};
    },true);`});
  await send('Page.navigate',{url:pathToFileURL(path.join(src,'雾湖.html')).href});
  let ready;
  for(let i=0;i<350&&!ready;i++){
    ready=await evaluate("document.documentElement?.dataset.renderer");if(!ready)await delay(120);
  }
  if(ready!=='spatial')throw Error('Preparing the woodland requires WebGL');
  const image=await evaluate('('+renderPanorama.toString()+')(false,false)');
  const normal=await evaluate('('+renderPanorama.toString()+')(false,true)');
  const reflected=await evaluate('('+renderPanorama.toString()+')(true,true)');
  const destination=path.join(src,'实景','林岬投影.js');
  await fs.writeFile(destination,'WangyuanAssets.bankProjection='+JSON.stringify(image)+';\nWangyuanAssets.bankOverviewProjection='+JSON.stringify(normal)+';\nWangyuanAssets.bankWaterProjection='+JSON.stringify(reflected)+';\n');
  socket.close();console.log('Baked direct and reflected basin projections',destination);
} finally {
  child.kill();await stopped;await fs.rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:250});
}

function renderPanorama(reflection,overview){
  const w=window.bankBakeWorld,T=World.T;
  if(!window.basinBakeScene){
    const basin=w.scene.getObjectByName('后景 · 珍妮湖盆'),spur=w.scene.getObjectByName('中景 · 林岬');
    if(!basin||!spur)throw Error('Missing mountain or intermediate shore geometry');
    window.basinBakeScene=new T.Scene();
    // Preserve the basin setback while baking both registered camera heights.
    const survey=new T.Group();
    survey.position.copy(basin.position);survey.quaternion.copy(basin.quaternion);survey.scale.copy(basin.scale);
    survey.add(basin.getObjectByName('对岸林岬 · 三维地形'),basin.getObjectByName('提顿山脉 · 实测地形'));
    window.basinBakeScene.add(survey,spur);
  }
  window.wangyuanViewport.set(overview?1:4,.5,.5);
  const scene=window.basinBakeScene;
  const output=document.createElement('canvas');output.width=reflection?2592:overview?2520:8640;output.height=reflection?745:overview?726:2052;
  const paint=output.getContext('2d');
  // 36 narrow views minimise angular distortion. Inverse-project every pixel
  // from its cylindrical longitude/elevation and preserve alpha at the skyline.
  const count=36,width=output.width/count,height=output.height;
  const rad=Math.PI/180,half=66*rad/count,near=.1;
  const top=Math.tan(35*rad)/Math.cos(half),bottom=Math.tan(-3*rad)/Math.cos(half);
  const camera=new T.PerspectiveCamera();camera.position.set(0,reflection?-1.68:1.68,0);
  camera.projectionMatrix.makePerspective(-near*Math.tan(half),near*Math.tan(half),near*top,near*bottom,near,3400);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
  renderer.setSize(width,height,false);renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.setClearColor(0,0);
  const readCanvas=document.createElement('canvas');readCanvas.width=width;readCanvas.height=height;
  const reader=readCanvas.getContext('2d',{willReadFrequently:true});
  const crest=[];
  for(let slice=0;slice<count;slice++){
    const az=-66*rad+(slice+.5)*2*half;
    camera.rotation.set(0,-az,0);camera.updateMatrixWorld(true);
    renderer.render(scene,camera);
    reader.clearRect(0,0,width,height);reader.drawImage(renderer.domElement,0,0);
    const pixels=reader.getImageData(0,0,width,height).data;
    for(let y=0;y<height;y++)if(pixels[4*(width*y+Math.floor(width/2))+3]>128){crest.push(y);break;}
    const tile=paint.createImageData(width,height);
    for(let x=0;x<width;x++){
      const da=((x+.5)/width-.5)*2*half;
      const i=Math.max(0,Math.min(width-1,Math.floor((.5+.5*Math.tan(da)/Math.tan(half))*width)));
      const cos=Math.cos(da);
      for(let y=0;y<height;y++){
        const elev=(35-38*(y+.5)/height)*rad;
        const j=Math.max(0,Math.min(height-1,Math.floor((Math.tan(elev)/cos-bottom)/(top-bottom)*height)));
        const k=4*(width*(height-1-j)+i),dest=4*(width*y+x),alpha=pixels[k+3];
        for(let ch=0;ch<3;ch++)tile.data[dest+ch]=pixels[k+ch];
        tile.data[dest+3]=alpha;
      }
    }
    paint.putImageData(tile,slice*width,0);
  }
  renderer.dispose();
  if(crest.length!==count || Math.max(...crest)-Math.min(...crest)<height*.06)throw Error('Invalid panorama silhouette '+crest.join(','));
  const url=output.toDataURL('image/webp',.95);
  if(!url.startsWith('data:image/webp;'))throw Error('Panorama encoding failed');
  return url;
}
