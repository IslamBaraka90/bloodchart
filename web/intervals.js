export const standard = [5,15,60,240,1440,10080];
const native = [10080,1440,240,60,30,15,5,1];
export const secondsFor = minutes => Math.round(minutes*60);
export function intervalName(m) {
  if (!m) return 'Raw';
  if (m<1) return secondsFor(m)+'s';
  if (m%10080===0) return m/10080+'W';
  if (m%1440===0) return m/1440+'D';
  if (m%60===0) return m/60+'h';
  return m+'m';
}
export function validInterval(m) {
  return Number.isFinite(m) && m>0 && m<=40320 && (Number.isInteger(m) ||
    (m<1 && secondsFor(m)>0 && secondsFor(m)/60===m));
}
export function krakenStep(m) {
  // Kraken's native week boundary differs from our Monday multi-week buckets.
  return native.find(n=>m%n===0 && (n!==10080 || m===n));
}
export function restriction(m,source,file) {
  if (m===0 && source==='csv') return '';
  if (!validInterval(m)) return 'Choose a positive interval of up to four weeks.';
  if (source==='csv') {
    const s=secondsFor(m);
    if (!file || s<file.shortest || s%file.shortest) return 'Choose a multiple of the CSV spacing ('+file?.shortest+' seconds).';
  } else if (m<1) return 'Seconds require an imported CSV with matching candle spacing.';
  if (source==='kraken' && m/krakenStep(m)>80) return 'Too few Kraken candles. Try a multiple of 15 minutes, 1 hour or 1 day.';
  return '';
}
export function demoBars(engine,raw,m) {
  // Only the demo has synthetic sub-bars. Bound the minute allocation to
  // 180 days, leaving native five-minute history at the full two years.
  if (m%5===0) return engine.candles(raw,m);
  const fine=engine.demoMinutes(raw.subarray(-180*288*6));
  return m===1 ? fine : engine.candles(fine,m);
}
export const visibleAt=(item,m)=>standard.includes(m) || m===0
  ? item.intervals.includes(m) : item.custom!==false;

export function customPicker(modal,mode,file,current,recent,choose,remove) {
  const $=id=>document.getElementById(id);
  modal('Chart interval',`<form class="manager" id="intervalForm">
    <div class="quickPicks">${[1,2,3,10,30,45,120,180,480,720,2880,20160].map(m=>
      `<button type="button" data-preset="${m}" ${restriction(m,mode,file)?'disabled':''} aria-pressed="${current===m}">${intervalName(m)}</button>`).join('')}</div>
    <div class="twoCols"><label>Length<input id="customLength" type="number" step="1" min="1" required></label>
      <label>Unit<select id="customUnit"><option value="1">Minutes</option><option value="60">Hours</option>
      <option value="1440">Days</option><option value="10080">Weeks</option>
      <option value="seconds" ${mode==='csv'?'':'disabled'}>Seconds · CSV</option></select></label></div>
    <small id="intervalInfo" role="status"></small>
    <button type="submit" class="apply">Apply interval</button>
    <div class="recentIntervals"></div>
    <small>${mode==='csv'?'Use a multiple of the original bar length.':mode==='demo'?'Demo includes simulated minute bars. Seconds require a CSV file.':mode==='market'?'Uses available snapshot candles. Custom multiples group in UTC.':'Uses the largest compatible Kraken interval. History varies by interval.'}</small>
    </form>`);
  const length=$('customLength'), unit=$('customUnit');
  length.value=current>=1?current:10;
  const get=()=>unit.value==='seconds'?length.valueAsNumber/60:length.valueAsNumber*Number(unit.value);
  const update=()=>{
    const m=get();
    const error=restriction(m,mode,file);
    $('intervalInfo').textContent=error || 'Chart interval · '+intervalName(m)+(mode==='kraken'?' from '+intervalName(krakenStep(m))+' candles':'');
    $('intervalInfo').classList.toggle('warning',!!error);
    return error;
  };
  const use=m=>{ $('modal').close(); choose(m); };
  length.oninput=unit.onchange=update;
  update();
  $('intervalForm').onsubmit=e=>{e.preventDefault(); if (!update()) use(get());};
  for (const b of document.querySelectorAll('[data-preset]')) b.onclick=()=>use(Number(b.dataset.preset));
  const list=document.querySelector('.recentIntervals');
  if (recent.length) list.innerHTML='<h3>Recent intervals</h3>';
  for (const m of recent) {
    const row=document.createElement('div');
    row.innerHTML=`<button type="button" ${restriction(m,mode,file)?'disabled':''}>${intervalName(m)}</button><button type="button" title="Forget ${intervalName(m)}" aria-label="Forget ${intervalName(m)}">×</button>`;
    row.firstChild.onclick=()=>use(m);
    row.lastChild.onclick=()=>{remove(m);row.remove();};
    list.append(row);
  }
}
