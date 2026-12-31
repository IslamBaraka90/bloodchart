import assert from 'node:assert/strict';

export async function views(browser,origin) {
  const p=await browser.newPage({viewport:{width:1440,height:900}});
  p.setDefaultTimeout(6500);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  const click=s=>p.locator(s).click();
  const pressed=id=>p.getAttribute('#'+id,'aria-pressed');
  const paint=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  const choose=async(id,label)=>{
    await click('#'+id);
    await p.locator('#menu').getByRole('button',{name:label,exact:true}).click();
    await paint();
  };
  const drag=async (x,y,dx,dy)=>{
    await p.mouse.move(x,y);
    await p.mouse.down();
    await p.mouse.move(x+dx,y+dy,{steps:8});
    await p.mouse.up();
    await paint();
  };
  const save=async name=>{
    await click('#layouts');
    await p.fill('#layoutName',name);
    await click('#layoutForm .apply');
    await click('#layoutDone');
    return p.evaluate(()=>JSON.parse(localStorage.getItem('bloodchart.layouts'))[0]);
  };
  // Count candle-colored pixels and hash only the rendered time strip.
  const geometry=()=>p.locator('#plot').evaluate(c=>{
    const ctx=c.getContext('2d');
    const data=ctx.getImageData(0,0,c.width-95,c.height-35).data;
    let area=0;
    for (let i=0;i<data.length;i+=4) {
      if ((data[i]===25 && data[i+1]===185 && data[i+2]===151) ||
          (data[i]===250 && data[i+1]===83 && data[i+2]===102)) area++;
    }
    const time=ctx.getImageData(0,c.height-24,c.width-95,24).data.reduce((acc,v)=>(acc*31+v)|0,0);
    return {area,time};
  });
  try {
    await p.goto(origin);
    await p.waitForSelector('#ohlc b');
    const box=await p.locator('#plot').boundingBox();
    const x=box.x+box.width-26, y=box.y+270;
    const base=await geometry();
    await drag(x,y,0,-62);
    assert.equal(await pressed('autoScale'),'false');
    const expanded=await geometry();
    assert.equal(expanded.time,base.time);
    assert.ok(expanded.area>base.area*1.10,'upward drag should increase candle height');
    await drag(x,y,0,157);
    const compressed=await geometry();
    assert.equal(compressed.time,base.time);
    assert.ok(compressed.area<base.area*.9);
    await drag(420,350,0,75);
    await p.mouse.move(x,y);
    await paint();
    assert.equal((await geometry()).time,base.time);
    await p.mouse.dblclick(x,y);
    await paint();
    assert.equal(await pressed('autoScale'),'true');
    assert.deepEqual(await geometry(),base);
    await p.mouse.wheel(0,-110);
    await p.waitForFunction(()=>document.querySelector('#autoScale').getAttribute('aria-pressed')==='false');
    await click('#autoScale');
    await p.keyboard.press('Shift+ArrowUp');
    assert.equal(await pressed('autoScale'),'false');
    await p.keyboard.press('Home');
    assert.equal(await pressed('autoScale'),'true');

    await click('#profile');
    await p.fill('#bins','47');
    await p.fill('#valueArea','65');
    await click('#profileForm .apply');
    await paint();
    const initial=await p.innerText('#profileStats');
    assert.match(initial,/POC.*VAH.*VAL/);
    await drag(310,280,250,0);
    assert.notEqual(await p.innerText('#profileStats'),initial);
    await click('#fit');
    await paint();
    assert.equal(await p.innerText('#profileStats'),initial);
    const real=await p.innerText('#ohlc');
    for (const label of ['Heikin Ashi','Renko','Kagi','Range','Point & Figure']) {
      await choose('type',label);
      assert.match(await p.innerText('#derived'),/Synthetic/);
      assert.notEqual(await p.innerText('#ohlc'),real);
      assert.equal(await p.innerText('#profileStats'),initial);
    }
    await click('#derived');
    await p.fill('#boxSize','150');
    await p.fill('#reversal','2');
    await click('#boxForm .apply');
    await paint();
    assert.match(await p.innerText('#derived'),/150/);
    await choose('split','Side by side');
    assert.equal(await p.innerText('#peerSymbol'),'ETHUSD');
    const prior=await p.innerText('#peerLegend');
    await p.mouse.move(210,300);
    await paint();
    assert.notEqual(await p.innerText('#peerLegend'),prior);
    await choose('split','Link crosshairs');
    await p.mouse.move(190,310);
    await paint();
    assert.equal(await p.innerText('#peerLegend'),prior);
    await choose('split','Link crosshairs');
    await choose('peerInterval','4h');
    await choose('peerType','Heikin Ashi');
    await click('#peerStudies');
    await p.fill('#studySearch','RSI');
    await p.press('#studySearch','Enter');
    await click('#done');
    await p.waitForSelector('#peerPanes span');
    await drag(790,330,132,0);
    await p.keyboard.press('Shift+ArrowDown');
    const linked=await save('Two charts');
    assert.equal(linked.peer.minutes,240);
    assert.equal(linked.peer.style,'heikin');
    assert.equal(linked.peer.items.length,3);
    assert.equal(linked.style,'pnf');
    assert.equal(linked.profile.rows,47);
    assert.equal(linked.boxes.pnf,150);
    assert.equal(linked.reversal,2);
    assert.ok(linked.manual);
    assert.equal(linked.follow,false);
    assert.equal(linked.peer.endTime+4*3600,linked.endTime+3600);
    const png=p.waitForEvent('download');
    await click('#camera');
    const file=await png;
    assert.equal(file.suggestedFilename(),'BTCUSD-ETHUSD.png');
    const bytes=[];
    for await (const chunk of await file.createReadStream()) bytes.push(chunk);
    assert.ok(Buffer.concat(bytes).readUInt32BE(16)>1000,'PNG includes both panes');
    await choose('split','Link time ranges');
    await drag(790,330,130,0);
    const separate=await save('Independent');
    assert.equal(separate.endTime,linked.endTime);
    assert.notEqual(separate.peer.endTime,linked.peer.endTime);
    await click('#peerClose');
    await choose('type','Candlesticks');
    await click('#profileStats');
    await click('#hideProfile');
    await p.reload();
    await p.waitForSelector('#ohlc b');
    await click('#layouts');
    await p.getByRole('button',{name:/Two charts/}).click();
    await p.waitForSelector('#peerDerived');
    assert.match(await p.innerText('#derived'),/150/);
    assert.equal(await pressed('autoScale'),'false');
    assert.equal(await pressed('profile'),'true');
    await choose('split','Stacked');
    await click('#replay');
    await click('#prev');
    const replay=await save('Replay time');
    assert.ok(replay.peer.endTime+14400<=replay.endTime+3600);
    await click('#exit');
    await click('#peerClose');

    // Offline provider fixtures exercise the same UI, failure and recovery paths.
    await p.route('**/api/search?*',r=>r.fulfill({json:{options:[
      {pair:'XYZ.T',name:'Example <company>',venue:'Tokyo',group:'Stocks'}
    ]}}));
    await p.route('**/api/history?*',r=>{
      const query=new URL(r.request().url()).searchParams;
      if (query.get('symbol')==='AAPL') return r.fulfill({status:502,json:{error:'Provider unavailable'}});
      const interval=Number(query.get('step'))*60;
      const rows=Array.from({length:220},(_,i)=>[1700000000+i*interval,100+i,103+i,98+i,101+i,0]).flat();
      return r.fulfill({json:{rows,venue:'Tokyo',currency:'JPY',group:'Stocks'}});
    });
    await click('#symbol');
    await p.fill('#query','Example');
    await click('#discover');
    await click('[data-pair="XYZ.T"]');
    await p.waitForFunction(()=>document.title.includes('XYZ.T'));
    await paint();
    assert.match(await p.innerText('#ticker'),/Example <company>.*Tokyo.*JPY/s);
    assert.match(await p.innerText('#source'),/Snapshot/);
    assert.match(await p.innerText('#profileStats'),/No volume/);
    await click('#symbol');
    await p.fill('#query','aapl');
    await p.press('#query','Enter');
    await p.waitForFunction(()=>document.querySelector('#toast').innerText.includes('Provider unavailable'));
    assert.equal(await p.innerText('#symbol'),'XYZ.T');
    await choose('source','Demo data');
    await choose('split','Side by side');
    for (const width of [390,768,1024,1366]) {
      await p.setViewportSize({width,height:850});
      await paint();
      assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth &&
        ['#plot','#peerPlot'].every(s=>document.querySelector(s).clientWidth>=290)));
    }
    assert.deepEqual(errors,[]);
    console.log('Passed ruler geometry, five derived styles, visible volume, bidirectional sync, split replay, layouts and global snapshots');
  } finally { await p.close(); }
  const phone=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  try {
    phone.setDefaultTimeout(5000);
    await phone.goto(origin);
    await phone.waitForSelector('#ticker svg');
    const touch=await phone.context().newCDPSession(phone);
    const at=async(type,y)=>touch.send('Input.dispatchTouchEvent',{
      type,touchPoints:type==='touchEnd'?[]:[{x:363,y}]
    });
    await at('touchStart',325);
    await at('touchMove',220);
    await at('touchEnd');
    await phone.waitForSelector('#autoScale[aria-pressed=false]');
    await phone.touchscreen.tap(365,260);
    await phone.touchscreen.tap(365,260);
    await phone.waitForSelector('#autoScale[aria-pressed=true]');
    await phone.tap('#split');
    await phone.getByRole('button',{name:'Side by side'}).tap();
    // ResizeObserver schedules both canvases for the next animation frame.
    await phone.waitForSelector('#peerLegend');
    await phone.waitForFunction(()=>['plot','peerPlot'].every(id=>{
      const el=document.getElementById(id);
      return el.clientHeight>0 && el.clientHeight===el.parentElement.clientHeight;
    }));
    const a=await phone.locator('#plot').boundingBox(), b=await phone.locator('#peerPlot').boundingBox();
    assert.ok(b.y>=a.y+a.height && a.width===b.width,'phone stacks both charts');
    console.log('Passed touch ruler scaling, double-tap fit and phone layout');
  } finally { await phone.close(); }
}
