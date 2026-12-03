// A fixed composition in landscape coordinates. Paint the still layers once per resize.
function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function wash(ctx, x1, y1, x2, y2, stops) {
  const gradient = ctx.createLinearGradient(x1, y1, x2, y2);
  for (const [position, color] of stops) gradient.addColorStop(position, color);
  return gradient;
}

function glow(ctx, x, y, rx, ry, center, edge) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(rx, ry);
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  gradient.addColorStop(0, center);
  gradient.addColorStop(1, edge);
  ctx.fillStyle = gradient;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

function strokePath(ctx, path, ink, width = 1) {
  ctx.strokeStyle = ink;
  ctx.lineWidth = width;
  ctx.stroke(path);
}

function fillPath(ctx, path, ink) {
  ctx.fillStyle = ink;
  ctx.fill(path);
}

// Both renderers can prepare one real frame while their native page is parked.
// Playback starts its own clock when the page is shown, even after a long focus session.
if(location.protocol==='eye-care:' && window.parent!==window && window.frameElement?.dataset.parked==='true'){
  window.wangyuanScenePlaying=false;
}
window.wangyuanSetScenePlaying = function (playing, sceneTime) {
  const seek=Number.isFinite(sceneTime)&&sceneTime>=0;
  if ((window.wangyuanScenePlaying !== false) === playing && !seek) return;
  window.wangyuanScenePlaying = playing;
  document.dispatchEvent(new CustomEvent('wangyuanplayback',{detail:seek?sceneTime:0}));
};

function sceneFrames(draw, reducedTime, smoothMotion = false) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let start = performance.now(), last = -Infinity, frame = 0, disposed = false;
  // A 60 Hz display commonly reports 16.6/16.7 ms alternately. Align to a
  // deadline instead of comparing rounded intervals and dropping every other pose.
  let due = 0, meanCost = 0, constrained = false;
  const playing = () => window.wangyuanScenePlaying !== false;
  const canAnimate = () => !disposed && playing() && !document.hidden && !motion.matches;
  function paint(now) {
    const began = smoothMotion ? performance.now() : 0;
    draw(motion.matches ? reducedTime : playing() ? (now - start) / 1000 : 0);
    if (smoothMotion) {
      const cost = Math.min(45, performance.now() - began);
      meanCost += .085 * (cost - meanCost);
      if (meanCost > 17) constrained = true;
      else if (meanCost < 12) constrained = false;
    }
    last = now;
  }
  let dirty = false;
  function schedule() {
    if (!frame && !disposed) frame = requestAnimationFrame(step);
  }
  function invalidate() {
    dirty = true;
    schedule();
  }
  function cancel() {
    cancelAnimationFrame(frame);
    frame = 0;
  }
  function step(now) {
    // Commit the final gesture position before painting this animation frame.
    // Keep the current handle while publishing so listeners cannot queue a duplicate.
    window.wangyuanViewport?.flush();
    frame = 0;
    const animate = canAnimate();
    const elapsed = smoothMotion ? now + .7 >= due : now - last >= 1000 / 32;
    if (dirty || (animate && elapsed)) {
      dirty = false;
      paint(now);
      const interval = 1000 / (constrained ? 30 : 60);
      due = elapsed ? due + Math.max(1, Math.floor((now + .7 - due) / interval) + 1) * interval
                    : now + interval;
    }
    if (animate) schedule();
  }
  function refresh() {
    if (disposed) return;
    window.wangyuanViewport?.flush();
    cancel();
    dirty = false;
    paint(performance.now());
    due = last + 1000 / (constrained ? 30 : 60);
    if (canAnimate()) schedule();
  }
  const unbindViewport = window.wangyuanViewport?.useSceneFrame(invalidate);
  function playbackChanged(event) {
    start = performance.now()-1000*event.detail;
    if (playing()) refresh(); else cancel();
  }
  function visibilityChanged() {
    if (document.hidden || !playing()) cancel(); else refresh();
  }
  document.addEventListener('lakepointerchange', invalidate);
  document.addEventListener('wangyuanplayback', playbackChanged);
  document.addEventListener('visibilitychange', visibilityChanged);
  motion.addEventListener('change', refresh);
  return {refresh, invalidate, dispose() {
    disposed = true;
    unbindViewport?.();
    cancel();
    document.removeEventListener('lakepointerchange', invalidate);
    document.removeEventListener('wangyuanplayback', playbackChanged);
    document.removeEventListener('visibilitychange', visibilityChanged);
    motion.removeEventListener('change', refresh);
  }};
}

function landscape(prepare, animate, bindRedraw) {
  const width = 1200, height = 675;
  const screen = document.querySelector('canvas');
  const ctx = screen.getContext('2d', {alpha: false});
  // Build the physical scene once. Resizing changes the camera viewport, not its terrain.
  const background = document.createElement('canvas');
  const density = Math.min(1.5, devicePixelRatio || 1);
  background.width = Math.ceil(width * density);
  background.height = Math.ceil(height * density);
  const back = background.getContext('2d');
  back.scale(background.width / width, background.height / height);
  const detail = prepare(back);
  let scale, left, top;
  const frames = sceneFrames(paint, 1.8);

  function size() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    screen.width = Math.max(1, Math.round(innerWidth * dpr));
    screen.height = Math.max(1, Math.round(innerHeight * dpr));
    scale = Math.max(screen.width / width, screen.height / height);
    left = (screen.width - width * scale) / 2;
    top = (screen.height - height * scale) / 2;
    // A transparent WKWebView can report itself hidden during the crossfade preload.
    // Commit its first frame now; only continuous animation needs visibility.
    frames.refresh();
  }

  function paint(t) {
    const view = window.wangyuanViewport?.state ?? {zoom:1,x:.5,y:.5};
    const z = view.zoom;
    ctx.setTransform(scale*z, 0, 0, scale*z,
      (left-view.x*screen.width)*z+screen.width*.5,
      (top-view.y*screen.height)*z+screen.height*.5);
    ctx.drawImage(background, 0, 0, width, height);
    ctx.save();
    animate(ctx, t, detail);
    ctx.restore();
  }

  addEventListener('resize', size);
  bindRedraw?.(frames.invalidate);
  size();
  const unlisten = window.wangyuanViewport?.listen(frames.invalidate, false);
  addEventListener('pagehide', e => {
    if (!e.persisted) { unlisten?.(); removeEventListener('resize', size); frames.dispose(); }
  });
}
