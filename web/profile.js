export const defaults={enabled:false,rows:32,percent:70,width:23,split:true};
export function validProfile(p) {
  return typeof p?.enabled==='boolean' && typeof p.split==='boolean' &&
    [p.rows,p.percent,p.width].every(Number.isInteger) && p.rows>=8 && p.rows<=120 &&
    p.percent>=1 && p.percent<=100 && p.width>=10 && p.width<=50;
}

export function paintProfile(chart) {
  const {profile,engine,rows,start,end,ctx,view:{w,y,divider}}=chart;
  if (!profile?.enabled) return;
  const {rows:bins,percent,width,split}=profile;
  let cache=chart.distribution;
  const key=[start,end,bins,percent].join('/');
  if (cache?.rows!==rows || cache.key!==key) {
    const values=engine.profile(rows.subarray(start*6,end*6),bins,percent);
    cache=chart.distribution={rows,key,values};
  }
  const a=cache.values;
  const [lo,hi,peak,point,first,last,total]=a;
  if (!peak) return {total:0};
  const step=(hi-lo)/bins, scale=w*width/100/peak;
  const poc=lo+(point+.5)*step, val=lo+first*step, vah=lo+(last+1)*step;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0,0,w,divider);
  ctx.clip();
  for (let i=0;i<bins;i++) {
    const top=y(lo+(i+1)*step), h=y(lo+i*step)-top;
    const up=a[7+i*2]*scale, down=a[8+i*2]*scale;
    if (top>divider || top+h<0) continue;
    ctx.globalAlpha=i>=first && i<=last ? .61 : .28;
    ctx.fillStyle=split?'#49bdc9':'#709fff';
    ctx.fillRect(w-up-down,top,split?up:up+down,h>3?h-1:h);
    if (split) {
      ctx.fillStyle='#b199ff';
      ctx.fillRect(w-down,top,down,h>3?h-1:h);
    }
  }
  ctx.globalAlpha=1;
  for (const [level,color] of [[val,'#a2b6d2'],[vah,'#a2b6d2'],[poc,'#ffc05b']]) {
    const pos=y(level);
    if (pos<0 || pos>divider) continue;
    chart.stroke(level===poc?0:w*.64,pos,w,pos,color,level===poc?1.5:1,[5,4]);
  }
  ctx.restore();
  return {poc,val,vah,total};
}

export function profileForm(chart,modal,update) {
  const p=chart.profile;
  modal('Visible range volume profile',`<form id="profileForm" class="manager">
    <small>Estimates volume at each price from the visible source candles. Volume spreads evenly between each high and low. Up and down reflect candle direction. Individual trades are unavailable.</small>
    <div class="twoCols">
      <label>Price rows<input id="bins" type="number" min="8" max="120" required value="${p.rows}"></label>
      <label>Value area (%)<input id="valueArea" type="number" min="1" max="100" required value="${p.percent}"></label>
      <label>Width (%)<input id="profileWidth" type="number" min="10" max="50" required value="${p.width}"></label>
      <label>Volume<select id="profileKind"><option value="split">Up / down</option><option value="total">Total</option></select></label>
    </div>
    <small>The gold line marks the highest-volume row (POC). The dashed boundaries show the upper and lower edges of the value area (VAH and VAL).</small>
    <div class="manageFoot"><button type="button" id="hideProfile">${p.enabled?'Remove':'Cancel'}</button>
    <div class="space"></div><button type="submit" class="apply">${p.enabled?'Apply':'Add to chart'}</button></div>
  </form>`);
  const $=id=>document.getElementById(id);
  $('profileKind').value=p.split?'split':'total';
  $('hideProfile').onclick=()=>{ $('modal').close(); if (p.enabled) update({...p,enabled:false}); };
  $('profileForm').onsubmit=e=>{
    e.preventDefault();
    update({enabled:true,rows:$('bins').valueAsNumber,percent:$('valueArea').valueAsNumber,
      width:$('profileWidth').valueAsNumber,split:$('profileKind').value==='split'});
    $('modal').close();
  };
}
