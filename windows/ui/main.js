'use strict';

const el = id => document.getElementById(id);
const api = window.focusApp;
const menu = el('scene-menu');
const trigger = el('scenes');
const sceneNames = new Map([
  ['rotate','依次轮换'], ['lake','晨雾山湖'], ['bamboo','雨中竹林'],
  ['coast','落日海岸'], ['meadow','流萤草甸'], ['snow','雪落山居'], ['reef','浅海漫游']
]);
const svgNS = 'http://www.w3.org/2000/svg';
const pad = n => String(n).padStart(2,'0');
const minutesLabel = minute => pad(Math.floor(minute / 60)) + ':' + pad(minute % 60);
const clockFormat = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const dayFormat = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai', weekday:'short'});
const shanghaiDay = ms => Math.floor((ms + 8 * 3600000) / 86400000);
const slots = new Map();
let state;
let highlighted = null;

function countdown(ms) {
  const seconds = Math.ceil(Math.max(0,ms) / 1000);
  return pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60);
}
function dayLabel(time,now) {
  const days = shanghaiDay(time) - shanghaiDay(now);
  return days === 0 ? '今天' : days === 1 ? '明天' : dayFormat.format(time);
}

// The clock face uses the same radii and 60 minute marks as the Mac dial.
for (let minute = 0; minute < 60; minute++) {
  const major = minute % 5 === 0, tick = document.createElementNS(svgNS,'line');
  tick.setAttribute('x1','113'); tick.setAttribute('x2','113');
  tick.setAttribute('y1','3'); tick.setAttribute('y2',major ? '13' : '7');
  tick.setAttribute('transform','rotate('+minute*6+' 113 113)');
  if (major) tick.classList.add('major');
  el('ticks').append(tick);
}

function buildTimetable(periods) {
  periods.forEach(({start,end,slots:times},index) => {
    const section = index === 0 ? 'morning' : 'afternoon';
    el(section+'-range').textContent = minutesLabel(start)+' – '+minutesLabel(end);
    for (const minute of times) {
      const cell = document.createElement('li');
      cell.textContent = minutesLabel(minute);
      el(section+'-slots').append(cell);
      slots.set(cell.textContent,cell);
    }
  });
}
function drawProgress(progress) {
  const angle = progress * 2 * Math.PI;
  el('arc').setAttribute('stroke-dasharray', progress*100+' 100');
  el('arc').style.visibility = progress > 0 ? 'visible' : 'hidden';
  el('marker').setAttribute('cx',113 + 90*Math.sin(angle));
  el('marker').setAttribute('cy',113 - 90*Math.cos(angle));
}

function render(s) {
  if (!s) return;
  state = s;
  const manual = s.mode === 'manual', resting = Boolean(s.end);
  const waiting = s.waiting && !resting;
  const started = s.deadline > 0, partial = s.left < s.focusMs;
  const start = s.next - s.focusMs;
  el('manual').setAttribute('aria-pressed',String(manual));
  el('schedule').setAttribute('aria-pressed',String(!manual));
  el('manual').disabled = el('schedule').disabled = resting;
  el('status').textContent = resting ? '远眺休息' : manual ?
    (started ? '自由专注中' : partial ? '专注已暂停' : '准备专注') :
    (s.muted ? '提醒已暂停' : waiting ? '工作时段外' : '专注中');
  el('time').textContent = waiting ? clockFormat.format(start) : countdown(s.ms);
  el('next').textContent = resting ? '放松双眼，看看远处' : manual ? '45 分钟专注' :
    waiting ? dayLabel(start,s.now)+'开始专注' : clockFormat.format(start)+' – '+clockFormat.format(s.next);
  document.querySelector('.dial').classList.toggle('resting',resting);
  drawProgress(waiting ? 0 : Math.min(1,Math.max(0,1 - s.ms/(resting ? s.breakMs : s.focusMs))));

  const [label,symbol] = resting ? ['结束休息','check'] : manual ?
    (started ? ['暂停专注','pause'] : [partial ? '继续专注' : '开始专注','play']) :
    (s.muted ? ['恢复提醒','bell'] : ['暂停提醒','bell-off']);
  el('toggle').querySelector('span').textContent = label;
  el('toggle').querySelector('use').setAttribute('href','#'+symbol);
  el('rest').hidden = resting;
  el('reset').hidden = resting || !manual || !(started || partial);

  if (!slots.size) buildTimetable(s.periods);
  const next = !manual && !s.muted && shanghaiDay(s.now) === shanghaiDay(s.next) ? slots.get(clockFormat.format(s.next)) : null;
  if (highlighted !== next) {
    highlighted?.removeAttribute('aria-current');
    highlighted?.removeAttribute('aria-label');
    next?.setAttribute('aria-current','time');
    next?.setAttribute('aria-label','下一次提醒 '+next.textContent);
    highlighted = next;
  }
  el('scene-label').textContent = '风景 · '+(sceneNames.get(s.scene) || sceneNames.get('rotate'));
  for (const item of el('choices').children) {
    item.setAttribute('aria-checked',String(item.dataset.scene === s.scene));
    item.disabled = resting;
  }
  el('wallpaper').textContent = s.wallpaperEnabled ? '关闭壁纸' : '设为壁纸';
  el('wallpaper').title = s.wallpaperEnabled ? '关闭晨雾山湖动态壁纸' : '将晨雾山湖设为动态壁纸';
  el('wallpaper').disabled = el('screensaver').disabled = Boolean(s.desktopBusy);
}

