'use strict';
const el = id => document.getElementById(id);
const act = (action, value) => window.focusApp.act(action, value);
for (const id of ['schedule','manual']) el(id).onclick = () => act('mode', id);
for (const id of ['rest','reset','toggle']) el(id).onclick = () => act(id);
el('scene').onchange = event => act('scene', event.target.value);
for(const id of ['wallpaper','screensaver'])el(id).onclick=async()=>{
  el('desktop-status').textContent='';
  try{await act(id);}catch(error){el('desktop-status').textContent=error.message.replace(/^.*Error: /,'');}
};
const shanghai = new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Shanghai', weekday:'short', hour:'2-digit', minute:'2-digit', hour12:false});
function render(s) {
  const manual = s.mode === 'manual', paused = !manual && s.muted;
  el('manual').setAttribute('aria-pressed', String(manual));
  el('schedule').setAttribute('aria-pressed', String(!manual));
  el('status').textContent = s.end ? '休息中' : paused ? '工作提醒已暂停' : manual ? (s.deadline ? '专注中' : '准备专注') : s.waiting ? '等待工作时段' : '距离下次休息';
  const seconds = Math.ceil(s.ms / 1000);
  el('time').textContent = (!s.end && (paused || (!manual && s.waiting))) ? '—' : [Math.floor(seconds/60), seconds%60].map(n => String(n).padStart(2,'0')).join(':');
  el('next').textContent = manual ? '每次专注 45 分钟' : paused ? '恢复后按工作时段提醒' : '下次提醒 · ' + shanghai.format(s.next) + '（北京时间）';
  el('toggle').textContent = manual ? (s.deadline ? '暂停专注' : '开始专注') : (paused ? '恢复提醒' : '暂停提醒');
  el('reset').hidden = !manual;
  for (const id of ['manual','schedule','toggle','scene','reset']) el(id).disabled = !!s.end;
  el('scene').value = s.scene;
  el('wallpaper').textContent=s.wallpaperEnabled?'关闭山湖动态壁纸':'启用山湖动态壁纸';
  el('wallpaper').disabled=el('screensaver').disabled=!!s.desktopBusy;
}
window.focusApp.onState(render);
window.focusApp.state().then(render);
