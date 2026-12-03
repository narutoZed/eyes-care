// Pointer hits use the animal's current projected position in CSS pixels.
// A small approach zone lets a distant animal notice the pointer at 1×.
const LakeEncounters = (() => {
  const ids = ['dragon', 'doe', 'rabbit', 'jay', 'tit', 'heron0', 'heron1'];
  const actors = new Map(ids.map(id => [id, {
    attention:0, side:0, response:0, elapsed:Infinity, originSide:1,
    screen:null, project:null
  }]));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let pointer = null, pending = null, lastTime = null, settling = false;
  const smooth = x => { x=Math.max(0,Math.min(1,x)); return x*x*(3-2*x); };

  function nearest(at, tap) {
    let best=null, score=Infinity;
    for (const actor of actors.values()) {
      const hit=document.documentElement.dataset.renderer==='canvas' ? actor.screen : actor.project?.();
      if (!hit || hit.x < -hit.r || hit.y < -hit.r || hit.x > innerWidth+hit.r || hit.y > innerHeight+hit.r) continue;
      const dx=at.x*innerWidth-hit.x, dy=at.y*innerHeight-hit.y;
      const radius= Math.max(tap?12:22,hit.r) + (tap?2:8);
      const d=Math.hypot(dx,dy)/radius;
      if (d<=1 && d<score) {
        score=d;
        best={actor, side:Math.max(-1,Math.min(1,dx/radius))};
      }
    }
    return best;
  }
  function spatial(id,w,node,radius,offsetY=0) {
    const loc=new World.T.Vector3(), hit={x:0,y:0,r:0};
    actors.get(id).project=()=>{
      loc.set(0,offsetY,0);
      node.localToWorld(loc).applyMatrix4(w.camera.matrixWorldInverse);
      const depth=-loc.z;
      if(depth<=w.camera.near)return null;
      loc.applyMatrix4(w.camera.projectionMatrix);
      if(Math.abs(loc.z)>1)return null;
      hit.x=(1+loc.x)*innerWidth/2;hit.y=(1-loc.y)*innerHeight/2;
      hit.r=radius*innerHeight*.5*w.camera.projectionMatrix.elements[5]/depth;
      return hit;
    };
  }
  function canvas(id,c,x,y,radius) {
    if(!c.canvas.isConnected)return; // Ignore offscreen reflection passes.
    const m=c.getTransform(), sx=innerWidth/c.canvas.width, sy=innerHeight/c.canvas.height;
    const a=actors.get(id), hit=a.screen??(a.screen={});
    hit.x=(x*m.a+y*m.c+m.e)*sx;hit.y=(x*m.b+y*m.d+m.f)*sy;
    hit.r=Math.abs(radius*m.a*sx);
  }
  function frame(t) {
    const dt=lastTime===null ? 0 : Math.min(.1,Math.max(0,t-lastTime));
    lastTime=t;
    if(!pointer && !pending && !settling)return;
    const near=pointer && nearest(pointer,false);
    const gain=reduced.matches ? 1 : 1-Math.exp(-8*dt);
    settling=false;
    for(const a of actors.values()){
      const here=near && near.actor===a;
      a.attention+=((here?1:0)-a.attention)*gain;
      if(!here && a.attention<.002)a.attention=0;
      if(here)a.side+=(near.side-a.side)*gain;
      if(pending?.actor===a && a.elapsed>2.2){
        a.elapsed=0;
        a.originSide=pending.side>0?-1:1;
      } else a.elapsed+=dt;
      a.response=reduced.matches ? 0 : smooth(a.elapsed/.28)*(1-smooth((a.elapsed-.7)/1.1));
      settling ||= a.attention>0 || a.elapsed<2.25;
    }
    pending=null;
    document.documentElement.toggleAttribute('data-animal-near',!!near);
  }
  function input(kind,x,y,clickDelay=500) {
    if(window.wangyuanScenePlaying===false || document.hidden)return;
    if(kind==='leave'){
      pointer=null;
      clearTimeout(tapTimer);
    }
    else if(Number.isFinite(x)&&Number.isFinite(y)){
      pointer={x,y};
      if(kind==='tap'){
        clearTimeout(tapTimer);
        const target=nearest(pointer,true);
        // A moving bird may leave this pixel during the double-click interval.
        // Remember the animal the user actually clicked.
        if(target && !reduced.matches)tapTimer=setTimeout(()=>{ pending=target; },clickDelay);
      }
    }
    if(reduced.matches)document.dispatchEvent(new Event('lakepointerchange'));
  }
  function reset() {
    pointer=pending=lastTime=null;settling=false;
    for(const a of actors.values()){a.attention=a.side=a.response=0;a.elapsed=Infinity;}
    document.documentElement.removeAttribute('data-animal-near');
  }
  window.wangyuanAnimalPointer=input;
  let press=null, tapTimer;
  function cancel() { clearTimeout(tapTimer);press=null;input('leave'); }
  window.addEventListener('blur',cancel);
  document.addEventListener('visibilitychange',()=>{if(document.hidden){cancel();reset();}});
  document.addEventListener('wangyuanplayback',()=>{clearTimeout(tapTimer);press=null;reset();});
  // Listen on the document: the Canvas fallback can replace the WebGL canvas.
  const isScene=e=>e.target===document.querySelector('canvas');
  document.addEventListener('pointermove',e=>{
    if(press && Math.hypot(e.clientX-press.x,e.clientY-press.y)>4)press.dragged=true;
    if(isScene(e) && e.pointerType!=='touch' && !e.buttons)input('hover',e.clientX/innerWidth,e.clientY/innerHeight);
  });
  document.addEventListener('pointerout',e=>{if(isScene(e))input('leave');});
  document.addEventListener('pointerdown',e=>{
    cancel();
    if(isScene(e)&&e.pointerType==='mouse'&&e.button===0)press={x:e.clientX,y:e.clientY,dragged:false};
  });
  document.addEventListener('pointerup',e=>{
    if(press && !press.dragged && isScene(e) && e.button===0 && Math.hypot(e.clientX-press.x,e.clientY-press.y)<=4){
      const x=e.clientX/innerWidth,y=e.clientY/innerHeight;
      input('tap',x,y);
    }
    press=null;
  });
  document.addEventListener('dblclick',cancel);
  document.addEventListener('pointercancel',cancel);
  window.addEventListener('pagehide',()=>{cancel();reset();});
  document.addEventListener('wheel',cancel,{passive:true});
  return {spatial,canvas,frame,forAnimal:id=>actors.get(id)};
})();
