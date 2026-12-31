const API='https://biquote.io/api';
const $=id=>document.getElementById(id);
const state={pair:'EURUSD',tf:'5m',bars:[],trendBars:[],quote:null,signal:'WAIT',tradePlan:null,lastAlertKey:'',notify:false,priceTimer:null,barTimer:null,installPrompt:null,chartOffset:0,dragStart:null};
const TREND_CACHE_PREFIX='pippulse_m15_closed_v1_';
function readTrendCache(pair,tf){try{const v=JSON.parse(localStorage.getItem(TREND_CACHE_PREFIX+pair+'_'+tf)||'[]');return Array.isArray(v)?v:[]}catch{return []}}
function mergeClosedBars(pair,tf,fetched){const map=new Map();for(const b of readTrendCache(pair,tf))if(b&&b.openTime&&!b.isOpen)map.set(b.openTime,b);for(const b of fetched||[])if(b&&b.openTime&&!b.isOpen)map.set(b.openTime,b);const merged=[...map.values()].sort((a,b)=>Date.parse(a.openTime)-Date.parse(b.openTime)).slice(-1200);try{localStorage.setItem(TREND_CACHE_PREFIX+pair+'_'+tf,JSON.stringify(merged))}catch(e){console.warn('PipPulse: could not persist higher-timeframe history',e)}return merged;}
function higherTfFor(entryTf){return entryTf==='1m'||entryTf==='5m'?'15m':entryTf==='15m'?'30m':'1h';}
function tfMillis(tf){return tf==='1m'?60000:tf==='5m'?300000:tf==='15m'?900000:tf==='30m'?1800000:3600000;}
const pairNames={EURUSD:'EURUSD',GBPUSD:'GBPUSD',USDJPY:'USDJPY',XAUUSD:'XAUUSD'};
function toast(s){const t=$('toast');t.textContent=s;t.style.display='block';clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.style.display='none',3200)}
async function getJSON(url){const r=await fetch(url,{cache:'no-store'});if(!r.ok)throw new Error(`Feed returned ${r.status}`);return r.json()}
function fmtPrice(n){if(!Number.isFinite(n))return '—';return n.toFixed(state.pair==='USDJPY'?3:state.pair==='XAUUSD'?2:5)}
function fmtTime(t){return new Date(t).toLocaleString([], {month:'short',day:'2-digit',hour:'2-digit',minute:'2-digit'})}
async function loadQuote(){try{const q=await getJSON(`${API}/${state.pair}?allowStale=true`);state.quote=q;$('price').textContent=fmtPrice(Number(q.mid));const age=Number(q.quoteAgeSeconds??0);$('priceMeta').textContent=(q.marketState==='closed'?'Market closed · last quote':q.stale?'Stale quote':`Bid ${fmtPrice(Number(q.bid))} · Ask ${fmtPrice(Number(q.ask))}`);$('feedAge').textContent=age<60?`${age}s old`:`${Math.round(age/60)}m old`;$('connection').innerHTML=`<span class="dot" style="background:${q.stale?'#ffc857':'#35d49a'}"></span>${q.stale?'Stale':'Feed connected'}`;return q}catch(e){$('connection').innerHTML='<span class="dot" style="background:#ff6b78"></span>Feed offline';$('priceMeta').textContent=e.message;throw e}}
async function loadBars(){const trendTf=higherTfFor(state.tf);const [entry,trend]=await Promise.all([
 getJSON(`${API}/${state.pair}/ohlc?interval=${state.tf}&limit=300`),
 getJSON(`${API}/${state.pair}/ohlc?interval=${trendTf}&limit=1000`)
]);state.bars=(entry.bars||[]).slice().sort((a,b)=>Date.parse(a.openTime)-Date.parse(b.openTime));state.chartOffset=Math.min(state.chartOffset,Math.max(0,state.bars.length-20));const trendFetched=(trend.bars||[]).slice();const openTrend=trendFetched.filter(b=>b.isOpen);const closedHistory=mergeClosedBars(state.pair,trendTf,trendFetched);state.trendBars=[...closedHistory,...openTrend].sort((a,b)=>Date.parse(a.openTime)-Date.parse(b.openTime));evaluateSignal();renderChart()}
function ema(values,period){if(values.length<period)return null;let sum=0;for(let i=0;i<period;i++)sum+=values[i];let v=sum/period;const k=2/(period+1);for(let i=period;i<values.length;i++)v=values[i]*k+v*(1-k);return v}
function rsi(values,period=14){if(values.length<period+1)return null;let gain=0,loss=0;for(let i=1;i<=period;i++){let d=values[i]-values[i-1];gain+=Math.max(d,0);loss+=Math.max(-d,0)}let ag=gain/period,al=loss/period;for(let i=period+1;i<values.length;i++){let d=values[i]-values[i-1];ag=(ag*(period-1)+Math.max(d,0))/period;al=(al*(period-1)+Math.max(-d,0))/period}return al===0?100:100-100/(1+ag/al)}
function rsiSeries(values,period=14){let out=Array(values.length).fill(null);if(values.length<period+1)return out;let g=0,l=0;for(let i=1;i<=period;i++){let d=values[i]-values[i-1];g+=Math.max(d,0);l+=Math.max(-d,0)}g/=period;l/=period;out[period]=l===0?100:100-100/(1+g/l);for(let i=period+1;i<values.length;i++){let d=values[i]-values[i-1];g=(g*(period-1)+Math.max(d,0))/period;l=(l*(period-1)+Math.max(-d,0))/period;out[i]=l===0?100:100-100/(1+g/l)}return out}
function macdState(values){const fast=ema(values,12),slow=ema(values,26);if(fast===null||slow===null)return null;const macdLine=values.map((_,i)=>{const a=ema(values.slice(0,i+1),12),b=ema(values.slice(0,i+1),26);return a===null||b===null?null:a-b}).filter(x=>x!==null);const signal=ema(macdLine,9);return signal===null?null:{main:macdLine.at(-1),signal,bull:macdLine.at(-1)>signal}}
function atr(bars,period=14){if(bars.length<period+1)return null;let trs=[];for(let i=1;i<bars.length;i++){let b=bars[i],p=bars[i-1];trs.push(Math.max(b.high-b.low,Math.abs(b.high-p.close),Math.abs(b.low-p.close)))}let v=trs.slice(0,period).reduce((a,b)=>a+b,0)/period;for(let i=period;i<trs.length;i++)v=(v*(period-1)+trs[i])/period;return v}
function evaluateSignal(){
 state.tradePlan=null;
 const closed=state.bars.filter(b=>!b.isOpen),allTrend=state.trendBars;
 let sig='WAIT',why='Waiting for enough closed candles.',trend='—',rv=null,ms=null,av=null;
 const closes=closed.map(b=>Number(b.close)),last=closed.at(-1),prevBar=closed.at(-2);
 const trendTf=higherTfFor(state.tf),trendMs=tfMillis(trendTf),entryMs=tfMillis(state.tf);
 $('trendLabel').textContent=`TREND (${trendTf.toUpperCase()})`;$('historyLabel').textContent=`${trendTf.toUpperCase()} EMA200 HISTORY`;
 const entryCloseMs=last?Date.parse(last.openTime)+entryMs:0;
 const tclosed=allTrend.filter(b=>!b.isOpen&&Date.parse(b.openTime)+trendMs<=entryCloseMs);
 const tclose=tclosed.map(b=>Number(b.close)),historyCount=tclose.length;
 $('trendHistory').textContent=`${Math.min(historyCount,200)}/200`;
 if(historyCount<200){why=`Collecting ${trendTf.toUpperCase()} trend history: ${historyCount}/200 closed candles. Keep PipPulse open and online; signals stay paused until EMA200 is valid.`}
 else if(closed.length<60){why='Collecting entry candles: at least 60 closed candles are required for scalping indicators.'}
 else{
  const trendFast=ema(tclose,50),trendSlow=ema(tclose,200);trend=trendFast>trendSlow?'UP':trendFast<trendSlow?'DOWN':'FLAT';
  const localFast=ema(closes,20),localSlow=ema(closes,50),rs=rsiSeries(closes,14);rv=rs.at(-1);ms=macdState(closes);av=atr(closed,14);
  if(rv===null||!ms||av===null||localFast===null||localSlow===null||!prevBar)why='Waiting for scalping indicator warm-up.';
  else{
   // Balanced scalping: higher-timeframe EMA trend + local EMA alignment + RSI momentum + MACD + closed-candle breakout.
   const buy=trend==='UP'&&localFast>localSlow&&rv>=52&&ms.bull&&Number(last.close)>Number(prevBar.high);
   const sell=trend==='DOWN'&&localFast<localSlow&&rv<=48&&!ms.bull&&Number(last.close)<Number(prevBar.low);
   if(buy){sig=(rv>=58&&Number(last.close)>Number(prevBar.high)+av*.15)?'STRONG BUY':'BUY';why='Balanced scalp BUY: higher-timeframe uptrend, M1/M5 EMA alignment, RSI momentum, MACD and closed-candle breakout agree.'}
   else if(sell){sig=(rv<=42&&Number(last.close)<Number(prevBar.low)-av*.15)?'STRONG SELL':'SELL';why='Balanced scalp SELL: higher-timeframe downtrend, M1/M5 EMA alignment, RSI momentum, MACD and closed-candle breakdown agree.'}
   else if(trend==='FLAT')why='WAIT: higher-timeframe trend is flat; avoid scalping against unclear direction.';
   else why=`WAIT: looking for ${trend==='UP'?'BUY':'SELL'} momentum and a closed-candle breakout with EMA, RSI and MACD confirmation.`;
   const q=state.quote;
   if(q&&Number(q.spread)>0&&av>0&&Number(q.spread)>av*.20){sig='WAIT';why='WAIT: spread is above 20% of entry ATR; scalp setup blocked.'}
   if(q&&(q.stale||Number(q.quoteAgeSeconds)>120)){sig='WAIT';why='WAIT: price feed is stale; scalp setup blocked.'}
   if(sig!=='WAIT'&&last){
    const isBuy=sig.includes('BUY'),entry=Number(last.close),risk=av*1.2;
    state.tradePlan={side:isBuy?'BUY':'SELL',strength:sig.startsWith('STRONG')?'STRONG':'STANDARD',entry,sl:isBuy?entry-risk:entry+risk,tp1:isBuy?entry+risk:entry-risk,tp2:isBuy?entry+risk*1.5:entry-risk*1.5,tp3:isBuy?entry+risk*2:entry-risk*2,risk,candleTime:last.openTime,rr:[1,1.5,2]};
   }
  }
 }
 $('signal').textContent=sig;$('signal').className='signalName '+(sig.includes('BUY')?'buy':sig.includes('SELL')?'sell':'wait');
 $('trend').textContent=trend;$('rsi').textContent=rv===null?'—':rv.toFixed(1);$('macd').textContent=ms?(ms.bull?'BULLISH':'BEARISH'):'—';$('atr').textContent=av===null?'—':av.toFixed(state.pair==='XAUUSD'?2:5);$('reason').textContent=why;
 $('signalTime').textContent=last?`Last closed candle\n${fmtTime(last.openTime)}`:'No closed candle';
 const plan=state.tradePlan,planBox=$('tradePlan');
 if(plan){planBox.hidden=false;$('planSide').textContent=`${plan.strength} ${plan.side}`;$('planEntry').textContent=fmtPrice(plan.entry);$('planSL').textContent=fmtPrice(plan.sl);$('planTP1').textContent=fmtPrice(plan.tp1);$('planTP2').textContent=fmtPrice(plan.tp2);$('planTP3').textContent=fmtPrice(plan.tp3);$('planNote').textContent=`Based on the latest closed ${state.tf.toUpperCase()} candle. Confirm spread and price at FBS before considering a manual trade.`}
 else{planBox.hidden=false;$('planSide').textContent='NO ACTIVE SETUP';$('planEntry').textContent='—';$('planSL').textContent='—';$('planTP1').textContent='—';$('planTP2').textContent='—';$('planTP3').textContent='—';$('planNote').textContent='No valid entry right now. WAIT is intentional; no entry or targets are invented.'}
 if(sig!=='WAIT'&&sig!==state.signal){const key=`${state.pair}-${state.tf}-${last?.openTime}-${sig}`;if(key!==state.lastAlertKey){state.lastAlertKey=key;if(state.notify&&Notification.permission==='granted')new Notification(`PipPulse ${sig}`,{body:`${state.pair} · ${state.tf.toUpperCase()} · Entry ${fmtPrice(state.tradePlan.entry)} · TP1 ${fmtPrice(state.tradePlan.tp1)}`})}}
 state.signal=sig;
}
function renderChart(){
 const c=$('chart'),ctx=c.getContext('2d'),w=c.clientWidth,h=c.clientHeight,dpr=window.devicePixelRatio||1;c.width=w*dpr;c.height=h*dpr;ctx.scale(dpr,dpr);ctx.clearRect(0,0,w,h);
 const end=Math.max(0,state.bars.length-state.chartOffset),start=Math.max(0,end-65),bars=state.bars.slice(start,end);$('chartRange').textContent=bars.length?`${fmtTime(bars[0].openTime)} — ${fmtTime(bars.at(-1).openTime)} · ${state.chartOffset?`${state.chartOffset} newer candles to right`: 'Latest candles'}`:'No candles';if(!bars.length){ctx.fillStyle='#9aabc2';ctx.fillText('No candle data available',16,30);return}
 const plan=state.tradePlan,levels=plan?[plan.entry,plan.sl,plan.tp1,plan.tp2,plan.tp3]:[];
 const hi=Math.max(...bars.map(b=>Number(b.high)),...levels),lo=Math.min(...bars.map(b=>Number(b.low)),...levels),pad=(hi-lo)*.10||.0001,min=lo-pad,max=hi+pad,plotH=h-24,plotW=w-64;
 const y=v=>12+(max-v)/(max-min)*plotH;ctx.font='10px system-ui';ctx.strokeStyle='#223149';ctx.fillStyle='#8fa2bc';ctx.lineWidth=1;
 for(let i=0;i<5;i++){let yy=12+i*plotH/4;ctx.beginPath();ctx.moveTo(0,yy);ctx.lineTo(plotW,yy);ctx.stroke();let val=max-(max-min)*i/4;ctx.fillText(val.toFixed(state.pair==='USDJPY'?3:state.pair==='XAUUSD'?2:5),plotW+5,yy+3)}
 const step=plotW/bars.length,cw=Math.max(2,step*.56);bars.forEach((b,i)=>{let x=i*step+step/2,o=y(+b.open),cl=y(+b.close),hh=y(+b.high),ll=y(+b.low),up=+b.close>=+b.open;ctx.strokeStyle=up?'#35d49a':'#ff6b78';ctx.fillStyle=ctx.strokeStyle;ctx.beginPath();ctx.moveTo(x,hh);ctx.lineTo(x,ll);ctx.stroke();ctx.fillRect(x-cw/2,Math.min(o,cl),cw,Math.max(1,Math.abs(cl-o)))});
 const cs=bars.map(b=>+b.close),line=[];for(let i=0;i<cs.length;i++)line.push(ema(cs.slice(0,i+1),50));ctx.strokeStyle='#69a9ff';ctx.lineWidth=1.4;ctx.beginPath();let started=false;line.forEach((v,i)=>{if(v===null)return;let x=i*step+step/2,yy=y(v);if(!started){ctx.moveTo(x,yy);started=true}else ctx.lineTo(x,yy)});ctx.stroke();
 if(plan){
  const defs=[['ENTRY',plan.entry,'#e6edf7'],['SL',plan.sl,'#ff6b78'],['TP1',plan.tp1,'#35d49a'],['TP2',plan.tp2,'#35d49a'],['TP3',plan.tp3,'#35d49a']];
  ctx.save();ctx.setLineDash([5,4]);ctx.lineWidth=1;
  defs.forEach(([label,value,color])=>{const yy=y(value);ctx.strokeStyle=color;ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(0,yy);ctx.lineTo(plotW,yy);ctx.stroke();ctx.setLineDash([]);ctx.fillText(`${label} ${fmtPrice(value)}`,plotW+4,Math.max(10,Math.min(h-4,yy-3)));ctx.setLineDash([5,4])});ctx.restore();
  const idx=bars.findIndex(b=>b.openTime===plan.candleTime),x=(Math.max(0,idx)*step)+step/2,yy=y(plan.side==='BUY'?Number(bars[Math.max(0,idx)].low):Number(bars[Math.max(0,idx)].high));
  ctx.save();ctx.fillStyle=plan.side==='BUY'?'#35d49a':'#ff6b78';ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=2;ctx.beginPath();if(plan.side==='BUY'){ctx.moveTo(x,yy+15);ctx.lineTo(x-7,yy+27);ctx.lineTo(x+7,yy+27)}else{ctx.moveTo(x,yy-15);ctx.lineTo(x-7,yy-27);ctx.lineTo(x+7,yy-27)}ctx.closePath();ctx.fill();ctx.font='bold 10px system-ui';ctx.fillText(plan.strength==='STRONG'?`STRONG ${plan.side}`:plan.side,Math.max(2,Math.min(plotW-70,x-28)),plan.side==='BUY'?yy+39:yy-31);ctx.restore();
 }
}
async function loadCalendar(){try{const events=await getJSON(`${API}/calendar/upcoming?limit=100&countries=US,EU,GB,JP&importance=high`);const filtered=events.filter(e=>/CPI|consumer price|inflation|nonfarm|payroll|employment|interest rate|rate decision|FOMC|federal funds|GDP/i.test(e.name||''));$('events').innerHTML=filtered.slice(0,8).map(e=>`<div class="event"><div><strong>${esc(e.name)}</strong><small>${esc(e.countryCode||'')} · ${fmtTime(e.time)} · ${esc(e.timeMode||'')}</small></div><div class="impact">${esc((e.importance||'HIGH').toUpperCase())}</div></div>`).join('')||'<div class="notice">No matching high-impact events returned in the current calendar window.</div>'}catch(e){$('events').innerHTML=`<div class="notice">Calendar unavailable: ${esc(e.message)}</div>`}}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
async function refreshAll(){try{await loadQuote();await loadBars()}catch(e){$('reason').textContent=`Data connection issue: ${e.message}. Try refreshing.`}}
$('pair').addEventListener('change',e=>{state.pair=e.target.value;state.chartOffset=0;state.lastAlertKey='';refreshAll()});
$('timeframes').addEventListener('click',e=>{const b=e.target.closest('button[data-tf]');if(!b)return;state.chartOffset=0;state.tf=b.dataset.tf;document.querySelectorAll('#timeframes button').forEach(x=>x.classList.toggle('active',x===b));refreshAll()});
$('refresh').addEventListener('click',refreshAll);


