const $ = id => document.getElementById(id);
const paths = {
  sound:'M11 4 5 9H2v6h3l6 5z M15 8q4 4 0 8 M18 4q8 8 0 16',
  mute:'M11 4 5 9H2v6h3l6 5z M16 9l6 6m0-6-6 6',
  timer:'M9 2h6m-3 0v3m6 2 2-2M12 9v5l3 1M21 13a9 9 0 1 1-18 0 9 9 0 1 1 18 0',
  metro:'M4 21 9 3h6l5 18zM12 17l8-12M6 17h12',
  gap:'M2 9v6m4-10v14m4-9v4m5-4v4m4-9v14m4-10v4',
  speed:'M3 17a10 10 0 1 1 18 0H3M12 14l5-6M6 12h1m5-6v1',
  reset:'M3 4v6h6M3 10a9 9 0 1 1 1 7',
  skip:'M5 5v14l11-7zM19 5v14',
  tap:'M9 10V5a2 2 0 1 1 4 0v7l2-1 5 2v5l-2 4H9l-6-7q0-3 3-2l3 2zM5 8Q3 3 7 2M17 3q2 2 1 5',
  play:'M6 4v16l13-8z', pause:'M6 5h4v14H6zM15 5h4v14h-4z',
  arrow:'M5 19 19 5M6 5h13v13',
  music:'M9 17V5l12-3v13M9 17a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0M21 15a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0',
  layers:'M2 7 12 2l10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  tune:'M3 7h3m4 0h11M3 17h11m4 0h3M6 4h4v6H6zM14 14h4v6h-4z'
};
function icon(name,size=19){
  const fill = ['play','pause'].includes(name) ? 'currentColor':'none';
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
document.querySelectorAll('[data-icon]').forEach(x=>x.insertAdjacentHTML('afterbegin',icon(x.dataset.icon)));
const resources = [
 ['MVSEP','Разделение на стемы','mvsep.com/en','gap','#e0f9bc'],
 ['Songsterr','Табы для гитары','www.songsterr.com','music','#dfddff'],
 ['Tone3000','Профили усилителей','www.tone3000.com','tune','#ffe0c5'],
 ['Soundslice','Разбор партий','www.soundslice.com','layers','#cdeff7'],
 ['Moises','Минусовки и микшер','moises.ai','gap','#ffdfeb'],
 ['Valeton','Прошивки и редакторы','www.valeton.net','tune','#ececd8']
];
function navigate(){
  const all = location.hash === '#resources';
  $('practice').hidden = $('more').hidden = all;
  document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.hash===(all?'#resources':'#practice')));
  $('links').innerHTML = resources.slice(0,all?6:3).map(([name,desc,url,i,color])=>
    `<a href="https://${url}" target="_blank" rel="noopener noreferrer"><i style="background:${color}">${icon(i,25)}</i><span><b>${name}</b>${desc}</span>${icon('arrow',17)}</a>`).join('');
  window.scrollTo(0,0);
}
window.addEventListener('hashchange',navigate);
navigate();

function wave(){
  const canvas=$('wave'), w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w) return;
  canvas.width=w*2; canvas.height=h*2;
  const ctx=canvas.getContext('2d');
  ctx.scale(2,2);
  for(let i=0;i<48;i++){
    const f=i/47;
    ctx.beginPath();
    for(let x=0;x<=w;x+=2){
      const u=x/w, edge=Math.pow(Math.abs(2*u-1),1.45);
      const y=h*(.59+.075*f+edge*(.24*Math.sin(10*u+f*2.7-2.8)+.22*f-.115));
      ctx.lineTo(x,y);
    }
    const ink=ctx.createLinearGradient(0,0,w,0);
    for(const [x,a] of [[0,.68],[.23,.17],[.5,.025],[.77,.17],[1,.68]])
      ink.addColorStop(x,`rgba(182,251,103,${a*(1-f*.68)})`);
    ctx.strokeStyle=ink; ctx.lineWidth=.85;ctx.stroke();
  }
}
new ResizeObserver(wave).observe($('wave'));

const defaults={mode:'interval',bpm:120,meter:'4/4',division:1,work:180,rest:120,
  loud:2,quiet:2,target:160,step:5,bars:4,clickLevel:80,cueLevel:65,volume:65,click:true,auto:true,cue:true};
