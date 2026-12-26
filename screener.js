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
return{arah,nilai,hi,low,r0,c,p,e20,e50,e200,rsi:r,vx,tren,os,bo,skor:tren+os+bo,sl:p-d*1.5*atr,tp:p+d*2*atr}}
async function get(u){const r=await fetch(u,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw new Error('HTTP '+r.status+' '+new URL(u).host);return r.json()}
async function daftar(){
try{const u='https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=';
return[...await get(u+1),...await get(u+2)]}catch{
const d=await get('https://api.coinpaprika.com/v1/tickers?limit=500');
return d.map(c=>({symbol:c.symbol.toLowerCase(),current_price:c.quotes.USD.price,total_volume:c.quotes.USD.volume_24h}))}}
const n=x=>+x.toPrecision(5);
function alasan(r){const b=r.arah==='BUY',a=[],vs=r.vx>=2?20:r.vx>=1.3?10:0;
if(b?r.p>r.e20:r.p<r.e20)a.push(`Harga ${b?'di atas':'di bawah'} EMA20 (+10)`);
if(b?r.e20>r.e50:r.e20<r.e50)a.push(`EMA20 ${b?'di atas':'di bawah'} EMA50 (+15)`);
if(b?r.e50>r.e200:r.e50<r.e200)a.push(`EMA50 ${b?'di atas':'di bawah'} EMA200 (+15)`);
if(b?(r.rsi>=45&&r.rsi<=68)||(r.r0<35&&r.rsi>r.r0):(r.rsi<=55&&r.rsi>=32)||(r.r0>65&&r.rsi<r.r0))a.push(`RSI ${r.rsi.toFixed(0)} mendukung arah ${r.arah} (+15)`);
if(b?r.p>r.hi:r.p<r.low)a.push(b?'Tembus harga tertinggi 20 candle (+25)':'Jebol harga terendah 20 candle (+25)');
if(vs)a.push(`Volume ${r.vx.toFixed(1)}x rata-rata (+${vs})`);
const w=[];if(!b&&r.rsi<35)w.push('RSI sudah oversold, rawan memantul');if(b&&r.rsi>68)w.push('RSI tinggi, rawan koreksi');if(!vs)w.push('volume belum mendukung');
return a.map(x=>'• '+x).join('\n')+(w.length?'\nPerhatian: '+w.join('; '):'')}
function seri(c,p){const k=2/(p+1);let e=c.slice(0,p).reduce((x,y)=>x+y)/p;return c.map((v,i)=>i<p-1?null:i===p-1?e:(e+=k*(v-e)))}
async function grafik(r){const N=80,akhir=a=>a.slice(-N).map(x=>x==null?null:+x.toPrecision(6));
const garis=(label,data,warna,putus)=>({label,data,borderColor:warna,borderWidth:2,pointRadius:0,fill:false,...(putus&&{borderDash:[6,4]})});
const chart={type:'line',data:{labels:Array(N).fill(''),datasets:[garis('Harga',akhir(r.c),'#111'),garis('EMA20',akhir(seri(r.c,20)),'#2563eb'),garis('EMA50',akhir(seri(r.c,50)),'#f59e0b'),garis('EMA200',akhir(seri(r.c,200)),'#8b5cf6'),garis('SL',Array(N).fill(n(r.sl)),'#dc2626',1),garis('TP',Array(N).fill(n(r.tp)),'#16a34a',1)]},options:{title:{display:true,text:`${r.sym}/USDT ${TF} - ${r.arah} ${r.nilai}`}}};
const res=await fetch('https://quickchart.io/chart',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chart,width:800,height:450,backgroundColor:'white',format:'png'}),signal:AbortSignal.timeout(20000)});
if(!res.ok)throw new Error('grafik HTTP '+res.status);return res.arrayBuffer()}
async function kirimSinyal(r){
const teks=`${r.arah} ${r.sym} (${TF}) skor ${r.nilai}\nHarga ${n(r.p)} | SL ${n(r.sl)} | TP ${n(r.tp)}\n\n${alasan(r)}\n\nChart: https://www.tradingview.com/chart/?symbol=BINANCE:${r.sym}USDT\nBukan saran keuangan.`;
try{const f=new FormData();f.append('chat_id',process.env.TG_CHAT_ID);f.append('caption',teks);f.append('photo',new Blob([await grafik(r)],{type:'image/png'}),r.sym+'.png');
const res=await fetch(`https://api.telegram.org/bot${process.env.TG_TOKEN}/sendPhoto`,{method:'POST',body:f});if(!res.ok)throw new Error('sendPhoto HTTP '+res.status)}
catch(e){console.log(r.sym+': '+e.message+', dikirim sebagai teks');await kirim(teks)}}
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
for(const r of baru){await kirimSinyal(r);lama[r.sym+r.arah]=now}
if(!baru.length){const jam=new Date().toLocaleTimeString('id-ID',{timeZone:'Asia/Makassar',hour:'2-digit',minute:'2-digit'}),lolos=rows.filter(r=>r.nilai>=MIN_SKOR).length;
await kirim(`✅ Scan ${jam} WITA: ${rows.length} coin dipindai. `+(lolos?`Belum ada sinyal baru (${lolos} coin lolos sudah dikirim sebelumnya).`:'Belum ada yang sesuai parameter.'))}
fs.writeFileSync('kirim.json',JSON.stringify(lama));console.log('Sinyal terkirim: '+baru.length);
})().catch(e=>{console.error(e.message);process.exit(1)});
