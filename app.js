const API='https://biquote.io/api';
const $=id=>document.getElementById(id);
const state={pair:'EURUSD',tf:'5m',bars:[],trendBars:[],quote:null,signal:'WAIT',tradePlan:null,lastAlertKey:'',notify:false,priceTimer:null,barTimer:null,installPrompt:null};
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
]);state.bars=(entry.bars||[]).slice().sort((a,b)=>Date.parse(a.openTime)-Date.parse(b.openTime));const trendFetched=(trend.bars||[]).slice();const openTrend=trendFetched.filter(b=>b.isOpen);const closedHistory=mergeClosedBars(state.pair,trendTf,trendFetched);state.trendBars=[...closedHistory,...openTrend].sort((a,b)=>Date.parse(a.openTime)-Date.parse(b.openTime));evaluateSignal();renderChart()}
function ema(values,period){if(values.length<period)return null;let sum=0;for(let i=0;i<period;i++)sum+=values[i];let v=sum/period;const k=2/(period+1);for(let i=period;i<values.length;i++)v=values[i]*k+v*(1-k);return v}
function rsi(values,period=14){if(values.length<period+1)return null;let gain=0,loss=0;for(let i=1;i<=period;i++){let d=values[i]-values[i-1];gain+=Math.max(d,0);loss+=Math.max(-d,0)}let ag=gain/period,al=loss/period;for(let i=period+1;i<values.length;i++){let d=values[i]-values[i-1];ag=(ag*(period-1)+Math.max(d,0))/period;al=(al*(period-1)+Math.max(-d,0))/period}return al===0?100:100-100/(1+ag/al)}
function rsiSeries(values,period=14){let out=Array(values.length).fill(null);if(values.length<period+1)return out;let g=0,l=0;for(let i=1;i<=period;i++){let d=values[i]-values[i-1];g+=Math.max(d,0);l+=Math.max(-d,0)}g/=period;l/=period;out[period]=l===0?100:100-100/(1+g/l);for(let i=period+1;i<values.length;i++){let d=values[i]-values[i-1];g=(g*(period-1)+Math.max(d,0))/period;l=(l*(period-1)+Math.max(-d,0))/period;out[i]=l===0?100:100-100/(1+g/l)}return out}
function macdState(values){const fast=ema(values,12),slow=ema(values,26);if(fast===null||slow===null)return null;const macdLine=values.map((_,i)=>{const a=ema(values.slice(0,i+1),12),b=ema(values.slice(0,i+1),26);return a===null||b===null?null:a-b}).filter(x=>x!==null);const signal=ema(macdLine,9);return signal===null?null:{main:macdLine.at(-1),signal,bull:macdLine.at(-1)>signal}}
function atr(bars,period=14){if(bars.length<period+1)return null;let trs=[];for(let i=1;i<bars.length;i++){let b=bars[i],p=bars[i-1];trs.push(Math.max(b.high-b.low,Math.abs(b.high-p.close),Math.abs(b.low-p.close)))}let v=trs.slice(0,period).reduce((a,b)=>a+b,0)/period;for(let i=period;i<trs.length;i++)v=(v*(period-1)+trs[i])/period;return v}
function evaluateSignal(){
 state.tradePlan=null;
 const closed=state.bars.filter(b=>!b.isOpen);const allTrend=state.trendBars;
 const reason=$('reason');let sig='WAIT',why='Waiting for enough closed candles.',trend='—',rv=null,ms=null,av=null;
 const closes=closed.map(b=>Number(b.close));
 const last=closed.at(-1);
 // Match the original MQL5 timing: use only an M15 candle that had closed
 // by the close of the latest analysed entry candle.
 const entryMs=tfMillis(state.tf),trendTf=higherTfFor(state.tf),trendMs=tfMillis(trendTf);
 $('trendLabel').textContent=`TREND (${trendTf.toUpperCase()})`;$('historyLabel').textContent=`${trendTf.toUpperCase()} EMA200 HISTORY`;
 const entryCloseMs=last?Date.parse(last.openTime)+entryMs:0;
 const tclosed=allTrend.filter(b=>!b.isOpen&&Date.parse(b.openTime)+trendMs<=entryCloseMs);
 const tclose=tclosed.map(b=>Number(b.close));
 const historyCount=tclose.length;
 $('trendHistory').textContent=`${Math.min(historyCount,200)}/200`;
 if(historyCount<200){
  const remaining=200-historyCount;
  why=`Collecting original EMA200 history: ${historyCount}/200 closed M15 candles. Keep PipPulse open and online to collect approximately ${remaining} more M15 candles. Signals remain safely paused.`;
 }else if(closed.length<30){why='Waiting for at least 30 closed entry candles.'}
 else{
  const fast=ema(tclose,50),slow=ema(tclose,200);trend=fast>slow?'UP':fast<slow?'DOWN':'FLAT';
  const rs=rsiSeries(closes,14);rv=rs.at(-1);const prev=rs.at(-2);ms=macdState(closes);av=atr(closed,14);
  if(rv===null||prev===null||!ms||av===null)why='Waiting for indicator warm-up.'
  else{
   const up=prev<=50&&rv>50,down=prev>=50&&rv<50;
   if(up&&trend==='UP'){sig=ms.bull?'STRONG BUY':'BUY';why=ms.bull?'M15 trend, RSI cross and MACD agree.':'M15 trend and RSI cross agree.'}
   else if(down&&trend==='DOWN'){sig=!ms.bull?'STRONG SELL':'SELL';why=!ms.bull?'M15 trend, RSI cross and MACD agree.':'M15 trend and RSI cross agree.'}
   else why=trend==='UP'?'Waiting for RSI to cross above 50 on a closed candle.':trend==='DOWN'?'Waiting for RSI to cross below 50 on a closed candle.':'No clear M15 EMA trend.';
   const q=state.quote;if(q&&Number(q.spread)>0&&av>0&&Number(q.spread)>av*.25){sig='WAIT';why='Spread exceeds 25% of entry ATR; signal blocked.'}
   if(q&&(q.stale||Number(q.quoteAgeSeconds)>300)){sig='WAIT';why='Price feed is stale; signal blocked.'}
   if(sig!=='WAIT'&&last){
    const isBuy=sig.includes('BUY'),entry=Number(last.close),risk=av;
    state.tradePlan={side:isBuy?'BUY':'SELL',strength:sig.startsWith('STRONG')?'STRONG':'STANDARD',entry,sl:isBuy?entry-risk:entry+risk,tp1:isBuy?entry+risk:entry-risk,tp2:isBuy?entry+2*risk:entry-2*risk,tp3:isBuy?entry+3*risk:entry-3*risk,candleTime:last.openTime};
   }
  }
 }
 $('signal').textContent=sig;$('signal').className='signalName '+(sig.includes('BUY')?'buy':sig.includes('SELL')?'sell':'wait');
 $('trend').textContent=trend;$('rsi').textContent=rv===null?'—':rv.toFixed(1);$('macd').textContent=ms?(ms.bull?'BULLISH':'BEARISH'):'—';$('atr').textContent=av===null?'—':av.toFixed(state.pair==='XAUUSD'?2:5);reason.textContent=why;
 $('signalTime').textContent=last?`Last closed candle\n${fmtTime(last.openTime)}`:'No closed candle';
 if(sig!=='WAIT'&&sig!==state.signal){const key=`${state.pair}-${state.tf}-${last?.openTime}-${sig}`;if(key!==state.lastAlertKey){state.lastAlertKey=key;if(state.notify&&Notification.permission==='granted')new Notification(`PipPulse ${sig}`,{body:`${state.pair} · ${state.tf.toUpperCase()} · ${why}`})}}
 state.signal=sig;
}
function renderChart(){
 const c=$('chart'),ctx=c.getContext('2d'),w=c.clientWidth,h=c.clientHeight,dpr=window.devicePixelRatio||1;c.width=w*dpr;c.height=h*dpr;ctx.scale(dpr,dpr);ctx.clearRect(0,0,w,h);
 const bars=state.bars.slice(-65);if(!bars.length){ctx.fillStyle='#9aabc2';ctx.fillText('No candle data available',16,30);return}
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
$('pair').addEventListener('change',e=>{state.pair=e.target.value;state.lastAlertKey='';refreshAll()});
$('timeframes').addEventListener('click',e=>{const b=e.target.closest('button[data-tf]');if(!b)return;state.tf=b.dataset.tf;document.querySelectorAll('#timeframes button').forEach(x=>x.classList.toggle('active',x===b));refreshAll()});
$('refresh').addEventListener('click',refreshAll);
$('notify').addEventListener('click',async()=>{if(!('Notification'in window)){toast('This browser does not support notifications.');return}const p=await Notification.requestPermission();state.notify=p==='granted';$('notifyStatus').textContent=state.notify?'Notifications enabled while this app is active.':'Notification permission not granted.';toast($('notifyStatus').textContent)});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();state.installPrompt=e;$('install').hidden=false});
$('install').addEventListener('click',async()=>{if(state.installPrompt){state.installPrompt.prompt();await state.installPrompt.userChoice;state.installPrompt=null}else toast('In Chrome, use menu ⋮ → Add to Home screen.')});
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
refreshAll();loadCalendar();state.priceTimer=setInterval(loadQuote,15000);state.barTimer=setInterval(loadBars,60000);window.addEventListener('resize',renderChart);
