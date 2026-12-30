import { historyFor } from './data.js';

// One book belongs to a single loaded market. Reuse native bars across studies,
// and discard late responses after a source change. Kraken's last bar is open.
export class FrameBook {
  constructor(engine, asset, raw, step, changed, fetchHistory = historyFor) {
    Object.assign(this,{engine,asset,raw,step,changed,fetchHistory});
    this.series = new Map();
    this.active = new Set();
    this.closed = false;
  }
  use(targets) { this.active = new Set(targets); }
  close() { this.closed = true; }
  // A bar-close rule may reach a native boundary just before the REST
  // confirmation arrives. In that case wait for the newly closed value.
  confirmedAt(minutes, time) {
    if (this.raw) return true;
    const entry=this.series.get(minutes);
    return Boolean(entry?.rows && !entry.state && time < entry.confirmed+minutes*60);
  }
  get(minutes) {
    const seconds = minutes*60;
    if (!this.series.has(minutes)) {
      if (this.raw) {
        if (seconds < this.step || seconds % this.step) return {state:'Unavailable for CSV'};
        const rows = this.engine.candles(this.raw,minutes);
        this.series.set(minutes,{rows, confirmed:this.raw.at(-6)+this.step});
      } else {
        this.series.set(minutes,{state:'Loading…'});
        this.load(minutes);
      }
    }
    return this.series.get(minutes);
  }
  async load(minutes) {
    const entry=this.series.get(minutes);
    if (this.closed || !entry || entry.pending) return;
    entry.pending = true;
    try {
      const rows=await this.fetchHistory(this.engine,this.asset,minutes);
      if (this.closed) return;
      entry.rows=rows;
      entry.confirmed=rows.at(-6);
      entry.due=Math.max(Date.now()+10000,(entry.confirmed+minutes*60+1)*1000);
      entry.state='';
    } catch {
      entry.state=entry.rows ? 'Stale' : 'Unavailable';
      entry.due=Date.now()+30000;
    } finally {
      entry.pending=false;
      if (!this.closed && this.active.has(minutes)) this.changed(this,minutes);
    }
  }
  refresh(force=false) {
    if (this.raw || this.closed) return;
    for (const minutes of this.active) {
      const entry = this.series.get(minutes);
      if (entry && (force || Date.now()>=entry.due)) this.load(minutes);
    }
  }
}
