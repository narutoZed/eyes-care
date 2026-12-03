// Bake geometry, sRGB colour, leaf coverage and canopy depth in headless Chromium.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath, pathToFileURL} from 'node:url';

const src=fileURLToPath(new URL('../src/',import.meta.url));
const chrome=process.argv[2],raw=process.argv[3],out=process.argv[4];
if(!chrome||!raw||!out)throw Error('Usage: node bake_bank_specimens.mjs <Chromium executable> <model input directory> <output directory>');
await fs.mkdir(out,{recursive:true});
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
  // Inputs: Fir Tree 01 and Tree Small 02 foliage atlases with their transparency,
  // plus the original (unpacked) Flower Heliophila 1k glTF download.
  const embedded=async(file,type)=>'data:'+type+';base64,'+(await fs.readFile(file)).toString('base64');
  const flowerDir=path.resolve(raw,'flower_heliophila');
  const flower=JSON.parse(await fs.readFile(path.join(flowerDir,'scene.gltf'),'utf8'));
  for(const buffer of flower.buffers)buffer.uri=await embedded(path.join(flowerDir,buffer.uri),'application/octet-stream');
  for(const pic of flower.images)if(pic.uri)pic.uri=await embedded(path.join(flowerDir,pic.uri),pic.uri.endsWith('.png')?'image/png':'image/jpeg');
  const flowerUri='data:model/gltf+json;base64,'+Buffer.from(JSON.stringify(flower)).toString('base64');
  const mats={spray:await embedded(path.resolve(raw,'fir_tree_011/foliage.png'),'image/png'),
    leaf:await embedded(path.resolve(raw,'tree_small_02/foliage.png'),'image/png')};
  const script=file=>'<script src="'+pathToFileURL(file).href+'"></script>';
  const html='<meta charset="utf-8"><canvas></canvas>'+script(path.join(src,'实景/three.js'))+
    '<script>window.WangyuanAssets={flower_heliophila:'+JSON.stringify(flowerUri)+'};const mats='+JSON.stringify(mats)+'</script>'+
    script(path.join(src,'实景/grass_medium_01.js'))+script(fileURLToPath(new URL('bank_specimens.js',import.meta.url)));
  const page=path.join(profile,'plants.html');await fs.writeFile(page,html);
  await send('Page.navigate',{url:pathToFileURL(page).href});
  for(let i=0;i<160;i++){if(await evaluate("typeof window.bake==='function'"))break;await delay(80);}
  const info=[];
  for(let i=0;i<12;i++){
    const {width,depth,images,relief}=await evaluate('window.bake('+i+')');
    for(let j=0;j<3;j++)await fs.writeFile(path.join(out,'specimen-'+i+'-'+j+'.png'),Buffer.from(images[j],'base64'));
    info.push({width,depth,relief});console.log('Specimen',i,width,depth);
  }
  await fs.writeFile(path.join(out,'specimens.json'),JSON.stringify(info));
  socket.close();console.log('Baked 12 plant forms into',out);
} finally {
  child.kill();await stopped;await fs.rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:250});
}
