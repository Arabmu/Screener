// Screener channel trendline: trend & garis dari H4, sentuhan di M15, konfirmasi di M5.
// Rahasia dibaca dari TG_TOKEN dan TG_CHAT_ID.
const fs=require('fs'),zlib=require('zlib');

// ===== PARAMETER (silakan diubah) =====
const TF_KONF='5m';          // timeframe konfirmasi: '5m' atau '15m'
const HANYA_SEARAH=false;    // true = uptrend hanya BUY, downtrend hanya SELL
const PIVOT=3;               // swing = tertinggi/terendah dari 3 candle H4 kiri-kanan
const LIHAT=120;             // trendline dicari dalam 120 candle H4 terakhir (+-20 hari)
const TOL=0.3;               // toleransi sentuh garis, dalam ATR M15
const MIN_RR=1.5;            // minimal jarak TP2 dibanding jarak SL
const TARGET=500;            // jumlah coin yang dipindai tiap sesi
const JEDA=4*36e5;
const BN='https://data-api.binance.vision/api/v3/',GT='https://api.gateio.ws/api/v4/spot/';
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
// Urutan: semua pasangan USDT Binance (volume terbesar dulu), lalu ditambah dari Gate sampai TARGET.
async function daftar(){
const pakai=x=>!STABLE.has(x.toLowerCase())&&!/\d+[LS]$/.test(x);
const urut=a=>a.sort((x,y)=>y.vol-x.vol);
const bn=urut((await get(BN+'ticker/24hr')).filter(t=>t.symbol.endsWith('USDT')&&+t.count>0).map(t=>({sym:t.symbol.slice(0,-4),bursa:'BINANCE',vol:+t.quoteVolume})).filter(c=>pakai(c.sym)));
let gt=[];try{const ada=new Set(bn.map(c=>c.sym));
gt=urut((await get(GT+'tickers')).filter(t=>t.currency_pair.endsWith('_USDT')&&+t.quote_volume>0).map(t=>({sym:t.currency_pair.slice(0,-5),bursa:'GATEIO',vol:+t.quote_volume})).filter(c=>pakai(c.sym)&&!ada.has(c.sym)))}catch(e){console.log('Gate: '+e.message)}
return[...bn,...gt]}
// format candle Gate: [detik, volume quote, close, high, low, open, ...]
async function candle(c,tf){
if(c.bursa==='BINANCE')return olah(await get(`${BN}klines?symbol=${c.sym}USDT&interval=${tf}&limit=300`));
const k=await get(`${GT}candlesticks?currency_pair=${c.sym}_USDT&interval=${tf}&limit=300`);
return olah(k.map(x=>[x[0]*1000,x[5],x[3],x[4],x[2]]))}
const n=x=>+x.toPrecision(5);
// gambar candlestick PNG sendiri (tanpa layanan luar)
const HURUF={0:'75557',1:'26227',2:'71747',3:'71717',4:'55711',5:'74717',6:'74757',7:'71111',8:'75757',9:'75717',
A:'25755',B:'65656',C:'34443',D:'65556',E:'74647',F:'74644',G:'34553',H:'55755',I:'72227',J:'11152',K:'55655',L:'44447',M:'57755',N:'65555',O:'25552',P:'65644',Q:'25563',R:'65655',S:'34216',T:'72222',U:'55557',V:'55552',W:'55577',X:'55255',Y:'55222',Z:'71247',
'.':'00002',':':'02020','-':'00700','/':'11244','(':'24442',')':'21112'};
function png(w,h,rgb){const crc=b=>{let c=~0;for(const x of b){c^=x;for(let i=0;i<8;i++)c=c>>>1^(0xedb88320&-(c&1))}return~c>>>0};
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b};
const blok=(t,d)=>{const x=Buffer.concat([Buffer.from(t),d]);return Buffer.concat([u32(d.length),x,u32(crc(x))])};
const raw=Buffer.alloc(h*(w*3+1));for(let y=0;y<h;y++)rgb.copy(raw,y*(w*3+1)+1,y*w*3,(y+1)*w*3);
return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),blok('IHDR',Buffer.concat([u32(w),u32(h),Buffer.from([8,2,0,0,0])])),blok('IDAT',zlib.deflateSync(raw)),blok('IEND',Buffer.alloc(0))])}
function grafik(r){
const d=r.m15.slice(-90),W=1200,H=750,L=20,R=1040,A=80,B=690,img=Buffer.alloc(W*H*3);
const kotak=(x,y,w,h,c)=>{for(let j=Math.max(0,Math.round(y));j<Math.min(H,Math.round(y+h));j++)for(let i=Math.max(0,Math.round(x));i<Math.min(W,Math.round(x+w));i++)img.writeUIntBE(c,(j*W+i)*3,3)};
const teks=(s,x,y,c,z=3)=>{for(const ch of String(s).toUpperCase()){const g=HURUF[ch];if(g)for(let j=0;j<5;j++)for(let i=0;i<3;i++)if(+g[j]&(4>>i))kotak(x+i*z,y+j*z,z,z,c);x+=4*z}};
// skala mengikuti candle, SL dan TP1; garis yang di luar layar dipotong
const nilaiY=[...d.flatMap(x=>[x.h,x.l]),r.sl,r.tp1],mn0=Math.min(...nilaiY),mx0=Math.max(...nilaiY),pad=(mx0-mn0)*0.07,mn=mn0-pad,mx=mx0+pad;
const Y=v=>B-(v-mn)/(mx-mn)*(B-A),lebar=(R-L)/d.length,X=i=>L+(i+0.5)*lebar;
const harga=v=>v.toFixed(Math.max(0,4-Math.floor(Math.log10(v))));
kotak(0,0,W,H,0x000000);
for(let k=0;k<=5;k++){const v=mn+(mx-mn)*(k+0.5)/6;for(let x=L;x<R;x+=8)kotak(x,Y(v),2,2,0x333333);teks(harga(v),R+15,Y(v)-7,0xb2b5be)}
for(let i=10;i<d.length;i+=20){for(let y=A;y<B;y+=8)kotak(X(i),y,2,2,0x262626);
  const jam=new Date(d[i].t+8*36e5).toISOString().slice(11,16);teks(jam,X(i)-28,B+15,0xb2b5be)}
d.forEach((x,i)=>{const c=x.c>=x.o?0x089981:0xf23645;kotak(X(i)-1,Y(x.h),2,Y(x.l)-Y(x.h),c);
  kotak(X(i)-lebar*0.36,Y(Math.max(x.o,x.c)),lebar*0.72,Math.max(2,Math.abs(Y(x.o)-Y(x.c))),c)});
for(const g of[r.ch.atas,r.ch.bawah])for(let x=L;x<R;x++){const i=(x-L)/lebar-0.5,t=d[0].t+i*9e5,y=Y(nilai(g,t));if(y>=A&&y<=B)kotak(x,y-1,1,3,0xff9800)}
const last=d.at(-1),warna=last.c>=last.o?0x089981:0xf23645;
for(const[v,c,nama]of[[r.sl,0xf23645,'SL'],[r.tp1,0x4caf50,'TP1'],[r.p,0x2962ff,'ENTRY']]){
  for(let x=L;x<R;x+=14)kotak(x,Y(v),8,2,c);teks(nama,L+4,Y(v)-20,c)}
kotak(R+5,Y(last.c)-14,150,28,warna);teks(harga(last.c),R+15,Y(last.c)-7,0xffffff);
teks(`${r.sym}/USDT - M15 - ${r.arah} (${r.ch.trend} H4)`,L,18,0xffffff,4);
teks(`O ${harga(last.o)}  H ${harga(last.h)}  L ${harga(last.l)}  C ${harga(last.c)}`,L,52,warna);
teks('WITA',R+15,B+15,0x787b86);
return png(W,H,img)}
async function kirimSinyal(r){
const sisi=r.arah==='BUY'?'bawah':'atas',tf=TF_KONF==='5m'?'M5':'M15';
const teks=`${r.arah} ${r.sym}\nTrend H4: ${r.ch.trend}\nM15 menyentuh trendline ${sisi}\nKonfirmasi ${tf}: ${r.pola}\n\nEntry ${n(r.p)}\nSL ${n(r.sl)}\nTP1 ${n(r.tp1)} (tengah channel)\nTP2 ${n(r.tp2)} (garis seberang)\nRR ke TP2 1:${r.rr.toFixed(1)}`+((r.arah==='BUY')!==(r.ch.trend==='UPTREND')?'\nPerhatian: entry melawan trend H4':'')+`\n\nChart: https://www.tradingview.com/chart/?symbol=${r.bursa}:${r.sym}USDT\nBukan saran keuangan.`;
try{const f=new FormData();f.append('chat_id',process.env.TG_CHAT_ID);f.append('caption',teks);f.append('photo',new Blob([grafik(r)],{type:'image/png'}),r.sym+'.png');
const res=await fetch(`https://api.telegram.org/bot${process.env.TG_TOKEN}/sendPhoto`,{method:'POST',body:f});if(!res.ok)throw new Error('sendPhoto HTTP '+res.status)}
catch(e){console.log(r.sym+': '+e.message+', dikirim sebagai teks');await kirim(teks)}}
async function kirim(text){const t=process.env.TG_TOKEN,chat_id=process.env.TG_CHAT_ID;
const r=await fetch(`https://api.telegram.org/bot${t}/sendMessage`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_id,text})});
if(!r.ok)throw new Error('Telegram HTTP '+r.status)}
(async()=>{
if(!process.env.TG_TOKEN||!process.env.TG_CHAT_ID)throw new Error('TG_TOKEN / TG_CHAT_ID belum diisi');
if(process.env.TES==='true')await kirim('Tes: screener di server sudah tersambung.');
const list=await daftar();
const rows=[];let i=0,gagal=0,dipindai=0,adaChannel=0;
async function pindai(c){
  try{const h4=await candle(c,'4h');if(h4.length<LIHAT)return;   // coin terlalu baru, diganti coin berikutnya
    const ch=channel(h4);
    if(ch){const m15=await candle(c,'15m'),konf=TF_KONF==='15m'?m15:await candle(c,TF_KONF);
      const e=entry(ch,m15,konf);if(e)rows.push({...e,sym:c.sym,bursa:c.bursa,ch,m15});adaChannel++}
    dipindai++}catch{gagal++}}
// diproses per 8 coin sampai tepat TARGET yang berhasil dipindai
while(dipindai<TARGET&&i<list.length){const grup=list.slice(i,i+=Math.min(8,TARGET-dipindai));await Promise.all(grup.map(pindai))}
console.log(`Dipindai ${dipindai}, punya channel H4 ${adaChannel}, gagal ${gagal}`);
if(!dipindai)throw new Error('Tidak ada data yang berhasil dipindai');
let lama={};try{lama=JSON.parse(fs.readFileSync('kirim.json'))}catch{}
const now=Date.now(),baru=rows.filter(r=>!(now-lama[r.sym+r.arah]<JEDA)).sort((a,b)=>b.rr-a.rr).slice(0,5);
for(const r of baru){await kirimSinyal(r);lama[r.sym+r.arah]=now}
if(!baru.length){const jam=new Date().toLocaleTimeString('id-ID',{timeZone:'Asia/Makassar',hour:'2-digit',minute:'2-digit'});
  await kirim(`✅ Scan ${jam} WITA\nNote: sudah scan coin sebanyak ${dipindai}, namun belum ada yang cocok.`+(rows.length?`\n(${rows.length} coin cocok sudah dikirim dalam 4 jam terakhir)`:'')+(dipindai<TARGET?`\nPerhatian: kurang dari target ${TARGET} coin.`:''))}
fs.writeFileSync('kirim.json',JSON.stringify(lama));console.log('Sinyal terkirim: '+baru.length);
})().catch(e=>{console.error(e.message);process.exit(1)});
