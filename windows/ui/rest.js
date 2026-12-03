'use strict';
const layers = document.getElementById('layers');
const opening = document.getElementById('opening');
const viewport = window.wangyuanViewport;
const url = (name, ext) => '/scene/' + encodeURIComponent(name) + ext;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function sync(frame, {zoom, x, y}) { frame.contentWindow?.wangyuanViewport?.set(zoom,x,y); }
viewport.listen(view => {
  for (const frame of layers.querySelectorAll('iframe')) sync(frame, view);
  opening.style.transform = 'translate(' + (50-view.x*view.zoom*100) + '%,' +
    (50-view.y*view.zoom*100) + '%) scale(' + view.zoom + ')';
});
document.getElementById('finish').onclick = () => window.focusApp.act('finish');

async function loadScene(name, first) {
  const frame = document.createElement('iframe');
  frame.title = name;
  if (first) frame.className = 'first';
  const ready = new Promise(resolve => frame.addEventListener('load', resolve, {once:true}));
  frame.src = url(name, '.html'); layers.append(frame);
  await ready;
  const scene = frame.contentWindow;
  if (!scene.sceneReady) throw Error('风景加载失败');
  await scene.sceneReady;
  sync(frame, viewport.state);
  return frame;
}
async function run() {
  const {display} = await window.focusApp.state();
  if (!display) return;
  const {end, first, next} = display;
  const remaining = document.getElementById('remaining');
  function time() {
    const sec = Math.max(0, Math.ceil((end-Date.now())/1000));
    remaining.textContent = (sec === 60 ? '01:00' : '00:' + String(sec).padStart(2,'0'));
  }
  time(); setInterval(time,250);
  opening.src = '/scene/' + encodeURIComponent('首帧') + '/' + encodeURIComponent(first) + '.jpg';
  const firstFrame = loadScene(first,true).then(frame => {
    frame.classList.add('visible'); return frame;
  }).catch(() => null);
  if (!next) return;
  // Keep the first scene on screen until the incoming one has painted.
  await wait(Math.max(0,end-36000-Date.now()));
  const frame = await loadScene(next,false);
  frame.contentWindow.wangyuanSetScenePlaying?.(false);
  await wait(Math.max(0,end-31500-Date.now()));
  if (Date.now() >= end) return;
  frame.contentWindow.wangyuanSetScenePlaying?.(true);
  frame.classList.add('visible');
  await window.focusApp.act('advanced');
  await wait(3100);
  (await firstFrame)?.remove();
}
run().catch(error => console.warn(error));
