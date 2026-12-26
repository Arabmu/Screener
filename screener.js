// Screener channel trendline: trend & garis dari H4, sentuhan di M15, konfirmasi di M5.
// Rahasia dibaca dari TG_TOKEN dan TG_CHAT_ID.
const fs=require('fs');

// ===== PARAMETER (silakan diubah) =====
const TF_KONF='5m';          // timeframe konfirmasi: '5m' atau '15m'
const HANYA_SEARAH=false;    // true = uptrend hanya BUY, downtrend hanya SELL
const PIVOT=3;               // swing = tertinggi/terendah dari 3 candle H4 kiri-kanan
const LIHAT=120;             // trendline dicari dalam 120 candle H4 terakhir (+-20 hari)
const TOL=0.3;               // toleransi sentuh garis, dalam ATR M15
const MIN_RR=1.5;            // minimal jarak TP2 dibanding jarak SL
const LAPOR_KOSONG=false;    // true = kirim laporan tiap scan walau tanpa sinyal
const MIN_VOL=1e7,JEDA=4*36e5;
const BN='https://data-api.binance.vision/api/v3/';
const STABLE=new Set('usdt usdc dai fdusd tusd usde usds pyusd usdd usd1 busd frax gusd eurc eur rlusd usdg usdf xaut paxg wbtc weth steth wsteth weeth wbeth'.split(' '));
const olah=k=>k.slice(0,-1).map(x=>({t:+x[0],o:+x[1],h:+x[2],l:+x[3],c:+x[4]}));
// balik harga, sehingga downtrend/SELL bisa dihitung dengan rumus uptrend/BUY
const balik=a=>a.map(x=>({t:x.t,o:-x.o,h:-x.l,l:-x.h,c:-x.c}));
function atr(a,n=14){let s=0;for(let i=a.length-n;i<a.length;i++)s+=Math.max(a[i].h-a[i].l,Math.abs(a[i].h-a[i-1].c),Math.abs(a[i].l-a[i-1].c));return s/n}
function swing(a,key,tanda){const out=[];for(let i=PIVOT;i<a.length-PIVOT;i++){let ok=true;for(let j=i-PIVOT;j<=i+PIVOT;j++)if(j<i?tanda*a[j][key]>=tanda*a[i][key]:j>i&&tanda*a[j][key]>tanda*a[i][key]){ok=false;break}if(ok)out.push(i)}return out}
const nilai=(g,t)=>g.y+g.m*(t-g.t);

// Uptrend = higher high dan higher low. Garis bawah lewat swing low, garis atas sejajar.
function channelNaik(a){
  const hi=swing(a,'h',1),lo=swing(a,'l',-1);
  if(hi.length<2||lo.length<2)return null;
  if(!(a[hi.at(-1)].h>a[hi.at(-2)].h&&a[lo.at(-1)].l>a[lo.at(-2)].l))return null;
  const A=atr(a),b=lo.at(-1);let best=null;
  for(const i of lo){
    if(i<a.length-LIHAT||b-i<10)continue;
    const g={t:a[i].t,y:a[i].l,m:(a[b].l-a[i].l)/(a[b].t-a[i].t)};
    if(g.m<=0||a.slice(i).some(x=>x.c<nilai(g,x.t)-0.25*A))continue;
    const sentuh=lo.filter(j=>j>=i&&Math.abs(a[j].l-nilai(g,a[j].t))<=0.35*A).length;
    if(!best||sentuh>best.sentuh)best={...g,sentuh,i};
  }
  if(!best)return null;
  const lebar=Math.max(...a.slice(best.i).map(x=>x.h-nilai(best,x.t)));
  if(lebar<1.5*A)return null;
  return{bawah:best,atas:{t:best.t,y:best.y+lebar,m:best.m},sentuh:best.sentuh}
}
function channel(h4){
  const naik=channelNaik(h4);if(naik)return{...naik,trend:'UPTREND'};
  const t=channelNaik(balik(h4));if(!t)return null;
  const neg=g=>({t:g.t,y:-g.y,m:-g.m});
  return{bawah:neg(t.atas),atas:neg(t.bawah),sentuh:t.sentuh,trend:'DOWNTREND'}
}