const chart=$('chart');
let drag=null;
chart.style.touchAction='pan-y';
chart.style.userSelect='none';

chart.addEventListener('pointerdown',e=>{
  if(e.pointerType==='mouse'&&e.button!==0)return;
  drag={id:e.pointerId,lastX:e.clientX,carry:0};
  chart.setPointerCapture(e.pointerId);
});

chart.addEventListener('pointermove',e=>{
  if(!drag||e.pointerId!==drag.id)return;
  drag.carry-=e.clientX-drag.lastX;
  drag.lastX=e.clientX;

  const step=Math.max(4,chart.clientWidth/65);
  const shift=Math.trunc(drag.carry/step);

  if(shift!==0){
    state.chartOffset=Math.max(0,Math.min(
      Math.max(0,state.bars.length-20),
      state.chartOffset+shift
    ));
    drag.carry-=shift*step;
    renderChart();
  }
});

chart.addEventListener('pointerup',()=>{drag=null});
chart.addEventListener('pointercancel',()=>{drag=null});
chart.style.touchAction='pan-y';
chart.style.userSelect='none';

chart.addEventListener('pointerdown',e=>{
  if(e.pointerType==='mouse'&&e.button!==0)return;
  drag={id:e.pointerId,lastX:e.clientX,carry:0};
  chart.setPointerCapture(e.pointerId);
});

