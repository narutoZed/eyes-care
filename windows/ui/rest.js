'use strict';
const layers = document.getElementById('layers');
const opening = document.getElementById('opening');
const film=document.getElementById('opening-film');
const viewport = window.wangyuanViewport;
const url = (name, ext) => '/scene/' + encodeURIComponent(name) + ext;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function sync(frame, {zoom, x, y}, continuous = false) { frame.contentWindow?.wangyuanViewport?.set(zoom,x,y,continuous); }
viewport.listen(view => {
  for (const frame of layers.querySelectorAll('iframe')) sync(frame, view, true);
  opening.style.transform = film.style.transform = 'translate(' + (50-view.x*view.zoom*100) + '%,' +
    (50-view.y*view.zoom*100) + '%) scale(' + view.zoom + ')';
});
document.getElementById('finish').onclick = () => window.focusApp.act('finish');

async function loadScene(name,first){
  const frame=document.createElement('iframe');
  frame.title=name;frame.dataset.parked='true';
  if(first)frame.className='first';
  const loaded=new Promise(resolve=>frame.addEventListener('load',resolve,{once:true}));
  frame.src=url(name,'.html');layers.append(frame);await loaded;
  const scene=frame.contentWindow;
  if(!scene.sceneReady)throw Error('风景加载失败');
  await scene.sceneReady;sync(frame,viewport.state);
  return frame;
}
let warm,started=false;
function prepare(name){
  if(!warm){
    const entry={name,ready:false};
    entry.page=loadScene(name,true).then(frame=>{entry.ready=true;return frame;});
    entry.page.catch(error=>console.warn(error));warm=entry;
  }
  return warm;
}
function stopOpening(){
  film.classList.remove('playing');film.pause();film.removeAttribute('src');film.load();
}
async function run(display){
  if(!display||started)return;
  started=true;
  const {end,first,next}=display;
  opening.src='/scene/'+encodeURIComponent('首帧')+'/'+encodeURIComponent(first)+'.jpg';
  const cold=!warm?.ready;
  if(cold&&first==='雾湖'&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    film.src=url('桌面','/lake.mp4');film.loop=true;
    film.onplaying=()=>film.classList.add('playing');
    film.play().catch(()=>{});
  }
  const firstFrame=prepare(first).page.then(frame=>{
    const time=film.currentTime;
    frame.contentWindow.wangyuanSetScenePlaying(true,film.classList.contains('playing')?(time>=17.4?time-16.8:time+1.2):0);
    frame.classList.add('visible');setTimeout(stopOpening,260);return frame;
  }).catch(error=>{console.warn('首个场景未能播放',error);return null;});
  if(!next)return;
  await wait(Math.max(0,end-36000-Date.now()));
  const frame=await loadScene(next,false);
  await wait(Math.max(0,end-31500-Date.now()));
  if(Date.now()>=end)return;
  frame.contentWindow.wangyuanSetScenePlaying(true);frame.classList.add('visible');
  await window.focusApp.act('advanced');await wait(3100);(await firstFrame)?.remove();
}
window.focusApp.onDisplay(display=>run(display).catch(console.warn));
window.focusApp.state().then(state=>{
  if(state?.display)return run(state.display);
  if(!started&&state?.warmName)prepare(state.warmName);
}).catch(console.warn);
