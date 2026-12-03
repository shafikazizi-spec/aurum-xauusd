(() => {
  const TIMEFRAMES = { M1:{interval:'1min',chartInterval:'1m',chartRange:'1d',minutes:1,seconds:60}, M3:{interval:'1min',chartInterval:'1m',chartRange:'1d',minutes:3,seconds:180,aggregate:true}, M5:{interval:'5min',chartInterval:'5m',chartRange:'5d',minutes:5,seconds:300}, M15:{interval:'15min',chartInterval:'15m',chartRange:'5d',minutes:15,seconds:900}, H1:{interval:'1h',chartInterval:'1h',chartRange:'3mo',minutes:60,seconds:3600}, H4:{interval:'4h',chartInterval:'1h',chartRange:'3mo',minutes:240,seconds:14400,aggregate:true}, D1:{interval:'1day',chartInterval:'1d',chartRange:'2y',minutes:1440,seconds:86400} };
  const canvas = document.getElementById('chartCanvas');
  const stage = document.getElementById('chartStage');
  const ctx = canvas.getContext('2d');
  const tooltip = document.getElementById('chartTooltip');
  const hint = document.getElementById('chartHint');
  const state = { tf: 'H1', candles: [], zones: [], drawings: [], tool: 'cursor', kind: 'buy', hover: null, drag: null, selected: null, pad: { left: 16, right: 72, top: 20, bottom: 47 }, min: 0, max: 0, dpr: 1, apiKey: localStorage.getItem('aurum.twelvedata.key') || '', bridgeUrl: localStorage.getItem('aurum.pepperstone.worker') || '', provider: 'public', live: false, socket: null, reconnectTimer: null, heartbeatTimer: null, publicTimer: null, bridgeTimer: null, lastBridgeTick: 0 };
  const fmt = n => n.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2});
  const seedFor = tf => ({M1:1103,M3:3307,M5:5519,M15:15217,H1:7313,H4:4421,D1:10081}[tf]||7313);
  function generate(tf) {
    let seed = seedFor(tf); const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    let price = 2372.5; const list = []; const count = tf === 'H1' ? 112 : 126;
    for (let i=0;i<count;i++) {
      const wave = Math.sin(i*.12)*.32 + Math.sin(i*.037)*.48;
      const drift = i > count*.58 ? .072 : -.012;
      const open = price; const close = open + (rand()-.47)*2.8 + wave + drift;
      const high = Math.max(open,close) + .25 + rand()*1.05; const low = Math.min(open,close) - .25 - rand()*1.05;
      const volume = 22 + rand()*70 + Math.abs(close-open)*18;
      const period=TIMEFRAMES[tf].minutes*60000;list.push({open,high,low,close,volume,stamp:i,time:new Date(Math.floor(Date.now()/period)*period-(count-1-i)*period).toISOString()}); price = close;
    }
    // Anchor the synthetic series in a familiar XAUUSD price range.
    const offset = 2384.62 - list.at(-1).close;
    for (const c of list) { c.open+=offset;c.high+=offset;c.low+=offset;c.close+=offset; }
    return list;
  }
  function findZones() {
    const cs=state.candles,pivots=[];if(!cs.length)return;const current=cs.at(-1).close;
    for(let i=3;i<cs.length-3;i++){
      let hi=true,lo=true;
      for(let j=i-2;j<=i+2;j++)if(j!==i){if(cs[j].high>=cs[i].high)hi=false;if(cs[j].low<=cs[i].low)lo=false;}
      if(hi)pivots.push({p:cs[i].high,type:'sell',index:i});if(lo)pivots.push({p:cs[i].low,type:'buy',index:i});
    }
    const make=(type)=>{
      const preferred=pivots.filter(p=>p.type===type&&(type==='buy'?p.p<=current:p.p>=current));
      const other=pivots.filter(p=>p.type===type&&(type==='buy'?p.p>current:p.p<current));
      const filtered=[...preferred,...other].sort((a,b)=>Math.abs(a.p-current)-Math.abs(b.p-current));
      const groups=[];
      const threshold=Math.max(1.5,(Math.max(...cs.map(c=>c.high))-Math.min(...cs.map(c=>c.low)))*.006);
      for(const p of filtered){let g=groups.find(x=>Math.abs(x.mid-p.p)<threshold);if(!g){g={items:[],mid:p.p};groups.push(g);}g.items.push(p);g.mid=g.items.reduce((s,x)=>s+x.p,0)/g.items.length;}
      // Add swing extremes from separate sections when the chart has too few confirmed pivots.
      const chunkSize=Math.max(8,Math.ceil(cs.length/8));
      for(let start=0;start<cs.length;start+=chunkSize){const slice=cs.slice(start,start+chunkSize);if(!slice.length)continue;let index=0,value=type==='buy'?Infinity:-Infinity;slice.forEach((c,i)=>{const candidate=type==='buy'?c.low:c.high;if(type==='buy'?candidate<value:candidate>value){value=candidate;index=start+i;}});if(!groups.some(g=>Math.abs(g.mid-value)<threshold))groups.push({items:[{p:value,index}],mid:value});}
      const directional=groups.filter(g=>type==='buy'?g.mid<=current:g.mid>=current);
      const available=(directional.length>=2?directional:groups).sort((a,b)=>Math.abs(a.mid-current)-Math.abs(b.mid-current)).slice(0,2);
      return available.map((g,i)=>{
        const center=g.mid; const height=Math.max(2.2,Math.min(3.4,g.items.length*.62));
        return {id:`${type}-${i}`,type,low:center-height/2,high:center+height/2,mid:center,touches:g.items.length,index:g.items[0].index,auto:true};
      }).sort((a,b)=>type==='buy'?b.mid-a.mid:a.mid-b.mid);
    };
    const manual=state.zones.filter(z=>!z.auto);
    state.zones=[...make('buy'),...make('sell'),...manual];
    document.getElementById('buyCount').textContent=`${String(state.zones.filter(z=>z.type==='buy').length).padStart(2,'0')} kawasan`;
    document.getElementById('sellCount').textContent=`${String(state.zones.filter(z=>z.type==='sell').length).padStart(2,'0')} kawasan`;
    updateSide();
  }
  function aggregateCandles(candles,seconds){const buckets=[];for(const candle of candles){const slot=Math.floor(new Date(candle.time).getTime()/1000/seconds)*seconds;let bucket=buckets.at(-1);if(!bucket||bucket.slot!==slot){bucket={slot,open:candle.open,high:candle.high,low:candle.low,close:candle.close,volume:candle.volume,time:new Date(slot*1000).toISOString()};buckets.push(bucket);}else{bucket.high=Math.max(bucket.high,candle.high);bucket.low=Math.min(bucket.low,candle.low);bucket.close=candle.close;bucket.volume+=candle.volume;}}return buckets;}
  function updateSide(){
    for(const type of ['buy','sell']){
      const list=document.getElementById(type+'Zones');
      list.innerHTML=state.zones.filter(z=>z.type===type).map((z,i)=>{
        const near=state.candles.at(-1).close,dist=Math.abs(near-z.mid);
        const name=z.auto?`${type==='buy'?'Demand / Support':'Supply / Resistance'} ${String(i+1).padStart(2,'0')}`:`Lukisan ${type==='buy'?'BUY':'SELL'}`;
        return `<article class="zone-card ${type}" data-zone="${z.id}"><div class="zone-top"><span class="zone-name">${name}</span><span class="zone-distance">${dist<.15?'SEDANG DIUJI':`${dist.toFixed(2)} USD`}</span></div><div class="zone-values"><b>${fmt(z.low)} — ${fmt(z.high)}</b><span>${type==='buy'?'BUY':'SELL'}</span></div><div class="zone-meta"><span>${z.auto?'Kekuatan':'Manual'}</span><b>${z.auto?`${z.touches} sentuhan`:'Lukisan anda'}</b></div></article>`;
      }).join('') || `<div class="zone-card ${type}"><div class="zone-top"><span class="zone-name">Tiada zon ${type==='buy'?'BUY':'SELL'} berhampiran</span></div><div class="zone-meta">Lukis kotak zon untuk menambah.</div></div>`;
    }
    document.querySelectorAll('.zone-card[data-zone]').forEach(el=>el.addEventListener('click',()=>{state.selected=el.dataset.zone;render();document.querySelectorAll('.zone-card').forEach(e=>e.classList.toggle('focused',e===el));}));
    const c=state.candles, last=c.at(-1), first=c[0], hi=Math.max(...c.map(x=>x.high)),lo=Math.min(...c.map(x=>x.low));
    const delta=last.close-first.open,pct=delta/first.open*100; document.getElementById('priceChange').innerHTML=`${delta>=0?'+':''}${delta.toFixed(2)} <span>(${pct>=0?'+':''}${pct.toFixed(2)}%)</span>`;
    document.getElementById('priceChange').style.color=delta>=0?'var(--green)':'var(--red)';document.getElementById('lastPrice').textContent=fmt(last.close);
    document.getElementById('high24').textContent=fmt(hi);document.getElementById('low24').textContent=fmt(lo);document.getElementById('dailyRange').innerHTML=`${(hi-lo).toFixed(2)} <small>USD</small>`;
    document.getElementById('trendLabel').textContent=delta>=0?'BULLISH':'BEARISH';document.getElementById('trendLabel').style.color=delta>=0?'#54c99e':'#eb8185';
    const nearSell=state.zones.find(z=>z.type==='sell'),nearBuy=state.zones.find(z=>z.type==='buy');
    document.getElementById('insightText').textContent=delta>=0?`Momentum menaik. Rintangan terdekat pada ${nearSell?fmt(nearSell.low)+'–'+fmt(nearSell.high):'belum dikenal pasti'}; tunggu pengesahan harga.`:`Tekanan jualan meningkat. Support terdekat pada ${nearBuy?fmt(nearBuy.low)+'–'+fmt(nearBuy.high):'belum dikenal pasti'}; pantau reaksi harga.`;
    document.getElementById('watermarkTf').textContent=state.tf;
  }
  function dims(){const r=stage.getBoundingClientRect();state.dpr=window.devicePixelRatio||1;canvas.width=Math.round(r.width*state.dpr);canvas.height=Math.round(r.height*state.dpr);ctx.setTransform(state.dpr,0,0,state.dpr,0,0);return {w:r.width,h:r.height};}
  function render(){
    const {w,h}=dims(),p=state.pad, plotW=w-p.left-p.right,plotH=h-p.top-p.bottom, volH=38,priceH=plotH-volH-9,cs=state.candles;
    if(!cs.length)return;
    let min=Math.min(...cs.map(c=>c.low)),max=Math.max(...cs.map(c=>c.high));for(const z of [...state.zones,...state.drawings.filter(d=>d.kind==='zone')]){min=Math.min(min,z.low);max=Math.max(max,z.high);}const margin=(max-min)*.07;min-=margin;max+=margin;state.min=min;state.max=max;
    const y=v=>p.top+(max-v)/(max-min)*priceH, x=i=>p.left+(i+.5)*plotW/cs.length;
    ctx.clearRect(0,0,w,h);ctx.fillStyle='#0a1017';ctx.fillRect(0,0,w,h);
    // Plot grid and price scale.
    ctx.font='10px "DM Mono"';ctx.textAlign='left';ctx.textBaseline='middle';
    for(let i=0;i<=6;i++){let yy=p.top+priceH*i/6, value=max-(max-min)*i/6;ctx.strokeStyle='#1a2632';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(p.left,Math.round(yy)+.5);ctx.lineTo(w-p.right+3,Math.round(yy)+.5);ctx.stroke();ctx.fillStyle='#8794a2';ctx.fillText(fmt(value),w-p.right+12,yy);}
    ctx.strokeStyle='#1e2a36';ctx.beginPath();ctx.moveTo(w-p.right+.5,p.top);ctx.lineTo(w-p.right+.5,p.top+priceH);ctx.stroke();
    // Time ticks.
    ctx.textAlign='center';ctx.textBaseline='top';const tickCount=6;for(let i=0;i<=tickCount;i++){const idx=Math.min(cs.length-1,Math.floor(i*(cs.length-1)/tickCount)),xx=x(idx);ctx.fillStyle='#788696';ctx.fillText(timeLabel(idx),xx,p.top+priceH+volH+13);}
    // Automatic and manual colored zone bands.
    for(const z of [...state.zones,...state.drawings.filter(d=>d.kind==='zone')]){
      const top=y(z.high),bottom=y(z.low),color=z.type==='buy'?'66,201,157':'235,116,121';ctx.fillStyle=`rgba(${color},${state.selected===z.id ? .29 : .22})`;ctx.fillRect(p.left,top,plotW,Math.max(4,bottom-top));ctx.strokeStyle=`rgba(${color},.92)`;ctx.lineWidth=1.25;ctx.beginPath();ctx.moveTo(p.left,top);ctx.lineTo(w-p.right,top);ctx.moveTo(p.left,bottom);ctx.lineTo(w-p.right,bottom);ctx.stroke();ctx.lineWidth=1;
      const zoneMid=(top+bottom)/2;ctx.fillStyle=`rgba(${color},.24)`;ctx.fillRect(p.left+8,zoneMid-8,116,16);ctx.fillStyle=`rgb(${color})`;ctx.font='8px "DM Mono"';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(z.type==='buy'?'DEMAND / SUPPORT':'SUPPLY / RESISTANCE',p.left+66,zoneMid);
      ctx.fillStyle=`rgba(${color},.34)`;ctx.fillRect(w-p.right+4,top,58,Math.max(16,bottom-top));ctx.font='8px "DM Mono"';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(z.type==='buy'?'D/S BUY':'S/R SELL',w-p.right+33,zoneMid);
    }
    // User horizontal lines.
    for(const d of state.drawings.filter(d=>d.kind==='horizontal')){const yy=y(d.price);ctx.strokeStyle=d.type==='buy'?'#48c799':'#ed797d';ctx.setLineDash([5,4]);ctx.beginPath();ctx.moveTo(p.left,yy);ctx.lineTo(w-p.right,yy);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle=d.type==='buy'?'#48c799':'#ed797d';ctx.fillText(fmt(d.price),w-p.right+32,yy-9);}
    // Volume bars.
    const maxVol=Math.max(...cs.map(c=>c.volume)),barW=Math.max(2,plotW/cs.length*.58);cs.forEach((c,i)=>{const xx=x(i),bh=c.volume/maxVol*volH;ctx.fillStyle=c.close>=c.open?'rgba(67,188,146,.24)':'rgba(222,103,109,.24)';ctx.fillRect(xx-barW/2,p.top+priceH+volH-bh,barW,bh);});
    // Candlesticks.
    cs.forEach((c,i)=>{const xx=x(i),up=c.close>=c.open,col=up?'#42c99b':'#e8767b',bodyTop=y(Math.max(c.open,c.close)),bodyBottom=y(Math.min(c.open,c.close));ctx.strokeStyle=col;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(Math.round(xx)+.5,y(c.high));ctx.lineTo(Math.round(xx)+.5,y(c.low));ctx.stroke();ctx.fillStyle=col;ctx.fillRect(xx-barW/2,bodyTop,barW,Math.max(1.3,bodyBottom-bodyTop));});
    // Latest price marker and right scale tag.
    const last=cs.at(-1),ly=y(last.close);ctx.strokeStyle=last.close>=last.open?'#42c99b':'#e8767b';ctx.setLineDash([3,4]);ctx.beginPath();ctx.moveTo(p.left,ly);ctx.lineTo(w-p.right,ly);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle=last.close>=last.open?'#2a9e79':'#bc595f';ctx.fillRect(w-p.right+4,ly-9,59,18);ctx.fillStyle='#f4fbf8';ctx.font='10px "DM Mono"';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(fmt(last.close),w-p.right+33,ly);
    // Crosshair follows pointer.
    if(state.hover&&!state.drag){ctx.strokeStyle='rgba(190,202,213,.42)';ctx.setLineDash([3,4]);ctx.beginPath();ctx.moveTo(state.hover.x,p.top);ctx.lineTo(state.hover.x,p.top+priceH);ctx.moveTo(p.left,state.hover.y);ctx.lineTo(w-p.right,state.hover.y);ctx.stroke();ctx.setLineDash([]);}
    const latest=cs.at(-1),prior=cs.at(-2);document.getElementById('ohlcText').innerHTML=`O ${fmt(latest.open)} <b>H ${fmt(latest.high)}</b> <i>L ${fmt(latest.low)}</i> C ${fmt(latest.close)}`;
  }
  function timeLabel(i){const candle=state.candles[i];if(candle?.time){const d=new Date(candle.time);if(state.tf==='D1')return `${String(d.getUTCDate()).padStart(2,'0')}/${String(d.getUTCMonth()+1).padStart(2,'0')}`;return `${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`;}const minute=i*TIMEFRAMES[state.tf].minutes;return state.tf==='D1'?`D-${state.candles.length-i}`:`${String(Math.floor(minute/60)%24).padStart(2,'0')}:${String(minute%60).padStart(2,'0')}`;}
  function point(e){const r=canvas.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top};}
  function priceAt(py){const {h}=stage.getBoundingClientRect(),p=state.pad,priceH=h-p.top-p.bottom-47;return state.max-(py-p.top)/priceH*(state.max-state.min);}
  function setTool(t){state.tool=t;document.querySelectorAll('.tool-btn').forEach(b=>b.classList.toggle('active',b.dataset.tool===t));document.getElementById('drawingType').classList.toggle('visible',t==='zone');hint.classList.toggle('visible',t!=='cursor');hint.textContent=t==='horizontal'?'KLIK PADA CARTA UNTUK MELETAKKAN GARISAN':'SERET UNTUK MELUKIS KOTAK ZON BUY / SELL';canvas.style.cursor=t==='cursor'?'crosshair':t==='horizontal'?'row-resize':'crosshair';}
  canvas.addEventListener('pointerdown',e=>{const pt=point(e);if(state.tool==='horizontal'){state.drawings.push({id:`line-${Date.now()}`,kind:'horizontal',price:priceAt(pt.y),type:state.kind});render();return;}if(state.tool==='zone'){state.drag={start:pt,current:pt};canvas.setPointerCapture(e.pointerId);render();}});
  canvas.addEventListener('pointermove',e=>{const pt=point(e);if(state.drag){state.drag.current=pt;render();const a=state.drag.start,b=pt;ctx.fillStyle=state.kind==='buy'?'rgba(66,201,155,.2)':'rgba(235,116,121,.2)';ctx.fillRect(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.abs(a.x-b.x),Math.abs(a.y-b.y));return;}state.hover=pt;const rect=canvas.getBoundingClientRect(),idx=Math.max(0,Math.min(state.candles.length-1,Math.floor((pt.x-state.pad.left)/(rect.width-state.pad.left-state.pad.right)*state.candles.length))),c=state.candles[idx];if(c){tooltip.innerHTML=`<strong>${state.tf} · ${timeLabel(idx)}</strong><br>O ${fmt(c.open)} &nbsp; H ${fmt(c.high)}<br>L ${fmt(c.low)} &nbsp; C ${fmt(c.close)}`;tooltip.style.display='block';tooltip.style.left=Math.min(pt.x+12,rect.width-150)+'px';tooltip.style.top=Math.max(8,pt.y-60)+'px';}render();});
  canvas.addEventListener('pointerup',e=>{if(!state.drag)return;const {start,current}=state.drag;state.drag=null;const p1=priceAt(start.y),p2=priceAt(current.y);if(Math.abs(current.y-start.y)>5&&Math.abs(current.x-start.x)>8){const id=`manual-${Date.now()}`;state.zones.push({id,type:state.kind,low:Math.min(p1,p2),high:Math.max(p1,p2),mid:(p1+p2)/2,auto:false});updateSide();}render();});
  canvas.addEventListener('pointerleave',()=>{if(!state.drag){state.hover=null;tooltip.style.display='none';render();}});
  document.querySelectorAll('.tf-btn').forEach(b=>b.addEventListener('click',async()=>{state.tf=b.dataset.tf;document.querySelectorAll('.tf-btn').forEach(x=>x.classList.toggle('active',x===b));if(state.provider==='twelve')await loadLiveHistory();else if(state.provider==='pepperstone'){await loadPublicHistory(false);startPepperstoneBridge();}else await loadPublicHistory();}));
  document.querySelectorAll('.tool-btn').forEach(b=>b.addEventListener('click',()=>setTool(b.dataset.tool)));
  document.querySelectorAll('.type-option').forEach(b=>b.addEventListener('click',()=>{state.kind=b.dataset.kind;document.querySelectorAll('.type-option').forEach(x=>x.classList.toggle('selected',x===b));}));
  document.getElementById('clearDrawings').addEventListener('click',()=>{state.drawings=[];state.zones=state.zones.filter(z=>z.auto);updateSide();render();});
  document.getElementById('resetView').addEventListener('click',()=>{state.selected=null;setTool('cursor');render();});
  document.getElementById('refreshZones').addEventListener('click',()=>{findZones();render();});
  document.querySelectorAll('.range-tabs button').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('.range-tabs button').forEach(x=>x.classList.toggle('active',x===b));}));
  window.addEventListener('resize',render);
  const modal=document.getElementById('settingsModal'),keyInput=document.getElementById('apiKeyInput'),connectionError=document.getElementById('connectionError');
  const bridgeInput=document.getElementById('bridgeUrlInput');bridgeInput.value=state.bridgeUrl;
  function openSettings(){keyInput.value=state.apiKey;bridgeInput.value=state.bridgeUrl;connectionError.textContent='';modal.classList.add('open');modal.setAttribute('aria-hidden','false');setTimeout(()=>bridgeInput.focus(),30);}
  function closeSettings(){modal.classList.remove('open');modal.setAttribute('aria-hidden','true');}
  function setConnection(text,mode){document.getElementById('connectionStatus').textContent=text;document.getElementById('footerConnection').textContent=text;const dot=document.getElementById('connectionDot');dot.classList.toggle('offline',mode==='error');dot.classList.toggle('live-dot',mode==='live');const liveData=mode!=='error'&&(mode==='live'||state.live);const providerName=state.provider==='public'?'<a href="https://xaus.com/api/" target="_blank" rel="noreferrer">XAUS.COM</a>':state.provider==='pepperstone'?'PEPPERSTONE MT5':'TWELVE DATA';document.getElementById('priceLabel').textContent=liveData?(state.provider==='pepperstone'?'HARGA PEPPERSTONE · LIVE':'HARGA LIVE XAU/USD'):mode==='pending'?'MEMUAT XAU/USD':'DATA LIVE TERPUTUS';document.getElementById('dataSource').innerHTML=liveData?`${providerName} <i></i> ${mode==='live'?'TICK LIVE':'SEJARAH PASARAN'}`:mode==='pending'?'MENYAMBUNG SUMBER LIVE…':'DATA TIDAK TERSEDIA';}
  function dataErrorMessage(message){if(/apikey|api key|trial|permission|symbol|not authorized|unauthorized/i.test(message))return 'API key ini tiada akses untuk simbol XAU/USD atau tidak sah. Semak kunci dan kelayakan pelan Twelve Data.';return message;}
  async function loadPublicHistory(resetProvider=true){
    if(resetProvider)state.provider='public';state.live=false;clearInterval(state.publicTimer);setConnection('MEMUAT CARTA XAU/USD…','pending');
    const config=TIMEFRAMES[state.tf];const url=new URL('https://xaus.com/api/v1/chart');url.search=new URLSearchParams({symbol:'xau',interval:config.chartInterval,range:config.chartRange}).toString();
    try{
      const response=await fetch(url);const payload=await response.json();if(!response.ok||!Array.isArray(payload.points))throw new Error(payload.error||`Permintaan carta gagal (${response.status}).`);
      let candles=payload.points.map(p=>({open:+p.o,high:+p.h,low:+p.l,close:+p.c,volume:+p.v||0,time:new Date((+p.t<1e12?+p.t*1000:+p.t)).toISOString()})).filter(c=>[c.open,c.high,c.low,c.close].every(Number.isFinite)).sort((a,b)=>new Date(a.time)-new Date(b.time));
      if(config.aggregate)candles=aggregateCandles(candles,config.seconds);if(!candles.length)throw new Error('Sumber awam tidak memulangkan candle XAU/USD.');candles=candles.slice(-180);
      state.candles=candles;state.live=true;findZones();render();if(state.provider==='public'){await pollPublicSpot();state.publicTimer=setInterval(pollPublicSpot,60000);}
    }catch(error){state.live=false;setConnection('DATA LIVE TIDAK TERSEDIA','error');connectionError.textContent=`Suapan awam gagal: ${error.message||'semak sambungan internet.'}`;}
  }
  async function pollPublicSpot(){
    if(state.provider!=='public')return;
    try{const response=await fetch('https://xaus.com/api/v1/spot?compact=1');const data=await response.json();if(!response.ok||!Number.isFinite(+data.spot_usd_oz)||data.data_state?.status==='unavailable')throw new Error(data.error||'Harga spot tidak tersedia.');
      const time=data.price_as_of||data.updated_at||new Date().toISOString(),stamp=Date.parse(time)/1000,age=Number.isFinite(stamp)?Math.max(0,Date.now()/1000-stamp):0;
      if(age<300)applyLivePrice(+data.spot_usd_oz,Number.isFinite(stamp)?stamp:Date.now()/1000);
      state.live=true;setConnection(data.stale||data.data_state?.status==='stale'||age>=120?'HARGA TERTUNDA':'LIVE XAU/USD · KEMAS KINI 60S',data.stale||age>=120?'error':'live');
    }catch(error){setConnection('SUAPAN XAU/USD TERGANGGU','error');connectionError.textContent=error.message||'Tidak dapat mengemas kini harga spot.';}
  }
  function startPepperstoneBridge(){
    clearInterval(state.bridgeTimer);if(!state.bridgeUrl){setConnection('URL BRIDGE BELUM DIISI','error');return;}
    const endpoint=state.bridgeUrl.replace(/\/+$/,'')+'/quote';state.provider='pepperstone';state.live=false;state.lastBridgeTick=0;
    const poll=async()=>{try{const r=await fetch(endpoint,{cache:'no-store'});if(!r.ok)throw new Error(`Relay memberi status ${r.status}.`);const q=await r.json();const stamp=Number(q.time_msc)||Number(q.time)*1000;if(!Number.isFinite(+q.bid)||!Number.isFinite(+q.ask)||!stamp)throw new Error('Tiada tick Pepperstone diterima.');const age=Date.now()-stamp;if(age>10000){state.live=false;setConnection('TICK MT5 TERHENTI','error');return;}if(stamp>state.lastBridgeTick){state.lastBridgeTick=stamp;const bid=+q.bid,ask=+q.ask,mid=(bid+ask)/2;applyLivePrice(mid,stamp/1000);document.getElementById('priceLabel').textContent='HARGA PEPPERSTONE · LIVE';document.getElementById('dataSource').innerHTML=`PEPPERSTONE MT5 <i></i> TICK LIVE · BID ${fmt(bid)} / ASK ${fmt(ask)}`;}state.live=true;setConnection('PEPPERSTONE MT5 · TICK LIVE','live');}catch(error){state.live=false;setConnection('PEPPERSTONE MT5 TIDAK BERSAMBUNG','error');connectionError.textContent=`${error.message} Pastikan Worker aktif dan EA MT5 sedang berjalan.`;}};
    poll();state.bridgeTimer=setInterval(poll,1000);
  }
  async function loadLiveHistory(){
    if(!state.apiKey)return;clearInterval(state.publicTimer);setConnection('MEMUAT DATA…','pending');
    const interval=TIMEFRAMES[state.tf].interval;
    const url=new URL('https://api.twelvedata.com/time_series');url.search=new URLSearchParams({symbol:'XAU/USD',interval,outputsize:state.tf==='M3'?'360':'120',timezone:'UTC',apikey:state.apiKey,format:'JSON'}).toString();
    try{
      const response=await fetch(url);const payload=await response.json();
      if(!response.ok||payload.status==='error'||!Array.isArray(payload.values))throw new Error(payload.message||`Permintaan data gagal (${response.status}).`);
      let candles=payload.values.map(v=>{const date=String(v.datetime||v.time).replace(' ','T');const time=date.endsWith('Z')?date:/^\d{4}-\d\d-\d\d$/.test(date)?`${date}T00:00:00Z`:`${date}Z`;return {open:+v.open,high:+v.high,low:+v.low,close:+v.close,volume:+v.volume||0,time};}).filter(c=>[c.open,c.high,c.low,c.close].every(Number.isFinite)).reverse();
      if(TIMEFRAMES[state.tf].aggregate)candles=aggregateCandles(candles,TIMEFRAMES[state.tf].seconds);
      if(!candles.length)throw new Error('Pembekal tidak memulangkan data candlestick.');
      state.candles=candles;state.live=true;findZones();render();setConnection('MENYAMBUNG…','pending');connectSocket();
    }catch(error){state.live=false;setConnection('DATA TIDAK TERSEDIA','error');connectionError.textContent=dataErrorMessage(error.message||'Tidak dapat mengambil data. Semak sambungan internet dan API key.');}
  }
  function connectSocket(){
    if(!state.apiKey)return;clearTimeout(state.reconnectTimer);clearInterval(state.heartbeatTimer);if(state.socket){state.socket.onclose=null;state.socket.close();}
    const socket=new WebSocket(`wss://ws.twelvedata.com/v1/quotes/price?apikey=${encodeURIComponent(state.apiKey)}`);state.socket=socket;
    socket.onopen=()=>{socket.send(JSON.stringify({action:'subscribe',params:{symbols:'XAU/USD'}}));setConnection('MENUNGGU HARGA…','pending');state.heartbeatTimer=setInterval(()=>{if(socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify({action:'heartbeat'}));},10000);};
    socket.onmessage=event=>{let data;try{data=JSON.parse(event.data);}catch{return;}if(data.event==='price'&&Number.isFinite(+data.price)){applyLivePrice(+data.price,Number(data.timestamp)||Date.now()/1000);setConnection('LIVE XAU/USD','live');}else if(data.status==='error'||data.event==='error'){connectionError.textContent=data.message||data.code||'Suapan live ditolak oleh pembekal.';setConnection('SUAPAN DITOLAK','error');}};
    socket.onerror=()=>{setConnection('SAMBUNGAN TERGANGGU','error');};
    socket.onclose=()=>{clearInterval(state.heartbeatTimer);if(state.live&&state.apiKey){setConnection('MENYAMBUNG SEMULA…','pending');state.reconnectTimer=setTimeout(connectSocket,5000);}};
  }
  function applyLivePrice(price,unixTime){
    const duration=TIMEFRAMES[state.tf].seconds,slot=Math.floor(unixTime/duration)*duration,last=state.candles.at(-1);
    if(!last)return;const lastSlot=last.time?Math.floor(new Date(last.time).getTime()/1000/duration)*duration:slot;
    if(slot>lastSlot){state.candles.push({open:last.close,high:price,low:price,close:price,volume:0,time:new Date(slot*1000).toISOString()});if(state.candles.length>150)state.candles.shift();findZones();}
    else{last.high=Math.max(last.high,price);last.low=Math.min(last.low,price);last.close=price;}
    render();updateSide();
  }
  document.querySelector('.topbar-right .icon-button').addEventListener('click',openSettings);
  document.getElementById('closeSettings').addEventListener('click',closeSettings);
  modal.addEventListener('click',e=>{if(e.target===modal)closeSettings();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')closeSettings();});
  document.getElementById('toggleKey').addEventListener('click',e=>{const showing=keyInput.type==='text';keyInput.type=showing?'password':'text';e.currentTarget.textContent=showing?'PAPAR':'SEMBUNYI';});
  document.getElementById('connectFeed').addEventListener('click',async()=>{const key=keyInput.value.trim();if(!key){connectionError.textContent='Masukkan API key Twelve Data dahulu.';return;}clearInterval(state.bridgeTimer);connectionError.textContent='';state.apiKey=key;state.provider='twelve';try{localStorage.setItem('aurum.twelvedata.key',key);localStorage.setItem('aurum.provider','twelve');}catch{}await loadLiveHistory();if(state.live)closeSettings();});
  document.getElementById('connectPepperstone').addEventListener('click',async()=>{const url=bridgeInput.value.trim().replace(/\/+$/,'');if(!/^https:\/\//i.test(url)){connectionError.textContent='Masukkan URL HTTPS Worker Cloudflare yang sudah diterbitkan.';return;}state.bridgeUrl=url;try{localStorage.setItem('aurum.pepperstone.worker',url);localStorage.setItem('aurum.provider','pepperstone');}catch{}clearInterval(state.publicTimer);clearTimeout(state.reconnectTimer);clearInterval(state.heartbeatTimer);if(state.socket){state.socket.onclose=null;state.socket.close();state.socket=null;}connectionError.textContent='';state.provider='pepperstone';await loadPublicHistory(false);startPepperstoneBridge();if(state.live)closeSettings();});
  document.getElementById('publicFeed').addEventListener('click',async()=>{state.provider='public';try{localStorage.setItem('aurum.provider','public');}catch{}state.live=false;clearInterval(state.bridgeTimer);clearTimeout(state.reconnectTimer);clearInterval(state.heartbeatTimer);if(state.socket){state.socket.onclose=null;state.socket.close();state.socket=null;}connectionError.textContent='';await loadPublicHistory();if(state.live)closeSettings();});
  function clock(){document.getElementById('marketClock').textContent=new Date().toISOString().slice(11,19)+' UTC';}
  state.candles=generate(state.tf);findZones();render();clock();setInterval(clock,1000);const savedProvider=localStorage.getItem('aurum.provider');if(savedProvider==='pepperstone'&&state.bridgeUrl){state.provider='pepperstone';loadPublicHistory(false).then(startPepperstoneBridge);}else if(savedProvider==='twelve'&&state.apiKey){state.provider='twelve';keyInput.value=state.apiKey;loadLiveHistory();}else loadPublicHistory();
})();