chart.addEventListener('pointermove',e=>{
  if(!drag||e.pointerId!==drag.id)return;
  drag.carry-=e.clientX-drag.lastX;
  drag.lastX=e.clientX;

  const step=Math.max(4,chart.clientWidth/65);
  const shift=Math.trunc(drag.carry/step);

  if(shift!==0){
    state.chartOffset=Math.max(
      0,
      Math.min(Math.max(0,state.bars.length-20),
      state.chartOffset+shift)
    );
    drag.carry-=shift*step;
    renderChart();
  }
});

chart.addEventListener('pointerup',()=>{drag=null});
chart.addEventListener('pointercancel',()=>{drag=null});('click',async()=>{if(!('Notification'in window)){toast('This browser does not support notifications.');return}const p=await Notification.requestPermission();state.notify=p==='granted';$('notifyStatus').textContent=state.notify?'Notifications enabled while this app is active.':'Notification permission not granted.';toast($('notifyStatus').textContent)});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();state.installPrompt=e;$('install').hidden=false});
$('install').addEventListener('click',async()=>{if(state.installPrompt){state.installPrompt.prompt();await state.installPrompt.userChoice;state.installPrompt=null}else toast('In Chrome, use menu ⋮ → Add to Home screen.')});
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
refreshAll();loadCalendar();state.priceTimer=setInterval(loadQuote,15000);state.barTimer=setInterval(loadBars,60000);window.addEventListener('resize',renderChart);
