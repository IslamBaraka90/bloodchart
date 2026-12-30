export const scales = ['Linear','Logarithmic','Percentage','Indexed to 100'];
export function forward(value,mode,base) {
  if (mode===1) return value>0 ? Math.log(value) : NaN;
  if (mode===2) return (value/base-1)*100;
  if (mode===3) return value/base*100;
  return value;
}
export function inverse(value,mode,base) {
  if (mode===1) return Math.exp(value);
  if (mode===2) return base*(1+value/100);
  if (mode===3) return base*value/100;
  return value;
}

// Every comparison uses the same starting timestamp. Unmatched bars stay
// blank, even when two feeds have different history depths or gaps.
export function compareWindow(chart,bounds) {
  const {rows,engine,start,end,comparisons=[]}=chart;
  const series=[];
  for (const s of comparisons) {
    if (!s.rows) continue;
    if (s.anchor!==rows || s.seen!==s.rows) {
      s.closes=engine.compare(rows,s.rows);
      s.anchor=rows;
      s.seen=s.rows;
    }
    series.push(s);
  }
  let first=start;
  while (first<end && !series.every(s=>Number.isFinite(s.closes[first]))) first++;
  const base=rows[(first<end ? first : start)*6+4];
  const overlays=[];
  if (first<end) for (const s of series) {
    const multiplier=base/s.closes[first];
    for (let i=first;i<end;i++) {
      const v=s.closes[i]*multiplier;
      if (v<bounds[0]) bounds[0]=v;
      if (v>bounds[1]) bounds[1]=v;
    }
    overlays.push({...s,multiplier});
  }
  return {base,first,overlays};
}

export function paintComparison(chart) {
  const {ctx,view:{y,w,divider},projection:{first,overlays,columns,centers,indices}}=chart;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0,0,w,divider);
  ctx.clip();
  for (const s of overlays) {
    ctx.beginPath();
    ctx.strokeStyle=s.color;
    ctx.lineWidth=1.9;
    let started=false, prev=first-1;
    for (let j=0;j<columns;j++) {
      const i=indices[j];
      if (i<first) continue;
      while (++prev<i) if (!Number.isFinite(s.closes[prev])) started=false;
      const v=s.closes[i];
      if (!Number.isFinite(v)) { started=false; continue; }
      const pos=y(v*s.multiplier);
      if (started) ctx.lineTo(centers[j],pos);
      else { ctx.moveTo(centers[j],pos); started=true; }
    }
    ctx.stroke();
  }
  ctx.restore();
}