function closeMenu() {
  menu.hidePopover();
  trigger.focus({preventScroll:true});
}
function positionMenu() {
  if (!menu.matches(':popover-open')) return;
  const rect = trigger.getBoundingClientRect();
  menu.style.left = Math.max(8,Math.min(innerWidth-menu.offsetWidth-8,rect.right-menu.offsetWidth))+'px';
  menu.style.top = Math.max(8,Math.min(innerHeight-menu.offsetHeight-8,rect.top-menu.offsetHeight-6))+'px';
}
for (const [id,name] of sceneNames) {
  const item = document.createElement('button');
  item.type = 'button'; item.tabIndex = -1; item.dataset.scene = id;
  item.setAttribute('role','menuitemradio');
  const icon = document.createElementNS(svgNS,'svg'), use = document.createElementNS(svgNS,'use');
  icon.setAttribute('class','icon'); icon.setAttribute('aria-hidden','true'); use.setAttribute('href','#check');
  icon.append(use); item.append(icon,name);
  item.onclick = () => { closeMenu(); void api.act('scene',id); };
  el('choices').append(item);
}
menu.addEventListener('toggle', () => {
  const open = menu.matches(':popover-open');
  trigger.setAttribute('aria-expanded',String(open));
  if (open) {
    positionMenu();
    const target = menu.querySelector('[aria-checked="true"]:enabled') || menu.querySelector('button:enabled');
    target?.focus({preventScroll:true});
  }
});
trigger.addEventListener('keydown',event => {
  if (['ArrowDown','ArrowUp'].includes(event.key)) { event.preventDefault(); menu.showPopover(); }
});
menu.addEventListener('keydown',event => {
  if (event.key === 'Escape') { event.preventDefault(); closeMenu(); return; }
  if (event.key === 'Tab') { closeMenu(); return; }
  const items = Array.from(menu.querySelectorAll('button:enabled'));
  if (!items.length) return;
  const current = items.indexOf(document.activeElement);
  let index;
  switch(event.key) {
    case 'Home': index=0; break;
    case 'End': index=items.length-1; break;
    case 'ArrowDown': index=(current+1)%items.length; break;
    case 'ArrowUp': index=(current-1+items.length)%items.length; break;
    default: return;
  }
  event.preventDefault(); items[index].focus();
});
window.addEventListener('resize',positionMenu);
window.addEventListener('scroll',positionMenu);

for (const mode of ['schedule','manual']) el(mode).onclick = () => api.act('mode',mode);
el('toggle').onclick = () => api.act(state?.end ? 'finish' : 'toggle');
el('rest').onclick = () => api.act('rest');
el('reset').onclick = () => api.act('reset');
for (const action of ['wallpaper','screensaver']) el(action).onclick = async () => {
  const status = el('desktop-status');
  status.hidden = true;
  try { await api.act(action); }
  catch(error) { status.textContent=error.message.replace(/^.*Error: /,''); status.hidden=false; }
};
api.onState(render);
api.state().then(render);
