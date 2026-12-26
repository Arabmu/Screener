// Screener crypto untuk server (Node 20+). Rahasia dibaca dari TG_TOKEN dan TG_CHAT_ID.
const fs=require('fs');
const TF='15m',MIN_VOL=1e7,MIN_SKOR=80,JEDA=4*36e5;
const BN='https://data-api.binance.vision/api/v3/';
const STABLE=new Set('usdt usdc dai fdusd tusd usde usds pyusd usdd usd1 busd frax gusd eurc eur rlusd usdg usdf xaut paxg wbtc weth steth wsteth weeth wbeth'.split(' '));
function ema(a,n){let k=2/(n+1),e=a.slice(0,n).reduce((x,y)=>x+y)/n;for(let i=n;i<a.length;i++)e+=k*(a[i]-e);return e}
function rsi(c,n=14){let g=0,l=0;for(let i=1;i<c.length;i++){const d=c[i]-c[i-1],u=Math.max(d,0),v=Math.max(-d,0);if(i<=n){g+=u/n;l+=v/n}else{g=(g*(n-1)+u)/n;l=(l*(n-1)+v)/n}}return l?100-100/(1+g/l):g?100:50}
function teknikal(k){k=k.slice(0,-1);if(k.length<210)return null;
const c=k.map(x=>+x[4]),h=k.map(x=>+x[2]),lo=k.map(x=>+x[3]),v=k.map(x=>+x[5]),p=c.at(-1);
const e20=ema(c,20),e50=ema(c,50),e200=ema(c,200),r=rsi(c),avg=v.slice(-21,-1).reduce((a,b)=>a+b)/20,vx=avg?v.at(-1)/avg:0;
let atr=0;for(let i=k.length-14;i<k.length;i++)atr+=Math.max(h[i]-lo[i],Math.abs(h[i]-c[i-1]),Math.abs(lo[i]-c[i-1]))/14;
const tren=p>e20&&e20>e50&&e50>e200,os=r<35,bo=p>Math.max(...h.slice(-21,-1))&&vx>=2;
const hi=Math.max(...h.slice(-21,-1)),low=Math.min(...lo.slice(-21,-1)),r0=rsi(c.slice(0,-1)),vs=vx>=2?20:vx>=1.3?10:0;
const beli=(p>e20?10:0)+(e20>e50?15:0)+(e50>e200?15:0)+((r>=45&&r<=68)||(r0<35&&r>r0)?15:0)+(p>hi?25:0)+vs;
const jual=(p<e20?10:0)+(e20<e50?15:0)+(e50<e200?15:0)+((r<=55&&r>=32)||(r0>65&&r<r0)?15:0)+(p<low?25:0)+vs;
const arah=beli>=jual?'BUY':'SELL',nilai=Math.max(beli,jual),d=arah=='BUY'?1:-1;
return{arah,nilai,p,e20,e50,e200,rsi:r,vx,tren,os,bo,skor:tren+os+bo,sl:p-d*1.5*atr,tp:p+d*2*atr}}
async function get(u){const r=await fetch(u,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw new Error('HTTP '+r.status+' '+new URL(u).host);return r.json()}
async function daftar(){
try{const u='https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=';
return[...await get(u+1),...await get(u+2)]}catch{
const d=await get('https://api.coinpaprika.com/v1/tickers?limit=500');
return d.map(c=>({symbol:c.symbol.toLowerCase(),current_price:c.quotes.USD.price,total_volume:c.quotes.USD.volume_24h}))}}
async function kirim(text){const t=process.env.TG_TOKEN,chat_id=process.env.TG_CHAT_ID;
const r=await fetch(`https://api.telegram.org/bot${t}/sendMessage`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id,text})});
if(!r.ok)throw new Error('Telegram HTTP '+r.status)}
(async()=>{
if(!process.env.TG_TOKEN||!process.env.TG_CHAT_ID)throw new Error('TG_TOKEN / TG_CHAT_ID belum diisi');
if(process.env.TES==='true')await kirim('Tes: screener di server sudah tersambung.');
const coins=await daftar(),tick=new Map((await get(BN+'ticker/24hr')).map(t=>[t.symbol,t]));
const list=coins.filter(c=>{const t=tick.get(c.symbol.toUpperCase()+'USDT');return t&&!STABLE.has(c.symbol)&&c.total_volume>=MIN_VOL&&+t.count>0&&Math.abs(+t.lastPrice/c.current_price-1)<.1});
const rows=[];let i=0,gagal=0;
await Promise.all(Array.from({length:6},async()=>{while(i<list.length){const s=list[i++].symbol.toUpperCase();
try{const t=teknikal(await get(`${BN}klines?symbol=${s}USDT&interval=${TF}&limit=300`));if(t)rows.push({...t,sym:s})}catch{gagal++}}}));
console.log(`Dipindai ${rows.length}, gagal ${gagal}`);
if(!rows.length)throw new Error('Tidak ada data yang berhasil dipindai');
let lama={};try{lama=JSON.parse(fs.readFileSync('kirim.json'))}catch{}
const now=Date.now(),baru=rows.filter(r=>r.nilai>=MIN_SKOR&&!(now-lama[r.sym+r.arah]<JEDA)).sort((a,b)=>b.nilai-a.nilai||b.vx-a.vx).slice(0,5);
if(baru.length){const n=x=>+x.toPrecision(5);
await kirim('Sinyal screener ('+TF+')\n\n'+baru.map(r=>`${r.arah} ${r.sym} skor ${r.nilai}\nHarga ${n(r.p)} | SL ${n(r.sl)} | TP ${n(r.tp)}`).join('\n\n')+'\n\nBukan saran keuangan. Cek chart dulu.');
for(const r of baru)lama[r.sym+r.arah]=now}
fs.writeFileSync('kirim.json',JSON.stringify(lama));console.log('Sinyal terkirim: '+baru.length);
})().catch(e=>{console.error(e.message);process.exit(1)});