// BUY saat menyentuh garis bawah, SELL saat menyentuh garis atas.
function entry(ch,m15,konf){
  for(const arah of ['BUY','SELL']){
    if(HANYA_SEARAH&&arah!==(ch.trend==='UPTREND'?'BUY':'SELL'))continue;
    const s=arah==='BUY'?1:-1;
    const f=s>0?m15:balik(m15),k=s>0?konf:balik(konf);
    const dekat=t=>s*nilai(s>0?ch.bawah:ch.atas,t),jauh=t=>s*nilai(s>0?ch.atas:ch.bawah,t);
    const A=atr(f),tol=TOL*A;
    // 1) sentuhan: salah satu dari 3 candle M15 terakhir
    const sentuh=f.slice(-3).find(x=>x.l<=dekat(x.t)+tol&&x.c>=dekat(x.t)-tol);
    if(!sentuh)continue;
    // garis tidak boleh sudah jebol
    if(f.slice(-3).some(x=>x.c<dekat(x.t)-tol))continue;
    // 2) konfirmasi: candle searah menembus high sebelumnya, atau pin bar penolakan
    let pola=null;
    for(let i=k.length-3;i<k.length;i++){
      const x=k[i],p=k[i-1];if(x.t<sentuh.t||x.c<=x.o)continue;
      const badan=x.c-x.o,range=x.h-x.l,ekor=x.o-x.l;
      if(x.c>p.h)pola='candle menembus '+(s>0?'high':'low')+' sebelumnya';
      else if(ekor>=2*badan&&x.c>=x.h-range/3)pola='pin bar penolakan';
    }
    if(!pola)continue;
    const last=k.at(-1),p=last.c,garis=dekat(last.t);
    if(p<garis-tol||p-garis>1.5*A)continue;   // jebol, atau sudah terlalu jauh dari garis
    const sl=Math.min(...f.slice(-3).map(x=>x.l),garis)-0.5*A;
    const tp2=jauh(last.t),tp1=(garis+tp2)/2,rr=(tp2-p)/(p-sl);
    if(!(rr>=MIN_RR))continue;
    return{arah,pola,rr,p:s*p,sl:s*sl,tp1:s*tp1,tp2:s*tp2}
  }
  return null
}
async function get(u){const r=await fetch(u,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw new Error('HTTP '+r.status+' '+new URL(u).host);return r.json()}
async function daftar(){
try{const u='https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=';
return[...await get(u+1),...await get(u+2)]}catch{
const d=await get('https://api.coinpaprika.com/v1/tickers?limit=500');
return d.map(c=>({symbol:c.symbol.toLowerCase(),current_price:c.quotes.USD.price,total_volume:c.quotes.USD.volume_24h}))}}
const n=x=>+x.toPrecision(5);
async function grafik(r){const d=r.m15.slice(-96),n6=x=>+x.toPrecision(6);
const garis=(label,data,warna,putus)=>({label,data:data.map(n6),borderColor:warna,borderWidth:2,pointRadius:0,fill:false,...(putus&&{borderDash:[6,4]})});
const rata=v=>d.map(()=>v);
const chart={type:'line',data:{labels:d.map(()=>''),datasets:[garis('Harga',d.map(x=>x.c),'#111'),garis('Trendline atas',d.map(x=>nilai(r.ch.atas,x.t)),'#b45309'),garis('Trendline bawah',d.map(x=>nilai(r.ch.bawah,x.t)),'#d97706'),garis('SL',rata(r.sl),'#dc2626',1),garis('TP1',rata(r.tp1),'#16a34a',1)]},options:{title:{display:true,text:`${r.sym}/USDT M15 - ${r.arah} (${r.ch.trend} H4)`}}};
const res=await fetch('https://quickchart.io/chart',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chart,width:800,height:450,backgroundColor:'white',format:'png'}),signal:AbortSignal.timeout(20000)});
if(!res.ok)throw new Error('grafik HTTP '+res.status);return res.arrayBuffer()}
async function kirimSinyal(r){
const sisi=r.arah==='BUY'?'bawah':'atas',tf=TF_KONF==='5m'?'M5':'M15';
const teks=`${r.arah} ${r.sym}\nTrend H4: ${r.ch.trend}\nM15 menyentuh trendline ${sisi}\nKonfirmasi ${tf}: ${r.pola}\n\nEntry ${n(r.p)}\nSL ${n(r.sl)}\nTP1 ${n(r.tp1)} (tengah channel)\nTP2 ${n(r.tp2)} (garis seberang)\nRR ke TP2 1:${r.rr.toFixed(1)}`+((r.arah==='BUY')!==(r.ch.trend==='UPTREND')?'\nPerhatian: entry melawan trend H4':'')+`\n\nChart: https://www.tradingview.com/chart/?symbol=BINANCE:${r.sym}USDT\nBukan saran keuangan.`;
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
const rows=[];let i=0,gagal=0,dipindai=0,adaChannel=0;
const ambil=async(s,tf)=>olah(await get(`${BN}klines?symbol=${s}USDT&interval=${tf}&limit=300`));
await Promise.all(Array.from({length:6},async()=>{while(i<list.length){const s=list[i++].symbol.toUpperCase();
  try{const h4=await ambil(s,'4h');if(h4.length<LIHAT)continue;dipindai++;
    const ch=channel(h4);if(!ch)continue;adaChannel++;
    const m15=await ambil(s,'15m'),konf=TF_KONF==='15m'?m15:await ambil(s,TF_KONF);
    const e=entry(ch,m15,konf);if(e)rows.push({...e,sym:s,ch,m15})}catch{gagal++}}}));
console.log(`Dipindai ${dipindai}, punya channel H4 ${adaChannel}, gagal ${gagal}`);
if(!dipindai)throw new Error('Tidak ada data yang berhasil dipindai');
let lama={};try{lama=JSON.parse(fs.readFileSync('kirim.json'))}catch{}
const now=Date.now(),baru=rows.filter(r=>!(now-lama[r.sym+r.arah]<JEDA)).sort((a,b)=>b.rr-a.rr).slice(0,5);
for(const r of baru){await kirimSinyal(r);lama[r.sym+r.arah]=now}
if(!baru.length&&(LAPOR_KOSONG||process.env.TES==='true')){const jam=new Date().toLocaleTimeString('id-ID',{timeZone:'Asia/Makassar',hour:'2-digit',minute:'2-digit'});
  await kirim(`✅ Scan ${jam} WITA: ${dipindai} coin dipindai, ${adaChannel} punya channel H4. Belum ada sinyal entry baru.`)}
fs.writeFileSync('kirim.json',JSON.stringify(lama));console.log('Sinyal terkirim: '+baru.length);
})().catch(e=>{console.error(e.message);process.exit(1)});