let c={...defaults};
try {Object.assign(c,JSON.parse(localStorage.getItem('riffroom-v2')))} catch {}
function save(){try{localStorage.setItem('riffroom-v2',JSON.stringify(c))}catch{}}
const fmt = s => [Math.floor(s/60),s%60].map(n=>String(n).padStart(2,'0')).join(':');
const clamp=(v,min,max)=>Math.max(min,Math.min(max,Math.round(v)));
const fields={
  work:['Игра',1,3599],rest:['Отдых',0,3599],loud:['Тактов с кликом',1,32],
  quiet:['Без клика',1,32],target:['Цель, BPM',30,300],step:['Шаг, BPM',1,50],bars:['Тактов на шаг',1,32]
};
const options={click:'Метроном',auto:'Тишина на отдыхе',cue:'Сигнал смены этапа'};
const modes={interval:['work','rest'],gap:['loud','quiet'],speed:['target','step','bars'],classic:[]};
for(const base of [4,8])for(let n=1;n<=12;n++) $('meter').add(new Option(n+'/'+base,n+'/'+base));
function paint(el){
  el.style.setProperty('--pos',(el.value-el.min)/(el.max-el.min)*100+'%');
}
function controls(){
  document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===c.mode));
  for(const id of ['meter','division','volume','bpm']) $(id).value=c[id];
  $('tempo').value=c.bpm;
  paint($('tempo'));paint($('volume'));
  $('mute').innerHTML=icon(c.volume?'sound':'mute',22);
  $('mute').ariaLabel=c.volume?'Выключить звук':'Включить звук';
  $('tempoTitle').textContent=c.mode==='speed'?'Стартовый темп':'Темп';
  $('params').innerHTML=modes[c.mode].map(k=>{
    const [label,min,max]=fields[k],time=k==='work'||k==='rest';
    return `<label>${label}${time?' · мин:сек':''}<input data-field="${k}" type="${time?'text':'number'}" min="${min}" max="${max}" value="${time?fmt(c[k]):c[k]}"></label>`;
  }).join('');
  $('params').hidden=c.mode==='classic';
  $('options').innerHTML=Object.entries(options).filter(([k])=>k==='click'||c.mode==='interval').map(([k,label])=>
    `<label>${label}<input type="checkbox" data-field="${k}" ${c[k]?'checked':''}></label>`).join('');
  $('skip').hidden=!['interval','speed'].includes(c.mode);
  $('beats').innerHTML='<i></i>'.repeat(parseInt(c.meter,10));
  render();
}

