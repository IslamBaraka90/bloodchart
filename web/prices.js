export const styles = {
  candles:'Candlesticks', line:'Line', area:'Area', heikin:'Heikin Ashi',
  renko:'Renko', kagi:'Kagi', pnf:'Point & Figure', range:'Range'
};
const types = {renko:1, kagi:2, pnf:3, range:4};
export const isDerived = style => style==='heikin' || Object.hasOwn(types,style);
export const hasBoxes = style => Object.hasOwn(types,style);

export function lowerBound(rows,time,end=rows.length/6) {
  let l=0,r=end;
  while (l<r) {
    const mid=(l+r)>>>1;
    if (rows[mid*6]<time) l=mid+1;
    else r=mid;
  }
  return l;
}

// Stable across panning, replay and incoming candles. Never sample future bars.
export function boxSize(chart,style=chart.style) {
  if (chart.boxes?.[style]) return chart.boxes[style];
  const ratio=chart.coin.market ? (chart.coin.group==='Forex' ? .0007 : .006) : .004;
  const minutes=chart.interval || (chart.frames?.step/60 || 60);
  const fraction=Math.max(ratio*Math.sqrt(minutes/60),chart.coin.seed ? .001 : .00001);
  const approx=chart.rows[4]*fraction*(style==='range'?2:style==='kagi'?1.5:1);
  const unit=10**Math.floor(Math.log10(approx));
  return Number((Math.max(1,Math.round(approx/unit))*unit).toPrecision(3));
}

// Kagi changes weight at a break of the previous shoulder or waist.
function kagiWeights(rows) {
  const weights=new Int8Array(rows.length/6);
  let thick=rows[4]>rows[1];
  for (let i=0;i<weights.length;i++) {
    weights[i]=thick?1:0;
    const last=rows[i*6+4], prior=rows[i*6-8];
    if (i>=2 && (last>rows[i*6+1] ? last>prior : last<prior)) thick=last>rows[i*6+1];
  }
  return weights;
}

export function priceSeries(chart) {
  const {engine,rows,style,start,end,limit,reversal=3}=chart;
  const raw=rows.subarray(start*6,end*6);
  if (!isDerived(style)) return {data:raw};
  const box=boxSize(chart);
  const heikin=style==='heikin';
  const key=[style,box,reversal,heikin?limit:end].join('/');
  let cache=chart.derived;
  if (cache?.rows!==rows || cache.key!==key) {
    const all=heikin ? engine.heikin(rows.subarray(0,limit*6)) :
      engine.columns(rows.subarray(0,end*6),types[style],box,reversal);
    cache=chart.derived={key,rows,all,weights:all && style==='kagi'?kagiWeights(all):null};
  }
  const {all,weights}=cache;
  if (heikin) return {data:all.subarray(start*6,end*6),synthetic:true};
  const offset=all?lowerBound(all,raw[0]):0;
  if (!all || offset*6===all.length) {
    return {data:raw,warning:all?'No completed moves here. Reduce the size or zoom out.':'Too many columns. Increase the size.'};
  }
  const data=all.subarray(offset*6);
  const map=new Int32Array(data.length/6);
  let i=start;
  for (let j=0;j<map.length;j++) {
    while (i<end-1 && rows[i*6]<data[j*6]) i++;
    map[j]=i;
  }
  return {data,map,box,all,weights,offset,synthetic:true};
}

export function drawSpecial(chart,j,pos,body,color) {
  const {projection:{series:s,columns},ctx,view:{y,divider,plotW}}=chart;
  const n=s.offset+Math.floor((j+1)*s.map.length/columns)-1;
  const k=n*6, open=s.all[k+1], close=s.all[k+4], up=close>open;
  if (chart.style==='kagi') {
    const leg=(a,b,thick)=>chart.stroke(pos,y(a),pos,y(b),thick?'#19b997':'#fa5366',thick?3:1.4);
    const thick=s.weights[n];
    if (j) chart.stroke(pos-plotW/columns,y(open),pos,y(open),thick?'#19b997':'#fa5366',thick?3:1.4);
    const prior=s.all[k-8];
    if (n>=2 && thick!==Number(up) && (up?close>prior:close<prior)) {
      leg(open,prior,thick);
      leg(prior,close,!thick);
    } else leg(open,close,thick);
    return;
  }
  const count=Math.round(Math.abs(close-open)/s.box);
  const radius=Math.min(10,body*.44,Math.abs(y(open)-y(close))/count*.43);
  if (count>500 || radius<1.25) {
    chart.stroke(pos,y(open),pos,y(close),color,Math.min(4,body));
    return;
  }
  ctx.strokeStyle=color;
  ctx.lineWidth=Math.min(1.6,radius*.65);
  ctx.beginPath();
  for (let i=1;i<=count;i++) {
    const cy=y(open+(up?i:-i)*s.box);
    if (cy<0 || cy>divider) continue;
    if (up) {
      ctx.moveTo(pos-radius,cy-radius);
      ctx.lineTo(pos+radius,cy+radius);
      ctx.moveTo(pos-radius,cy+radius);
      ctx.lineTo(pos+radius,cy-radius);
    } else {
      ctx.moveTo(pos+radius,cy);
      ctx.arc(pos,cy,radius,0,Math.PI*2);
    }
  }
  ctx.stroke();
}

