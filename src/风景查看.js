// One viewport in normalized scene coordinates, shared by the camera and the canvas fallback.
(() => {
  if (window.wangyuanViewport) return;
  const maxZoom = 10;
  const stops = [1, 1.25, 1.5, 2, 3, 4, 6, 8, maxZoom];
  let pendingFrame = 0, queued = false, scheduleSceneFrame = null;
  let publishedZoom = 1;
  const zoomListeners = new Set();
  let state = {zoom: 1, x: .5, y: .5};
  const listeners = new Set();
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function publish() {
    if (pendingFrame) cancelAnimationFrame(pendingFrame);
    pendingFrame = 0;
    queued = false;
    if (state.zoom !== publishedZoom) {
      publishedZoom = state.zoom;
      zoomListeners.forEach(fn => fn(state));
    }
    listeners.forEach(fn => fn(state));
  }
  function set(zoom, x = state.x, y = state.y, continuous = false) {
    if (![zoom,x,y].every(Number.isFinite)) return;
    zoom = clamp(zoom, 1, maxZoom);
    const margin = .5 / zoom;
    const next = {zoom, x: clamp(x, margin, 1-margin), y: clamp(y, margin, 1-margin)};
    if (Object.keys(next).every(key => next[key] === state[key])) return;
    state = next;
    if (!continuous) { publish(); return; }
    queued = true;
    if (scheduleSceneFrame) scheduleSceneFrame();
    else if (!pendingFrame) pendingFrame = requestAnimationFrame(publish);
  }

  // Keep the same point of the landscape under the moving gesture midpoint.
  function transform(z, fromX, fromY, toX, toY, continuous = true) {
    z = clamp(z, 1, maxZoom);
    set(z, state.x + (fromX-.5)/state.zoom - (toX-.5)/z,
           state.y + (fromY-.5)/state.zoom - (toY-.5)/z, continuous);
  }
  function zoomAt(z, x = .5, y = .5) {
    transform(z, x, y, x, y, false);
  }
  function step(direction, x = .5, y = .5) {
    const z = direction > 0 ? stops.find(s => s > state.zoom+.001) : [...stops].reverse().find(s => s < state.zoom-.001);
    if (z !== undefined) zoomAt(z,x,y);
  }
  window.wangyuanViewport = {
    get state() { return state; }, set,
    flush() { if (queued) publish(); },
    useSceneFrame(schedule) {
      scheduleSceneFrame = schedule;
      if (queued) {
        cancelAnimationFrame(pendingFrame);
        pendingFrame = 0;
        schedule();
      }
      return () => {
        if (scheduleSceneFrame !== schedule) return;
        scheduleSceneFrame = null;
        if (queued && !pendingFrame) pendingFrame = requestAnimationFrame(publish);
      };
    },
    listenZoom(fn) { zoomListeners.add(fn); fn(state); return () => zoomListeners.delete(fn); },
    listen(fn, initial = true) { listeners.add(fn); if (initial) fn(state); return () => listeners.delete(fn); }
  };

  // Native controls sit above both WKWebViews so they stay operable during a dissolve.
  if (window.wangyuanNativeViewer || (location.protocol === 'eye-care:' && window.parent !== window)) return;
  function attach() {
    const style = document.createElement('style');
    style.textContent = `
      .scene-view-tools{position:fixed;z-index:10;top:max(16px,env(safe-area-inset-top));right:max(16px,env(safe-area-inset-right));display:flex;align-items:center;gap:2px;padding:4px;border:1px solid #ffffff38;border-radius:24px;background:#17251fd9;color:#fff;box-shadow:0 2px 12px #08180d22;font:500 13px/1 system-ui,sans-serif;user-select:none}
      .scene-view-tools button{appearance:none;border:0;border-radius:18px;background:transparent;color:inherit;font:inherit;height:34px;min-width:34px;padding:0 7px;display:grid;place-items:center;cursor:pointer}
      .scene-view-tools button:hover{background:#ffffff29}.scene-view-tools button:focus-visible{outline:2px solid #e6edb4;outline-offset:-2px}
      .scene-view-tools button:disabled{opacity:.34;cursor:default}.scene-view-tools button:disabled:hover{background:transparent}
      .scene-view-tools [data-action=reset]{font-variant-numeric:tabular-nums;min-width:49px}.scene-view-tools [data-action=full]{margin-left:2px;border-left:1px solid #ffffff36;border-radius:0 18px 18px 0}
      .scene-view-tools svg{width:17px;height:17px;stroke:currentColor;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
      canvas{touch-action:none;user-select:none;-webkit-user-select:none}canvas[data-magnified]{cursor:grab}canvas[data-dragging]{cursor:grabbing}
      .scene-view-status{position:fixed;top:64px;right:16px;z-index:11;max-width:min(320px,80vw);background:#18271ff2;color:white;padding:10px 14px;border-radius:10px;font:13px/1.5 system-ui}
      .scene-view-status:empty{display:none}
    `;
    document.head.append(style);
    const bar = document.createElement('div');bar.className='scene-view-tools';bar.setAttribute('role','group');bar.setAttribute('aria-label','风景视图');
    const status = document.createElement('div');status.className='scene-view-status';status.setAttribute('role','status');
    const icon = d => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+d+'"/></svg>';
    function button(action,label,content,click) {
      const el=document.createElement('button');el.type='button';el.dataset.action=action;el.title=label;el.setAttribute('aria-label',label);
      el.innerHTML=content;el.addEventListener('click',click);bar.append(el);return el;
    }
    const minus=button('out','缩小',icon('M5 12h14'),()=>step(-1));
    const windowsControls=location.protocol==='eye-care:';
    const reset=button('reset','还原为 100%',windowsControls?icon('M4 10a8 8 0 1 1 1.5 8M4 4v6h6'):'100%',()=>set(1));
    const plus=button('in','放大',icon('M5 12h14M12 5v14'),()=>step(1));
    const enter=icon('M4 10V4h6M14 4h6v6M20 14v6h-6M10 20H4v-6');
    const leave=icon('M10 4v6H4M14 4v6h6M20 14h-6v6M4 14h6v6');
    const full=button('full','全屏',enter,toggleFull);
    document.body.append(bar,status);
    const isFull=()=>!!(document.fullscreenElement||document.webkitFullscreenElement);
    function fullChanged() {
      const active=isFull(),label=active?'退出全屏':'全屏';
      full.innerHTML=active?leave:enter;full.title=label;full.setAttribute('aria-label',label);full.setAttribute('aria-pressed',String(active));
    }
    async function toggleFull() {
      status.textContent='';
      try {
        if(isFull()) await (document.exitFullscreen||document.webkitExitFullscreen).call(document);
        else {
          const root=document.documentElement, request=root.requestFullscreen||root.webkitRequestFullscreen;
          if(!request)throw Error('Unavailable');
          await request.call(root);
        }
      }catch{status.textContent='当前浏览器限制了全屏。可在 Safari、Chrome 或「望远」App 中全屏观看。';}
      fullChanged();
    }
    document.addEventListener('fullscreenchange',fullChanged);document.addEventListener('webkitfullscreenchange',fullChanged);fullChanged();
    const canvas=()=>document.querySelector('canvas');
    window.wangyuanViewport.listen(s=>{
      const percent=Math.round(s.zoom*100)+'%';
      if(windowsControls){reset.title='当前 '+percent+'，点击还原';reset.setAttribute('aria-label',reset.title);}
      else reset.textContent=percent;
      minus.disabled=s.zoom<=1;plus.disabled=s.zoom>=maxZoom;
      canvas()?.toggleAttribute('data-magnified',s.zoom>1);
    });
    const pointers = new Map();
    let safariPinch = null;
    function point(e, fallback = {x:.5, y:.5}) {
      if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return {x:fallback.x,y:fallback.y};
      const rect = canvas().getBoundingClientRect();
      return {x:(e.clientX-rect.left)/rect.width, y:(e.clientY-rect.top)/rect.height};
    }
    function contactGeometry() {
      const [a,b] = pointers.values();
      if (!a) return null;
      if (!b) return {x:a.x,y:a.y,span:0};
      const rect = canvas().getBoundingClientRect();
      return {x:(a.x+b.x)/2, y:(a.y+b.y)/2,
              span:Math.hypot((a.x-b.x)*rect.width,(a.y-b.y)*rect.height)};
    }
    document.addEventListener('pointerdown',e=>{
      if (e.target!==canvas() || e.button!==0) return;
      pointers.set(e.pointerId,point(e));
      e.target.setPointerCapture(e.pointerId);
      e.target.toggleAttribute('data-dragging',state.zoom>1);
    });
    document.addEventListener('pointermove',e=>{
      if (!pointers.has(e.pointerId)) return;
      const before=contactGeometry();
      pointers.set(e.pointerId,point(e));
      const after=contactGeometry();
      if (safariPinch) return;
      const ratio=before.span>=2 && after.span>=2 ? after.span/before.span : 1;
      transform(state.zoom*ratio,before.x,before.y,after.x,after.y);
    });
    function finish(e) {
      pointers.delete(e.pointerId);
      if (!pointers.size) canvas()?.removeAttribute('data-dragging');
    }
    document.addEventListener('pointerup',finish);
    document.addEventListener('pointercancel',finish);
    document.addEventListener('lostpointercapture',finish);

    // Safari trackpads send GestureEvents; touchscreen pinch is handled by Pointer Events.
    document.addEventListener('gesturestart',e=>{
      const surface=canvas();
      const pageTarget=e.target===document || e.target===document.body || e.target===document.documentElement;
      if (!surface || (e.target!==surface && !(pageTarget && Number.isFinite(e.clientX) &&
          Number.isFinite(e.clientY) && document.elementFromPoint(e.clientX,e.clientY)===surface))) return;
      e.preventDefault();
      if (pointers.size<2) safariPinch={scale:e.scale||1,...point(e)};
    },{passive:false});
    document.addEventListener('gesturechange',e=>{
      if (!safariPinch) return;
      e.preventDefault();
      const p=point(e,safariPinch);
      if (Number.isFinite(e.scale) && e.scale>0) {
        transform(state.zoom*e.scale/safariPinch.scale,safariPinch.x,safariPinch.y,p.x,p.y);
        safariPinch={scale:e.scale,...p};
      }
    },{passive:false});
    document.addEventListener('gestureend',e=>{
      if (safariPinch) e.preventDefault();
      safariPinch=null;
    },{passive:false});
    window.addEventListener('blur',()=>{
      safariPinch=null;pointers.clear();canvas()?.removeAttribute('data-dragging');
    });
    let wheelPan=false, lastWheel=0;
    document.addEventListener('wheel',e=>{
      if (e.target!==canvas()) return;
      e.preventDefault();
      if (safariPinch || pointers.size>=2) return;
      const p=point(e),now=performance.now();
      if (now-lastWheel>160) wheelPan=false;
      lastWheel=now;
      if (!e.ctrlKey && e.deltaMode===0 && Math.abs(e.deltaX)>.5) wheelPan=true;
      if (!e.ctrlKey && wheelPan && state.zoom>1) {
        set(state.zoom,state.x+e.deltaX/(innerWidth*state.zoom),state.y+e.deltaY/(innerHeight*state.zoom),true);
      } else {
        const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?innerHeight:1);
        transform(state.zoom*Math.exp(-clamp(delta,-160,160)*(e.ctrlKey ? .013 : .004)),p.x,p.y,p.x,p.y);
      }
    },{passive:false});
    document.addEventListener('dblclick',e=>{
      if(e.target!==canvas())return;
      e.preventDefault();const p=point(e);zoomAt(state.zoom>1.01?1:2.5,p.x,p.y);
    });
    document.addEventListener('keydown',e=>{
      if(e.metaKey||e.ctrlKey||e.altKey)return;
      if(e.key==='+'||e.key==='=')step(1);else if(e.key==='-')step(-1);else if(e.key==='0')set(1);
      else if(e.key.toLowerCase()==='f')toggleFull();else return;
      e.preventDefault();
    });
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',attach,{once:true});else attach();
})();