// A worker refreshes a rolling Web Audio queue, independently of animation frames.
let clickBus,cueBus,ctx,master,worker,interval,anchor,offset=0,queued=0,playing=false,frame,clockBase;
const nodes=new Map();
function tone(at,freq,level,duration,bus=clickBus){
  const osc=ctx.createOscillator(),gain=ctx.createGain();
  osc.type='triangle';osc.frequency.value=freq;
  gain.gain.setValueAtTime(level,at);
  gain.gain.exponentialRampToValueAtTime(.0001,at+duration);
  osc.connect(gain).connect(bus);
  nodes.set(osc,at);
  osc.onended=()=>{nodes.delete(osc);osc.disconnect();gain.disconnect()};
  osc.start(at);osc.stop(at+duration);
}
function cancel(){
  for(const osc of nodes.keys()){osc.stop();osc.disconnect()}
  nodes.clear();
}
function sound(t,kind,rest){
  const at=clockBase+t;
  if(kind==='cue'){
    tone(at,rest?980:740,.42,.18,cueBus);tone(at+.09,rest?740:980,.42,.18,cueBus);
  }else if(kind==='sub')tone(at,620,.32,.022);
  else if(kind==='beat')tone(at,920,.65,.045);
  else tone(at,1320,.94,.055);
}
const elapsed=()=>playing?Math.max(offset,(Date.now()-anchor)/1000):offset;
function tick(){
  if(!playing)return;
  const t=elapsed();
  if(ctx.state==='running'){
    if(Math.abs(ctx.currentTime-t-clockBase)>.15){
      cancel();clockBase=ctx.currentTime-t;queued=t;
    }
    if(queued-t<5){
      events(c,Math.max(queued,t),t+10,sound);
      queued=t+10;
    }
  }
  render();
}
function start(){
  if(!ctx){
    ctx=new AudioContext();
    master=ctx.createGain();master.connect(ctx.destination);
    clickBus=ctx.createGain(); cueBus=ctx.createGain();
    clickBus.connect(master);cueBus.connect(master);
    clickBus.gain.value=c.clickLevel/100;cueBus.gain.value=c.cueLevel/100;
    ctx.onstatechange=()=>{if(playing && ctx.state!=='running')pause();else tick()};
  }
  master.gain.value=c.volume/100;
  ctx.resume().catch(()=>{pause();$('status').textContent='Проверьте аудиовыход'});
  playing=true;
  anchor=Date.now()-offset*1000+45;
  clockBase=ctx.currentTime-offset+.045;
  queued=offset;
  events(c,offset,offset+10,sound);queued+=10;
  try{
    const url=URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),200)'],{type:'text/javascript'}));
    worker=new Worker(url); URL.revokeObjectURL(url);
    worker.onmessage=tick;
    worker.onerror=()=>{worker?.terminate();if(playing)interval=setInterval(tick,200)};
  }catch{interval=setInterval(tick,200)}
  tick();animate();
}
function pause(){
  offset=elapsed();playing=false;
  worker?.terminate();worker=null;clearInterval(interval);cancelAnimationFrame(frame);
  cancel();render();
}
function reset(){pause();offset=0;render()}
function toggle(){playing?pause():start()}
function animate(){
  if(!playing)return;
  const p=position(c,elapsed());
  Array.from($('beats').children).forEach((el,i)=>el.classList.toggle('on',!p.silent&&!p.rest&&i===p.beat));
  frame=requestAnimationFrame(animate);
}
function render(){
  const t=elapsed(),p=position(c,t),timed=c.mode==='interval';
  const label=timed?(p.rest?'Отдых':'Игра'):c.mode==='gap'?(p.silent?'Без клика':'С кликом'):c.mode==='speed'&&p.bpm>=c.target?'Цель достигнута · BPM':'Темп · BPM';
  const value=timed?fmt(Math.ceil(p.end-t)):String(p.bpm);
  $('time').textContent=value;
  $('phase').textContent=label;
  $('status').textContent=playing?'Запущен':offset?'Пауза':'Готов';
  $('count').textContent=timed?'Цикл '+p.cycle:c.mode==='speed'?'Шаг '+p.cycle:p.silent?'Gap Click':'Такт '+(p.bar+1);
  $('skip').disabled=!isFinite(p.end);
  const title=playing?value+' · '+label+' | Riffroom':'Riffroom · Метроном';
  if(document.title!==title)document.title=title;
  if($('play').dataset.state!==String(playing)){
    $('play').dataset.state=playing;
    $('play').innerHTML=playing?icon('pause',22)+'Пауза':icon('play',22)+'Старт';
  }
  if(!playing)Array.from($('beats').children).forEach((el,i)=>el.classList.toggle('on',!p.silent&&!p.rest&&i===p.beat));
}
function change(key,value){
  if(c[key]===value)return;
  const structural=key==='mode'||key==='work'||key==='rest'||c.mode==='speed';
  const resume=playing&&key!=='mode';
  if(structural)reset();else pause();
  c[key]=value;
  if(key==='mode'&&value!=='interval')c.click=true;
  c.target=Math.max(c.bpm,c.target);
  save();controls();
  if(resume)start();
}
$('modes').onclick=e=>{
  const button=e.target.closest('button');
  if(button)change('mode',button.dataset.mode);
};
$('params').onchange=e=>{
  const k=e.target.dataset.field, [,min,max]=fields[k];
  let v=e.target.value.trim();
  if(k==='work'||k==='rest'){
    if(!/^\d{1,2}:[0-5]\d$/.test(v)){controls();return}
    const [m,s]=v.split(':').map(Number);v=m*60+s;
  }
  change(k,clamp(+v,min,max));controls();
};
$('options').onchange=e=>change(e.target.dataset.field,e.target.checked);
$('meter').onchange=e=>change('meter',e.target.value);
$('division').onchange=e=>change('division',+e.target.value);
function tempo(v){change('bpm',clamp(+v||c.bpm,30,300));$('bpm').value=c.bpm}
$('bpm').onchange=e=>tempo(e.target.value);
$('tempo').oninput=e=>{$('bpm').value=e.target.value;paint(e.target)};
$('tempo').onchange=e=>tempo(e.target.value);
document.querySelectorAll('[data-delta]').forEach(b=>b.onclick=()=>tempo(c.bpm+Number(b.dataset.delta)));
for(const key of ['clickLevel','cueLevel']){
  const slider=$(key);
  slider.value=c[key];paint(slider);
  slider.oninput=()=>{
    c[key]=+slider.value;paint(slider);save();
    if(ctx)(key==='cueLevel'?cueBus:clickBus).gain.value=c[key]/100;
  };
}
let lastVolume=c.volume||65;
function volume(v){
  c.volume=v;
  if(v)lastVolume=v;
  if(master)master.gain.value=v/100;
  $('volume').value=v;paint($('volume'));
  $('mute').innerHTML=icon(v?'sound':'mute',22);
  $('mute').ariaLabel=v?'Выключить звук':'Включить звук';
  save();
}
$('volume').oninput=e=>volume(+e.target.value);
$('mute').onclick=()=>volume(c.volume?0:lastVolume);
let taps=[];
function tap(){
  const now=performance.now();
  if(now-taps.at(-1)>2200)taps=[];
  taps.push(now);taps=taps.slice(-6);
  if(taps.length>1)tempo(60000*(taps.length-1)/(now-taps[0]));
  $('tap').animate([{background:'#c0fc72'},{background:'transparent'}],230);
}
$('tap').onclick=tap;
$('play').onclick=toggle;
$('reset').onclick=reset;
$('skip').onclick=()=>{
  const resume=playing;pause();
  const next=position(c,offset).end;
  if(isFinite(next))offset=next;
  resume?start():render();
};
document.addEventListener('keydown',e=>{
  if(e.target.closest('input,select,textarea')||e.ctrlKey||e.altKey||e.metaKey)return;
  if(e.code==='Space'&&!e.target.closest('button,summary')){
    e.preventDefault();if(!e.repeat)toggle();
  }
  if(e.code==='KeyT'&&!e.repeat)tap();
});
document.addEventListener('visibilitychange',tick);
window.addEventListener('pageshow',tick);
controls();