export function validView(view) {
  return (!view.boxes || Object.entries(view.boxes).every(([k,n])=>hasBoxes(k) && Number.isFinite(n) && n>0)) &&
    (view.reversal==null || (Number.isInteger(view.reversal) && view.reversal>=1 && view.reversal<=100)) &&
    (!view.manual || (Array.isArray(view.manual) && view.manual.length===2 &&
      view.manual.every(v=>Number.isFinite(v) && Math.abs(v)<1e100) && view.manual[1]>view.manual[0]));
}

export function typeMenu(chart,id,menu,modal,update) {
  const options=Object.entries(styles).map(([key,value])=>[value,key,()=>{
    if (chart.style===key && hasBoxes(key)) return sizeForm(chart,modal);
    chart.style=key;
    chart.derived=null;
    chart.auto();
    update();
  },chart.style===key]);
  if (hasBoxes(chart.style)) options.push(['Size settings…','edit',()=>sizeForm(chart,modal)]);
  menu(id,options);
}

function sizeForm(chart,modal) {
  const {style,boxes,reversal}=chart;
  const $=id=>document.getElementById(id);
  const labels={kagi:'Reversal amount',renko:'Brick size',pnf:'Box size',range:'Price range'};
  const info={kagi:'Changes direction when the close reverses by this amount. Thick lines show a break above a previous shoulder.',
    renko:'Built from closes with a two-brick reversal.',
    pnf:'X and O columns use closes and switch direction after the selected number of boxes.',
    range:'Estimated intrabar path through open, low, high and close, with high first on down bars. Includes the unfinished bar.'};
  modal(styles[style],`<form class="manager" id="boxForm"><label>${labels[style]} in price units
    <input type="number" id="boxSize" step="any" min="0.000000000001" required value="${boxSize(chart)}"></label>
    ${style==='pnf'?`<label>Reversal boxes<input id="reversal" type="number" min="1" max="100" required value="${reversal}"></label>`:''}
    <small>${info[style]} These are synthetic prices. Indicators, alerts and exports use the source candles.</small>
    <div class="manageFoot"><button type="button" id="boxAuto">Automatic size</button><div class="space"></div>
    <button class="apply">Apply</button></div></form>`);
  const done=()=>{ chart.auto(); $('modal').close(); };
  $('boxAuto').onclick=()=>{ delete boxes[style]; done(); };
  $('boxForm').onsubmit=e=>{
    e.preventDefault();
    boxes[style]=$('boxSize').valueAsNumber;
    if (style==='pnf') chart.reversal=$('reversal').valueAsNumber;
    done();
  };
}

export function describeStyle(chart,button,modal) {
  const style=chart.style;
  button.hidden=!isDerived(style);
  if (button.hidden) return;
  const sized=hasBoxes(style);
  const message=chart.projection.series.warning;
  const text=styles[style]+' · Synthetic'+(sized?' · '+boxSize(chart)+'  ⚙':'')+(message?' · '+message:'');
  if (button.textContent!==text) button.textContent=text;
  button.classList.toggle('warning',!!message);
  button.title='Synthetic display. Studies, alerts and exports follow source prices.'+(sized?' Click to edit settings.':'');
  button.onclick=()=>sized ? sizeForm(chart,modal) : modal('Heikin Ashi',
    '<p>These candles use averaged open and close prices. Studies, drawings with snapping, alerts and exports use the original candles.</p>');
}
