const SEED_ORDERS=[
 {id:'#RS-2841',guest:'Nadia Putri',items:'2 item',type:'QR Meja 12',total:'Rp 86.000',status:'Diproses',cls:'preparing',time:'12:42'},
 {id:'#RS-2840',guest:'Walk-in',items:'4 item',type:'POS · Meja 03',total:'Rp 214.000',status:'Siap',cls:'ready',time:'12:39'},
 {id:'#RS-2839',guest:'Bima Pratama',items:'1 item',type:'QR Meja 08',total:'Rp 42.000',status:'Dibayar',cls:'paid',time:'12:36'},
 {id:'#RS-2838',guest:'Salsa Aulia',items:'3 item',type:'QR Meja 05',total:'Rp 137.000',status:'Diproses',cls:'preparing',time:'12:31'},
 {id:'#RS-2837',guest:'Dito Mahendra',items:'2 item',type:'QR Meja 02',total:'Rp 95.000',status:'Dibayar',cls:'paid',time:'12:26'}
];
const pageNames={overview:'Ringkasan',orders:'Pesanan',reservations:'Reservasi',menu:'Menu & produk',kitchen:'Dapur / KDS',pelayan:'Antar Ke Meja','pelayan-meja':'Kosongkan Meja',inventory:'Persediaan',recipes:'Resep / BOM',procurement:'Pengadaan',finance:'Keuangan',reports:'Laporan',settings:'Pengaturan'};
const money=n=>'Rp '+(Number(n)||0).toLocaleString('id-ID');
const parseRp=s=>parseInt(String(s||'').replace(/[^\d]/g,''),10)||0;
/* Warna pill margin: HIJAU selama laba kotor tidak minus (tidak rugi),
   MERAH hanya saat rugi. Tanpa harga jual → kelas 'bad'. */
const marginCls=(price,gp)=>(Number(price)>0&&Number(gp)>=0)?'good':'bad';
/* SATU sumber angka ekonomi per porsi — dipakai Studio (Simulasi Biaya & HPP
   Real-time), Daftar Resep & Margin Produk, dan kartu produk, sehingga HPP,
   laba kotor, margin & Food Cost selalu identik dengan simulator.
   `src`     = resep atau draft (butuh items / yield / overhead)
   `variant` = varian baris yang sedang dilihat ('' = Normal → tanpa filter)
   `price`   = harga jual varian tersebut                                */
function recipeEconomics(src,variant,price){
  const bd=bomBreakdown(src,variant);
  const has=!!(src&&src.items&&src.items.length);
  const hpp=Math.round(bd.hppPer);
  const pr=Number(price)||0;
  const gp=pr-hpp;
  return {bd:bd,has:has,hpp:hpp,price:pr,gp:gp,
    margin:has&&pr>0?((gp/pr)*100):0,
    /* Food cost disimpan DESIMAL PENUH tanpa pembulatan — sama persis dengan
       simulator. Versi lama dibulatkan ke persen bulat sehingga
       margin + food cost tidak pernah tepat 100% dan selisih dari simulator. */
    fc:has&&pr>0?((hpp/pr)*100):0};
}
/* 6 pilihan tampilan warna (color grading) — disimpan di store.theme */
const THEMES=[
  {id:'espresso',name:'Espresso & Emas',desc:'Coklat premium hangat — warna bawaan',sw:['#221812','#c9a24b','#f6f0e6'],tc:'#f6f0e6'},
  {id:'forest',name:'Hutan Zamrud',desc:'Hijau alami yang segar & menenangkan',sw:['#0e2016','#3f9f6d','#e9f3ec'],tc:'#e9f3ec'},
  {id:'ocean',name:'Samudra Biru',desc:'Biru navy elegan & bersih',sw:['#0e1728','#3f7fd6','#eef2f9'],tc:'#eef2f9'},
  {id:'plum',name:'Anggur Mawar',desc:'Ungu mawar lembut & kekinian',sw:['#26121f','#c96a8b','#f8eff3'],tc:'#f8eff3'},
  {id:'coral',name:'Koral Laut',desc:'Merah segar khas restoran seafood',sw:['#270d07','#d1442f','#fdf1ed'],tc:'#fdf1ed'},
  {id:'midnight',name:'Midnight Neon',desc:'Mode gelap dengan aksen cyan',sw:['#0b0f15','#3ec7dc','#141a23'],tc:'#141a23'}
];
/* Workspace Ringkasan memakai riwayat penuh (live + arsip), sehingga tombol
   Kosongkan di Pesanan/Dapur tidak menghapus data ringkasan. */
function archivedOrders(){return Array.isArray(store.archive)?store.archive:[]}
function historyOrders(){return orders.concat(archivedOrders())}
function liveOrders(){return historyOrders().filter(o=>o.cls!=='cancelled')}
/* ---------- SATU sumber angka untuk Ringkasan ----------
   Semua kartu Ringkasan (owner & role), grafik "Tren penjualan", panel
   "Penjualan per channel" dan daftar "Pesanan terbaru" memakai pesanan yang
   berlaku HARI INI dari fungsi-fungsi di bawah — jadi angkanya tidak pernah
   lagi bentrok (total transaksi, jumlah pesanan, jumlah reservasi).
   Pesanan yang pindah ke arsip saat workspace Pesanan dikosongkan tetap ikut
   selama harinya hari ini, sehingga data Ringkasan tidak hilang. */
function sumOrders(list){return (list||[]).reduce((n,o)=>n+parseRp(o.total),0)}
function todayOrders(){const k=todayIso();return historyOrders().filter(o=>orderDay(o)===k)}
function todayLive(){return todayOrders().filter(o=>o.cls!=='cancelled')}
function salesTotal(){return sumOrders(todayLive())}
function avgTicket(){const l=todayLive();return l.length?Math.round(sumOrders(l)/l.length):0}
/* ---------- Master meja & mesin ketersediaan reservasi ----------
   Status meja selalu dihitung dari data reservasi di store (bukan warna
   semata): satu meja dianggap terpakai bila ada reservasi aktif
   (bukan "Dibatalkan") yang rentang waktunya bertabrakan. */
const DEFAULT_TABLES=(function(){
  const caps=[2,2,4,4,4,4,4,4,6,6,6,6,8,8,8,8,10,10];
  return caps.map((cap,i)=>({no:i+1,capacity:cap}));
})();
const RES_DURATION_DEFAULT=120; /* menit — durasi standar sebuah reservasi */
function tablesMaster(){
  /* array kosong = pemilik memang menghapus semua meja (boleh), bukan data lama */
  const t=(store&&Array.isArray(store.tables))?store.tables:DEFAULT_TABLES;
  return t.filter(x=>x&&x.no).slice().sort((a,b)=>Number(a.no)-Number(b.no));
}
/* jumlah meja SELALU diikuti dari master meja — bisa bertambah/berkurang
   sesuai kebutuhan lewat tombol "Kelola Meja" di halaman Reservasi. */
const tableCount=()=>tablesMaster().length;
function tableMeta(no){
  return tablesMaster().find(x=>Number(x.no)===Number(no))||null;
}
function tableCapacity(no){
  const t=tableMeta(no);
  return t&&Number(t.capacity)>0?Number(t.capacity):4;
}
/* Fasilitas meja (VIP/VVIP/Rooftop…) & catatannya — teks bebas dari pemilik,
   opsional. Keduanya tampil langsung di kartu meja. */
const tableFacility=no=>{const t=tableMeta(no);return t&&t.facility?String(t.facility):''};
const tableFacilityNote=no=>{const t=tableMeta(no);return t&&t.note?String(t.note):''};
/* Biaya tambahan fasilitas meja (opsional, mis. VIP = Rp 10.000) — ikut
   dihitung ke tagihan reservasi yang memakai meja tersebut. */
function tableFeeOf(no){
  const t=tableMeta(no);
  const f=t&&Number(t.fee)>0?Number(t.fee):0;
  return isFinite(f)?f:0;
}
/* Badge biaya fasilitas untuk kartu meja & chip meja (kosong bila 0) */
function tableFeeBadge(no){
  const f=tableFeeOf(no);
  return f?'<span class="tbl-fee" title="Biaya tambahan fasilitas meja">+'+money(f)+'</span>':'';
}
/* --- Pencatatan biaya fasilitas di modul Pesanan -------------------------
   Input "Nomor meja" di kasir/QR adalah teks bebas, jadi nomornya dicari ke
   master meja lewat angka pertama yang diketik. Meja berfasilitas (VIP/VVIP…)
   menambahkan biayanya ke total pesanan, dicatat sebagai kolom Channel dan
   masuk ke struk. */
function tableMetaFromInput(no){
  const m=String(no==null?'':no).match(/\d+/);
  return m?tableMeta(parseInt(m[0],10)):null;
}
function tableFeeFor(no){
  const t=tableMetaFromInput(no);
  const f=t&&Number(t.fee)>0?Number(t.fee):0;
  return isFinite(f)?f:0;
}
function activeReservations(){
  return (store.reservations||[]).filter(r=>r&&r.status!=='cancelled');
}
/* Akhir terjadwal reservasi: pakai endTime bila valid, selain itu time + durasi.
   Tidak memperhitungkan pengosongan meja lebih awal oleh pelayan. */
function resSchedEndMs(r){
  const s=resStart(r);
  if(!s)return null;
  const et=String((r&&r.endTime)||'');
  if(/^\d{1,2}:\d{2}$/.test(et)){
    const p=et.split(':');
    const e=new Date(s.getTime());
    e.setHours(Number(p[0])||0,Number(p[1])||0,0,0);
    if(e.getTime()>s.getTime())return e.getTime();
  }
  let mins=parseInt(r&&r.duration,10);
  if(!(mins>=15))mins=RES_DURATION_DEFAULT;
  return s.getTime()+mins*60000;
}
/* Akhir EFEKTIF reservasi. Bila pelayan sudah meng-Acc meja kosong lebih awal
   (r.clearedAt), akhir maju ke waktu konfirmasi — sehingga status meja langsung
   berubah jadi Tersedia dan bisa dipakai reservasi berikutnya. */
function resEndMs(r){
  const end=resSchedEndMs(r);
  if(end==null)return null;
  const cleared=Number(r&&r.clearedAt);
  if(cleared>0&&cleared<end)return cleared;
  return end;
}
const rangesOverlap=(aS,aE,bS,bE)=>aS<bE&&bS<aE;
/* Cari reservasi aktif yang bentrok pada meja & rentang waktu tertentu */
function findResConflict(tableNo,date,startMs,endMs,excludeId){
  return activeReservations().find(r=>{
    if(excludeId!=null&&String(r.id)===String(excludeId))return false;
    if(String(r.date||'')!==String(date||''))return false;
    if(Number(r.table)!==Number(tableNo))return false;
    const s=resStart(r);
    if(!s)return false;
    return rangesOverlap(startMs,endMs,s.getTime(),resEndMs(r));
  })||null;
}
function tableStatusAt(no,date,startMs,endMs,excludeId){
  const conflict=findResConflict(no,date,startMs,endMs,excludeId);
  return conflict?{busy:true,conflict:conflict}:{busy:false,conflict:null};
}
/* Meja yang sedang terisi SEKARANG (dipakai Ringkasan & Antar Ke Meja) */
function usedTables(){
  const now=Date.now(),t={};
  activeReservations().forEach(r=>{
    const s=resStart(r);
    if(!s)return;
    if(now>=s.getTime()&&now<resEndMs(r))t[r.table]=1;
  });
  return Object.keys(t).length;
}
function channelStats(list){
  /* `list` opsional: laporan memakai pesanan pada periode pilihannya,
     Ringkasan memakai pesanan hari ini (default) — satu sumber yang sama. */
  const src=Array.isArray(list)?list:todayLive();
  const sum=arr=>arr.reduce((n,o)=>n+parseRp(o.total),0);
  const groups=[
    {icon:'⌗',name:'QR Self-service',list:src.filter(o=>/QR/i.test(o.type||''))},
    {icon:'▣',name:'POS Walk-in',list:src.filter(o=>/POS/i.test(o.type||''))},
    {icon:'▦',name:'Reservasi',list:src.filter(o=>/Reserv/i.test(o.type||''))}
  ];
  /* pesanan dengan channel lain (bila ada) tetap dihitung supaya jumlah
     channel selalu sama persis dengan total pesanan di kartu Ringkasan */
  const matched=groups.reduce((n,g)=>n+g.list.length,0);
  if(matched<src.length)groups.push({icon:'•',name:'Lainnya',list:src.filter(o=>!/QR|POS|Reserv/i.test(String(o.type||'')))});
  const base=Math.max(1,sum(src));
  return groups.map(g=>({icon:g.icon,name:g.name,count:g.list.length,value:sum(g.list),
    share:Math.round(sum(g.list)/base*100)}));
}
function hasOperations(){return historyOrders().length>0||products.length>0||(store.reservations||[]).length>0}
/* Panel sambutan — hanya tampil selama semua data masih kosong */
function onboardPanel(){
  if(hasOperations())return '';
  return `<div class="panel onboard-panel"><div class="panel-head"><div><div class="panel-title">Restoran Anda masih baru</div><div class="panel-caption">Semua data masih kosong — mulai dari langkah pertama. Data yang Anda isi tersimpan otomatis dan tersinkron dengan akun email Anda — bisa dibuka lagi dari perangkat lain yang login dengan email sama.</div></div></div><div class="onboard-steps"><button class="onboard-step" data-page="settings"><b>1</b> Atur nama &amp; lokasi</button><button class="onboard-step" data-page="menu"><b>2</b> Tambah menu pertama</button>${window.canPerm('reservations','create')?'<button class="onboard-step" data-action="booking"><b>3</b> Buat reservasi</button>':''}<button class="onboard-step" data-action="toggle-open"><b>4</b> Status buka / tutup</button></div></div>`;
}
function heading(title,subtitle,action='') {return `<div class="page-heading"><div><div class="eyebrow">${(store.restaurantName||'Restoran').toUpperCase()} · ${DATE_LABEL}</div><h1>${title}</h1><div class="subtitle">${subtitle}</div></div><div class="heading-actions">${action}</div></div>`}
function stat(label,value,foot,icon,trend='') {return `<div class="stat-card"><div class="stat-top">${label}<span class="stat-icon">${icon}</span></div><div class="stat-value">${value}</div><div class="stat-foot"><span class="trend ${trend.includes('−')?'warn':''}">${trend}</span>${foot}</div></div>`}
/* Struk pelanggan — tombol baca-only di tabel riwayat (modal ditangani
   modul core/receipt.js lewat window.RASA.actions.receipt). */
function receiptBtn(id){
  const key=esc(String(id==null?'':id));
  if(!key)return '';
  return '<button class="btn btn-ghost btn-receipt" data-action="receipt:'+key+'" title="Buka struk pelanggan" aria-label="Buka struk '+key+'">🧾 Struk</button>';
}
/* Badge "Meja VIP · +Rp 10.000" pada kolom Channel — pesanan yang memakai
   meja berfasilitas dicatat jelas di modul Pesanan (totalnya sudah termasuk). */
function orderFeeBadge(o){
  const f=Number(o&&o.tableFee)||0;
  if(!f)return '';
  const fac=o&&o.tableFacility?String(o.tableFacility):'';
  return '<span class="channel-fee" title="Biaya tambahan fasilitas meja">'+(fac?'Meja '+esc(fac):'Biaya fasilitas')+' · +'+money(f)+'</span>';
}
function tableRows(rows){return rows.map(o=>`<tr><td>${o.id}<span class="subcell">${o.guest}</span></td><td>${o.items}</td><td class="method">${o.type}${orderFeeBadge(o)}</td><td>${o.total}</td><td><span class="status ${o.cls}">${o.status}</span></td><td>${o.time}</td><td class="col-receipt">${receiptBtn(o.id)}</td></tr>`).join('')}
function orderTable(rows=orders){const body=rows.length?tableRows(rows):'<tr><td colspan="7" class="empty-state">Belum ada pesanan — daftar kosong.</td></tr>';return `<div class="panel orders-panel"><div class="panel-head"><div><div class="panel-title">Pesanan terbaru</div><div class="panel-caption">Order QR dan POS yang masuk hari ini</div></div><button class="link-btn" data-page="orders">Lihat semua →</button></div><div class="table-wrap"><table><thead><tr><th>ID Pesanan</th><th>Item</th><th>Channel</th><th>Total</th><th>Status</th><th>Waktu</th><th>Aksi</th></tr></thead><tbody>${body}</tbody></table></div></div>`}
/* ---------- Tren penjualan (LINE CHART) ----------
   Titik dihitung dari TIMESTAMP ASLI pesanan (o.at) yang dibagi per jam, jadi
   akurat mengikuti jam & tanggal yang berlaku — bukan teks jam yang bisa salah
   tanggal. Sumbu-X mengikuti rentang jam valid (jam pesanan pertama → jam
   sekarang, dengan penanda "sekarang"), garis putus-putus = rata-rata penjualan
   per jam pada rentang itu, dan sumbu-Y mengikuti nilai tertinggi. */
const CHART_W=600,CHART_H=125;
function orderHourToday(o){
  if(!o||o.cls==='cancelled')return null;
  const at=Number(o.at);
  if(isFinite(at)&&at>0){
    const d=new Date(at);
    /* pesanan hari lain tidak ikut tren hari ini */
    if(isNaN(d.getTime())||dayKey(d)!==dayKey())return null;
    return d.getHours();
  }
  /* cadangan untuk data lama tanpa timestamp: pakai teks jam hanya bila harinya hari ini */
  if(o.day&&String(o.day)!==dayKey())return null;
  const m=/(\d{1,2}):(\d{2})/.exec(String(o.time||''));
  if(!m)return null;
  const h=parseInt(m[1],10);
  return (isFinite(h)&&h>=0&&h<=23)?h:null;
}
function salesSeries(){
  const hours=[];
  for(let h=0;h<24;h++)hours.push({h:h,sales:0,count:0});
  const nowH=new Date().getHours();
  historyOrders().forEach(o=>{
    if(o&&o.cls==='cancelled')return;
    let hh=orderHourToday(o);
    /* pesanan hari ini yang jamnya tidak terbaca (data lama tanpa timestamp)
       dihitung pada jam berlaku — jumlah per jam selalu sama dengan total
       yang tertulis di kartu Ringkasan dan di ringkasan grafik */
    if(hh==null){if(orderDay(o)!==todayIso())return;hh=nowH;}
    hours[hh].sales+=parseRp(o.total);
    hours[hh].count++;
  });
  return hours;
}
function shortMoney(v){
  if(v>=1000000){const j=v/1000000;return (j%1?j.toFixed(1).replace('.',','):j)+' jt'}
  if(v>=1000)return Math.round(v/1000)+' rb';
  return String(Math.round(v));
}
function niceCeil(v){
  const steps=[50000,100000,250000,500000,750000,1000000,2000000,2500000,5000000,7500000,10000000,20000000,50000000,100000000];
  for(let i=0;i<steps.length;i++)if(steps[i]>=v)return steps[i];
  return Math.ceil(v/100000000)*100000000;
}
function smoothPath(pts){
  if(!pts.length)return '';
  if(pts.length===1)return 'M'+pts[0].x.toFixed(2)+' '+pts[0].y.toFixed(2);
  let d='M'+pts[0].x.toFixed(2)+' '+pts[0].y.toFixed(2);
  for(let i=0;i<pts.length-1;i++){
    const p0=pts[i-1]||pts[i],p1=pts[i],p2=pts[i+1],p3=pts[i+2]||p2,t=.17;
    const c1x=p1.x+(p2.x-p0.x)*t,c1y=p1.y+(p2.y-p0.y)*t;
    const c2x=p2.x-(p3.x-p1.x)*t,c2y=p2.y-(p3.y-p1.y)*t;
    d+=' C'+c1x.toFixed(2)+' '+c1y.toFixed(2)+', '+c2x.toFixed(2)+' '+c2y.toFixed(2)+', '+p2.x.toFixed(2)+' '+p2.y.toFixed(2);
  }
  return d;
}
function chart(){
  const hours=salesSeries();                 /* penjualan per jam HARI INI */
  const todayCount=hours.reduce((n,x)=>n+x.count,0);
  const todaySales=hours.reduce((n,x)=>n+x.sales,0);   /* = jumlah seluruh titik garis */
  const nowH=new Date().getHours();
  const withData=hours.filter(x=>x.count>0);
  /* Rentang sumbu-X: dari jam pesanan pertama sampai jam SEKARANG (atau jam
     terakhir bila ada pesanan melewati jam sekarang). Jam-jam SETELAHNYA tidak
     ikut — waktunya belum terjadi sehingga nilainya memang 0; mengikutkan jam
     masa depan itulah yang membuat grafik jatuh ke nol palsu dan badge tren
     terbaca "Turun 100%". */
  let from,to;
  if(withData.length){
    from=Math.min(withData[0].h,nowH);
    to=Math.max(withData[withData.length-1].h,nowH);
  }else{
    from=Math.max(0,Math.min(8,nowH));       /* belum ada data — mulai 08.00 */
    to=nowH;
  }
  from=Math.max(0,Math.min(23,from));
  to=Math.max(0,Math.min(23,to));
  /* Rentang terlalu sempit dilebarkan ke arah jam LAMPAU, bukan ke depan,
     agar garis selalu berhenti tepat di titik "sekarang". */
  if(to-from<3)from=Math.max(0,from-(3-(to-from)));
  if(to-from<3)to=Math.min(23,to+(3-(to-from)));
  /* Titik garis hanya sampai jam yang sudah berlaku / yang punya data. */
  const lastData=withData.length?withData[withData.length-1].h:nowH;
  const lineEnd=Math.max(from,Math.min(to,Math.max(nowH,lastData)));
  const span=Math.max(1,to-from);
  const vals=[];for(let h=from;h<=lineEnd;h++)vals.push(hours[h].sales);
  const peak=Math.max.apply(null,vals);
  const top=niceCeil(todayCount?Math.max(1,peak):500000);   /* skala mengikuti puncak penjualan asli */
  const avg=vals.length?vals.reduce((n,v)=>n+v,0)/vals.length:0;
  const xOf=h=>((h-from)/span)*CHART_W;
  const yOf=v=>CHART_H-6-(v/top)*(CHART_H-14);
  const pts=[];for(let h=from;h<=lineEnd;h++)pts.push({x:xOf(h),y:yOf(hours[h].sales),h:h,v:hours[h].sales,c:hours[h].count});
  const line=smoothPath(pts);
  const grid=[top,top*.75,top*.5,top*.25].map(v=>'<div class="gridline"><span>'+shortMoney(v)+'</span></div>').join('');
  const hh=h=>String(h).padStart(2,'0')+'.00';
  const midH=Math.round((from+to)/2);
  const nowIn=nowH>=from&&nowH<=to;   /* jam berlaku ikut ditandai pada sumbu */
  const labelH=[from,midH,to].concat(nowIn?[nowH]:[]).filter((v,i,a)=>a.indexOf(v)===i).sort((a,b)=>a-b);
  const labels=labelH.map(h=>'<span>'+hh(h)+(h===nowH?' — sekarang':'')+'</span>').join('');
  /* penanda waktu sekarang pada sumbu jam */
  const nowX=nowIn?xOf(nowH):0;
  const nowLine=nowIn?`<line class="chart-now" x1="${nowX.toFixed(2)}" y1="0" x2="${nowX.toFixed(2)}" y2="${CHART_H}"/>`:'';
  const dots=pts.filter(p=>p.c>0).map(p=>`<circle class="dot-today" r="3.2" cx="${p.x.toFixed(2)}" cy="${p.y.toFixed(2)}"><title>${hh(p.h)} · ${money(p.v)} · ${p.c} transaksi</title></circle>`).join('');
  const nowDot=nowIn?`<circle class="dot-now" r="3" cx="${nowX.toFixed(2)}" cy="${yOf(hours[nowH].sales).toFixed(2)}"/>`:'';
  /* Badge tren: hanya membandingkan jam yang SUDAH berlaku — separuh awal vs
     separuh akhir dari rentang sampai jam sekarang. Jam masa depan tidak
     dihitung, jadi tidak ada lagi bacaan "Turun 100%" dari jam berikutnya
     yang memang masih Rp 0 karena belum terjadi. */
  const half=Math.max(1,Math.floor(vals.length/2));
  const early=vals.slice(0,half).reduce((n,v)=>n+v,0);
  const late=vals.slice(-half).reduce((n,v)=>n+v,0);
  let trendTxt='Menunggu data',trendCls='is-muted';
  if(!todayCount){trendTxt='Belum ada transaksi hari ini';trendCls='is-muted'}
  else if(early===0&&late===0){trendTxt='Belum ada penjualan';trendCls='is-muted'}
  else if(early===0){trendTxt='↗ Mulai terisi';trendCls='is-up'}
  else{
    const pct=Math.round((late-early)/early*100);
    trendTxt=pct===0?'→ Datar':(pct>0?'↗ Naik ':'↘ Turun ')+Math.abs(pct)+'%';
    trendCls=pct===0?'is-muted':(pct<0?'is-warn':'is-up');
  }
  const svg=`<svg viewBox="0 0 ${CHART_W} ${CHART_H}" preserveAspectRatio="none" role="img" aria-label="Grafik penjualan per jam hari ini">${nowLine}${todayCount?`<path class="line-avg" d="M0 ${yOf(avg).toFixed(2)} L${CHART_W} ${yOf(avg).toFixed(2)}" fill="none" stroke="#e6d5b4" stroke-width="2" vector-effect="non-scaling-stroke" stroke-dasharray="5 5"/>`:''}<path class="line-today" d="${line}" fill="none" stroke="#a97c2c" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/>${dots}${nowDot}</svg>`;
  return `<div class="panel"><div class="panel-head"><div><div class="panel-title">Tren penjualan</div><div class="panel-caption">Penjualan per jam hari ini — dihitung dari waktu pesanan yang berlaku</div></div><div class="legend"><span><i></i>Hari ini</span><span><i class="lg-avg"></i>Rata-rata / jam</span><span><i class="lg-now"></i>Sekarang</span></div></div><div class="sales-summary"><div class="sales-total" data-count="${todaySales}">${money(todaySales)}</div><div class="sales-change">${todayCount} transaksi</div><span class="chart-trend ${trendCls}">${trendTxt}</span></div><div class="chart${todayCount?'':' is-empty'}"><div class="chart-grid">${grid}</div>${svg}<div class="chart-days">${labels}</div>${todayCount?'':'<div class="chart-empty">Belum ada transaksi hari ini — grafik akan terisi otomatis saat pesanan masuk.</div>'}</div></div>`;
}

/* Animasi: garis "terbuka" dari kiri ke kanan tiap kali grafik dirender,
   lalu angka total penjualan ikut berhitung naik mengikuti data. */
function animateChart(){
  const reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el=document.querySelector('.sales-total');
  if(!el||reduce)return;
  const target=parseInt(el.getAttribute('data-count'),10)||0;
  if(!target)return;
  const t0=(window.performance&&performance.now)?performance.now():0;
  const step=now=>{
    const p=Math.min(1,((typeof now==='number'?now:0)-t0)/900);
    el.textContent=money(Math.round(target*(1-Math.pow(1-p,3))));
    if(p<1)requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function channels(){const g=channelStats();return `<div class="panel"><div class="panel-head"><div><div class="panel-title">Penjualan per channel</div><div class="panel-caption">Kontribusi transaksi hari ini</div></div><button class="link-btn" data-page="reports">Detail</button></div><div class="channel-list">${g.map((c,i)=>`<div class="channel-row"><span class="channel-icon">${c.icon}</span><div><div class="channel-name">${c.name}</div><div class="channel-orders">${c.count} pesanan</div></div><div class="channel-right"><div class="channel-value">${c.value>=1000000?(c.value/1000000).toFixed(2).replace('.',',')+' jt':Math.round(c.value/1000)+' rb'}</div><div class="channel-share">${c.share}% penjualan</div></div><div class="progress${i===1?' p2':i===2?' p3':''}"><i style="width:${c.share}%"></i></div></div>`).join('')}</div></div>`}
function inventory(){
  const low=products.filter(p=>productStock(p)<=10).slice(0,4);
  const rows=low.length?low.map(p=>{
    const s=productStock(p);
    const st=Math.max(0,Math.min(100,Math.round(s/40*100)));
    const habis=s<=0;
    const src=productStockIsAuto(p)?'dihitung dari resep':'stok manual';
    return `<div class="ingredient"><div><div class="ingredient-name">${esc(p.name)}</div><div class="ingredient-meta">${esc(p.cat||'Menu')} · Min. 5 porsi · ${src}</div></div><div class="ingredient-stock">${s} porsi <b style="color:${habis?'var(--red)':'var(--gold-deep)'}">· ${habis?'Habis':'Menipis'}</b></div><div class="stockbar${habis?' low':''}"><i style="width:${st}%"></i></div></div>`;
  }).join(''):`<div class="empty-state">${products.length?'Semua stok menu aman — belum ada item yang menipis.':'Belum ada menu. Tambahkan produk pertama di halaman <b>Menu &amp; produk</b>.'}</div>`;
  return `<div class="panel"><div class="panel-head"><div><div class="panel-title">Perlu restock</div><div class="panel-caption">Item menu dengan stok menipis · stok produk ber-resep dihitung otomatis dari bahan baku</div></div><button class="link-btn" data-page="inventory">Kelola stok →</button></div><div class="inventory-list">${rows}</div></div>`;
}
function ledger(){
  const rows=todayOrders().filter(o=>o.cls!=='cancelled').slice(-2).reverse();
  const body=rows.length?rows.map(o=>{
    const v=parseRp(o.total),ref=String(o.id||'').replace('#','');
    const akun=/QR/i.test(o.type||'')?'Bank / Gateway':(/Reserv/i.test(o.type||'')?'Titipan DP':'Kas kasir');
    return `<tr><td>${esc(ref)}</td><td class="account">${akun}</td><td class="amount debit">+ ${money(v)}</td></tr><tr><td>${esc(ref)}</td><td class="account">Pendapatan penjualan</td><td class="amount credit">− ${money(v)}</td></tr>`;
  }).join(''):'<tr><td colspan="3" class="empty-state">Belum ada jurnal — transaksi pertama akan tercatat otomatis di sini.</td></tr>';
  return `<div class="panel"><div class="panel-head"><div><div class="panel-title">Jurnal terbaru</div><div class="panel-caption">Pencatatan otomatis · Double-entry dari data pesanan</div></div><button class="link-btn" data-page="finance">Buku besar →</button></div><table class="ledger"><thead><tr><th>Transaksi</th><th>Akun</th><th style="text-align:right">Debit / Kredit</th></tr></thead><tbody>${body}</tbody></table>${rows.length?'<div class="ledger-foot"><span>Saldo debit & kredit seimbang</span><b>✓ Balanced</b></div>':''}</div>`;
}
/* Tombol LogOut di Dashboard (Ringkasan) — memakai aksi "logout" yang sudah
   ada: modal konfirmasi → RasaAuth.logout() → gerbang masuk terbuka, jadi
   pengguna bebas keluar, masuk lagi, atau mengganti email/Gmail.
   Bila belum ada sesi akun (mode lokal / tamu), tombol berubah menjadi
   pintu masuk supaya pengguna langsung bisa memilih email lain. */
function dashboardLogoutBtn(){
  return (window.RasaSession&&window.RasaSession.token)
    ? '<button class="btn btn-danger" data-action="logout" title="Keluar dari akun ini"><span class="btn-icon">⏻</span> LogOut</button>'
    : '<button class="btn" data-action="account-login" title="Masuk dengan email lain"><span class="btn-icon">⇥</span> Masuk akun</button>';
}
function dashboard(){
  const sales=salesTotal();      /* termasuk arsip — tidak hilang saat workspace dikosongkan */
  const live=todayLive();
  const g=channelStats(live);
  const resCount=(store.reservations||[]).length;   /* ikut tersinkron penuh; wewenang dicabut = akses ditutup, data tidak dihapus */
  const used=usedTables();
  const pct=Math.round(used/tableCount()*100);
  return `${heading(greeting(),'Berikut ringkasan operasional restoran Anda hari ini — ikut berubah mengikuti data pesanan, menu, dan reservasi. Semua perubahan tersimpan otomatis.','<button class="btn" data-action="refresh-dash"><span class="btn-icon">↻</span> Segarkan</button>'+(window.canPerm('settings','delete')?'<button class="btn btn-danger" data-action="reset-data"><span class="btn-icon">↺</span> Reset Data</button>':'')+dashboardLogoutBtn())}
  <div class="stats-grid">
    ${stat('Penjualan hari ini',money(sales),'dari '+live.length+' pesanan tercatat','↗',live.length?'↗ '+live.length+' transaksi':'—')}
    ${stat('Pesanan masuk',String(live.length),g[0].count+' QR · '+g[1].count+' POS · '+g[2].count+' reservasi','▤',todayOrders().filter(o=>o.cls==='preparing').length+' perlu diproses')}
    ${stat('Rata-rata transaksi',money(avgTicket()),'dari '+live.length+' transaksi','◉',live.length?live.length+' nota':'—')}
    ${stat('Meja terisi',used+' / '+tableCount()+' meja',pct+'% kapasitas restoran','▦',resCount+' reservasi tersimpan')}
  </div>
  ${onboardPanel()}
  <div class="dashboard-grid">${chart()}${channels()}</div><div style="margin-bottom:14px">${orderTable(todayOrders())}</div><div class="bottom-grid">${inventory()}${ledger()}</div>`
}
function ordersPage(){
  promoteDueScheduled();
  const total=orders.length;
  const prep=orders.filter(o=>o.cls==='preparing').length;
  const ready=orders.filter(o=>o.cls==='ready').length;
  const paid=orders.filter(o=>o.cls==='paid').length;
  const cancelled=orders.filter(o=>o.cls==='cancelled').length;
  const sched=orders.filter(o=>o.cls==='scheduled').length;
  const delivering=orders.filter(o=>o.cls==='delivering').length;
  const served=orders.filter(o=>o.cls==='served').length;
  return `${heading('Semua pesanan','Pantau dan kelola pesanan dari QR self-service dan POS.',(window.canPerm('orders','delete')?'<button class="btn" data-action="clear-orders"><span class="btn-icon">🗑</span> Kosongkan</button>':''))}
  <div class="stats-grid">${stat('Semua pesanan',String(total),'Tersinkron dengan akun email','▤','')}${stat('Perlu diproses',String(prep),'Masuk ke antrean dapur','♨','')}${stat('Siap disajikan',String(ready),'Menunggu diantar ke meja','✓','')}${stat('Sudah dibayar',String(paid),'Pembayaran lunas','◷','')}</div>
  <div class="filter-row"><button class="filter-chip selected" data-filter="Semua">Semua <b>${total}</b></button><button class="filter-chip" data-filter="Diproses">Diproses <b>${prep}</b></button><button class="filter-chip" data-filter="Siap">Siap <b>${ready}</b></button><button class="filter-chip" data-filter="Diantar">Diantar <b>${delivering}</b></button><button class="filter-chip" data-filter="Tersaji">Tersaji <b>${served}</b></button><button class="filter-chip" data-filter="Dibayar">Dibayar <b>${paid}</b></button><button class="filter-chip" data-filter="Dibatalkan">Dibatalkan <b>${cancelled}</b></button><button class="filter-chip" data-filter="Terjadwal">Terjadwal <b>${sched}</b></button></div>${orderTable(orders)}</div>`
}
/* Umur pesanan (menit) untuk KDS — Blok G */
function orderAgeMin(o){
  let at=Number(o&&o.at)||0;
  if(!at&&o&&/^\d{1,2}:\d{2}$/.test(String(o.time||''))){
    const p=String(o.time).split(':');
    const d=new Date();d.setHours(Number(p[0])||0,Number(p[1])||0,0,0);at=d.getTime();
    if(at>Date.now())at-=864e5;
  }
  if(!at)return -1;
  return Math.max(0,Math.floor((Date.now()-at)/60000));
}
function promoteDueScheduled(){
  const now=new Date();
  const today=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');
  const hhmm=nowHM();
  let changed=false;
  orders.forEach(o=>{
    if(o.cls!=='scheduled')return;
    const d=String(o.resDate||today),t=String(o.resTime||o.time||'00:00');
    if(d<today||(d===today&&t<=hhmm)){o.cls='paid';o.status='Dibayar';o.day=today;applyBom(o);changed=true}
  });
  if(changed){store.orders=orders;saveStore()}
}
/* Ringkasan resep & bahan untuk 1 pesanan (dipakai KDS, modal Kartu Resep Dapur, dan notifikasi koki) */
function kitchenOrderRecipeData(o){
  const list=(o&&o.detail)||[];
  const sections=[];
  const flatNeeds=[];
  list.forEach(x=>{
    const qty=Number(x.qty)||1;
    const r=x.pid?recipeOfVariant(x.pid,x.variant||''):null;
    const rows=[];
    if(r&&(r.items||[]).length){
      const mult=portionsMult(r,qty);
      let usage=[];
      try{usage=bomUsage(r,mult,x.variant||'')}catch(e){usage=[]}
      const prefUnit={};
      const packMap={};
      (r.items||[]).forEach(it=>{
        if(it&&it.invId){
          if(it.u)prefUnit[String(it.invId)]=String(it.u);
          const m=recipeItemMetrics(it);
          if(m.isPack)packMap[String(it.invId)]=true;
        }
      });
      usage.forEach(u=>{
        const iv=invById(u.invId);if(!iv)return;
        const baseU=String(iv.unit||'');
        const pu=prefUnit[String(u.invId)]||'';
        const factor=(pu&&unitKey(pu)!==unitKey(baseU))?unitConvert(baseU,pu):null;
        let qtyText='',altText='';
        if(factor&&factor>0){
          qtyText=fmtQty(roundQ(u.qty*factor))+' '+unitShort(pu);
          altText=fmtQty(u.qty)+' '+baseU;
        }else{
          qtyText=fmtQty(u.qty)+' '+baseU;
          altText=convLabel(u.qty,baseU);
        }
        const isPack=!!packMap[String(u.invId)]||String(iv.cat||'').toLowerCase()==='kemasan';
        rows.push({name:iv.name,qtyText:qtyText,altText:altText,isPack:isPack});
        flatNeeds.push(qtyText+' '+iv.name);
      });
    }
    sections.push({
      name:x.name||'Menu',
      qty:qty,
      variant:x.variant||'',
      hasRecipe:rows.length>0,
      notes:r&&r.notes?String(r.notes).trim():'',
      rows:rows
    });
  });
  const menuSummary=list.length?list.map(x=>(Number(x.qty)||1)+'× '+x.name).join(', '):String(o&&o.items||'Pesanan');
  const shortLine=flatNeeds.length
    ? ('Butuh: '+flatNeeds.slice(0,5).join(' · ')+(flatNeeds.length>5?' (+'+(flatNeeds.length-5)+' lainnya)':''))
    : 'Resep bahan baku belum diatur untuk menu ini.';
  return {menuSummary:menuSummary,shortLine:shortLine,sections:sections,hasAnyRecipe:flatNeeds.length>0};
}
function openKitchenRecipe(orderId){
  const o=orders.find(x=>String(x.id)===String(orderId));
  if(!o){toast('Pesanan tidak ditemukan.');return}
  if(!window.canPerm('recipes','read')){toast('Role Anda tidak punya izin membaca resep.');return}
  const data=kitchenOrderRecipeData(o);
  const blocks=data.sections.map((sec,si)=>{
    const body=sec.hasRecipe
      ? '<ul class="krec-list">'+sec.rows.map((r,ri)=>
          '<li><label class="krec-item"><input type="checkbox" id="krc_'+si+'_'+ri+'"><span class="krec-qty">'+esc(r.qtyText)+'</span><span class="krec-name">'+esc(r.name)+(r.altText?' <small>('+esc(r.altText)+')</small>':'')+'</span>'+(r.isPack?'<span class="bom-kind-tag is-pack">Kemasan</span>':'')+'</label></li>'
        ).join('')+'</ul>'
      : '<div class="krec-empty">Resep &amp; takaran belum diatur untuk produk ini.</div>';
    const note=sec.notes?'<div class="krec-note"><b>Instruksi dapur:</b> '+esc(sec.notes)+'</div>':'';
    return '<div class="krec-sec"><div class="krec-sec-head"><b>'+sec.qty+'× '+esc(sec.name)+'</b>'+(sec.variant?'<span class="ticket-var">'+esc(sec.variant)+'</span>':'')+'</div>'+body+note+'</div>';
  }).join('');
  let primaryBtn='';
  if(o.cls==='paid'||o.cls==='scheduled'){
    primaryBtn='<button type="button" class="btn btn-primary" data-action="kds-start-close:'+esc(String(o.id))+'">Mulai Menyiapkan →</button>';
  }else if(o.cls==='preparing'){
    primaryBtn='<button type="button" class="btn btn-primary" data-action="kds-ready-close:'+esc(String(o.id))+'">Tandai Siap Disajikan ✓</button>';
  }
  openModal(
    '<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">♨</span><div><b>Resep Dapur · '+esc(String(o.id))+'</b><small>'+esc(o.guest||'Walk-in')+' · '+esc(o.resTime||o.time||'')+(o.bomApplied?' · Stok terpotong ✓':'')+'</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>'+
    '<div class="krec-wrap">'+blocks+'</div>'+
    '<div class="modal-actions"><button type="button" class="btn" data-action="close-modal">Tutup</button>'+primaryBtn+'</div>'
  );
}
function kitchenPage(){
  promoteDueScheduled();
  const scheduled=orders.filter(o=>o.cls==='scheduled').slice().sort((a,b)=>String((a.resDate||'')+(a.resTime||'')).localeCompare(String((b.resDate||'')+(b.resTime||''))));
  const incoming=orders.filter(o=>o.cls==='paid');
  const prep=orders.filter(o=>o.cls==='preparing');
  const ready=orders.filter(o=>o.cls==='ready');
  const recipeLinesFor=(x,clsName)=>{
    if(!window.canPerm('recipes','read'))return '';
    const r=x.pid?recipeOfVariant(x.pid,x.variant||''):null;
    if(!r||!(r.items||[]).length){
      return clsName==='ticket-bom'?'<ul class="ticket-bom"><li class="ticket-norec">takaran resep belum diisi</li></ul>':'';
    }
    const mult=portionsMult(r,Number(x.qty)||1);
    let usage=[];
    try{usage=bomUsage(r,mult,x.variant||'')}catch(e){usage=[]}
    /* peta satuan tampilan dari resep langsung agar dapur melihat takaran alami (mis. 150 ml, 18 g) */
    const prefUnit={};
    (r.items||[]).forEach(it=>{
      if(it&&it.invId&&it.u)prefUnit[String(it.invId)]=String(it.u);
    });
    const lines=usage.map(u=>{
      const iv=invById(u.invId);if(!iv)return '';
      const baseU=String(iv.unit||'');
      const pu=prefUnit[String(u.invId)]||'';
      const factor=(pu&&unitKey(pu)!==unitKey(baseU))?unitConvert(baseU,pu):null;
      let label='';
      if(factor&&factor>0){
        const dispQ=roundQ(u.qty*factor);
        label=fmtQty(dispQ)+' '+pu+' ('+fmtQty(u.qty)+' '+baseU+') · '+iv.name;
      }else{
        const alt=convLabel(u.qty,baseU);
        label=fmtQty(u.qty)+' '+baseU+(alt?' '+alt:'')+' · '+iv.name;
      }
      return '<li>'+esc(label)+'</li>';
    }).filter(Boolean);
    if(r.notes&&String(r.notes).trim()){
      lines.push('<li class="ticket-rec-note">Catatan: '+esc(String(r.notes).trim())+'</li>');
    }
    if(!lines.length)return '';
    if(clsName==='ticket-bom')return '<ul class="ticket-bom">'+lines.join('')+'</ul>';
    return '<details class="ticket-rec-peek" open><summary>Resep &amp; bahan dibutuhkan ('+usage.length+')</summary><ul class="ticket-peek-list">'+lines.join('')+'</ul></details>';
  };
  const itemsOf=o=>(o.detail&&o.detail.length)?o.detail.map(x=>
    '<li><b>'+x.qty+'× '+esc(x.name)+'</b>'+(x.variant?' <span class="ticket-var">'+esc(x.variant)+'</span>':'')+
    (o.cls==='preparing'?recipeLinesFor(x,'ticket-bom'):((o.cls==='paid'||o.cls==='scheduled')?recipeLinesFor(x,'peek'):''))+
    '</li>').join(''):'<li>'+esc(o.items||'')+'</li>';
  const ageTag=o=>{
    /* pesanan terjadwal: tampilkan sisa waktu sampai jam reservasi tiba
       (bukan lama sejak dibuat) agar tahu prioritas persiapan dapur */
    if(o.cls==='scheduled'){
      const cd=countdownOf({date:o.resDate||todayIso(),time:o.resTime||o.time});
      if(!cd)return '';
      const cls=cd.level==='far'?'':(cd.level==='soon'?'warm':'hot');
      return '<i class="ticket-age '+cls+'" data-sched="1" data-id="'+esc(String(o.id))+'">⏱ '+esc(cd.label)+'</i>';
    }
    const m=orderAgeMin(o);
    if(m<0)return '';
    const cls=m>=15?'hot':m>=8?'warm':'';
    return '<i class="ticket-age '+cls+'" data-at="'+(o.at||0)+'" data-id="'+esc(String(o.id))+'">⏱ '+m+' mnt</i>';
  };
  const bomTag=o=>o.bomApplied?'<span class="ticket-bom-ok" title="Stok bahan baku sudah berkurang otomatis sesuai resep">Stok terpotong ✓</span>':'';
  const recBtn=o=>(window.canPerm('recipes','read')&&(o.detail||[]).length)?'<button type="button" class="ticket-rec-btn" data-action="kds-recipe:'+esc(String(o.id))+'">Lihat Resep</button>':'';
  const ticket=(o,btn)=>'<div class="ticket'+(o.cls==='scheduled'?' ticket-res':'')+'"><div class="ticket-top"><span>'+esc(String(o.id))+'</span><span class="ticket-top-r">'+recBtn(o)+'<span>'+esc(o.resTime||o.time||'')+'</span></span></div>'+
    '<small>'+(o.resDate?esc(fmtDate(o.resDate))+' · ':'')+esc(o.guest||'Walk-in')+' · '+esc(o.type||'')+(o.bomApplied?' · ':'')+bomTag(o)+'</small><ul>'+itemsOf(o)+'</ul>'+
    '<span class="ticket-status">'+(btn||'<span class="status ready">Menunggu diantar</span>')+ageTag(o)+'</span></div>';
  const col=(title,list,btnFn,empty)=>'<div class="kitchen-column"><h3>'+title+' <span class="nav-count">'+list.length+'</span></h3>'+
    (list.length?list.map(o=>ticket(o,btnFn?btnFn(o):'')).join(''):'<div class="empty-state">'+empty+'</div>')+'</div>';
  return `${heading('Kitchen display system','Pesanan reservasi muncul di kolom <b>Terjadwal</b> dan otomatis naik ke <b>Baru masuk</b> saat jam reservasi tiba. Takaran resep &amp; bahan baku tampil otomatis saat pesanan disiapkan, dan stok bahan berkurang sesuai pesanan.',(window.canPerm('orders','delete')?'<button class="btn" data-action="clear-orders"><span class="btn-icon">🗑</span> Kosongkan</button>':'')+'<button class="btn" data-action="refresh-kitchen">↻ Segarkan</button>')}
  <div class="kitchen-board">
    ${col('Terjadwal (reservasi)',scheduled,o=>'<button class="btn btn-primary" data-action="start-prep:'+esc(String(o.id))+'">Mulai menyiapkan →</button>','Tidak ada pesanan terjadwal.')}
    ${col('Baru masuk',incoming,o=>'<button class="btn btn-primary" data-action="start-prep:'+esc(String(o.id))+'">Mulai menyiapkan →</button>','Belum ada pesanan baru.')}
    ${col('Sedang disiapkan',prep,o=>'<button class="btn" data-action="mark-ready:'+esc(String(o.id))+'">Tandai siap →</button>','Tidak ada antrean dapur.')}
    ${col('Siap disajikan',ready,null,'Belum ada yang siap. Setelah dapur menandai Siap, pesanan menunggu Acc pelayan di workspace Antar Ke Meja.')}
  </div>`
}
function advanceOrder(id,cls,status){
  const o=orders.find(x=>String(x.id)===String(id));
  if(!o){toast('Pesanan tidak ditemukan.');return}
  if(o.cls==='cancelled'){toast('Pesanan sudah dibatalkan.');return}
  const backup={cls:o.cls,status:o.status};
  o.cls=cls;o.status=status;
  if(cls==='preparing'&&!o.bomApplied)applyBom(o);
  store.orders=orders;
  if(!saveStore()){o.cls=backup.cls;o.status=backup.status;toast('Gagal menyimpan perubahan.');return}
  render(currentPage);
  toast(o.id+' → '+status+'.');
}
/* ---------- Workspace Antar Ke Meja ----------
   Alur penyajian: dapur menandai pesanan "Siap" → pesanan muncul di sini →
   pelayan meng-Acc ("Acc & antar") → makanan diantar ke meja → pelayan
   menandai "Sampai di meja" sehingga status pesanan menjadi Tersaji. */
function pelayanItems(o){
  return (o.detail&&o.detail.length)?o.detail.map(x=>'<li>'+x.qty+'× '+esc(x.name)+'</li>').join(''):'<li>'+esc(o.items||'')+'</li>';
}
function pelayanCard(o,btn){
  return '<div class="ticket"><div class="ticket-top"><span>'+esc(String(o.id))+'</span><span>'+esc(o.resTime||o.time||'')+'</span></div>'+
    '<small>'+(o.resDate?esc(fmtDate(o.resDate))+' · ':'')+esc(o.guest||'Walk-in')+' · '+esc(o.type||'')+'</small>'+
    '<ul>'+pelayanItems(o)+'</ul><span class="ticket-status">'+btn+'</span></div>';
}
function pelayanCol(title,list,btnFn,empty){
  return '<div class="kitchen-column"><h3>'+title+' <span class="nav-count">'+list.length+'</span></h3>'+
    (list.length?list.map(o=>pelayanCard(o,btnFn?btnFn(o):'')).join(''):'<div class="empty-state">'+empty+'</div>')+'</div>';
}
function pelayanPage(){
  promoteDueScheduled();
  const ready=orders.filter(o=>o.cls==='ready');
  /* data lama ber-status "Diantar" tetap tampil di kolom yang sama agar
     tidak ada pesanan hilang — statusnya langsung bisa ditandai Tersaji */
  const legacy=orders.filter(o=>o.cls==='delivering');
  const toServe=ready.concat(legacy);
  const served=orders.filter(o=>o.cls==='served');
  const prep=orders.filter(o=>o.cls==='preparing');
  const used=usedTables();
  const resList=sortedReservations().filter(r=>r.status!=='cancelled').slice(0,4);
  const resRows=resList.length?resList.map(r=>{
    const cap=tableCapacity(r.table);
    const end=endOfResLabel(r);
    return '<tr><td><b>'+esc(r.name||r.guest||'Tamu')+'</b><span class="subcell">'+esc(r.phone||'')+'</span></td>'+
    '<td>'+esc(fmtDate(r.date||''))+'<span class="subcell">'+esc(r.time||'')+(end?' – '+esc(end):'')+'</span></td>'+
    '<td>Meja '+esc(String(r.table))+'<span class="subcell">kap. '+cap+' orang</span></td>'+
    '<td>'+esc(String(r.people||r.guests||1))+' orang</td>'+
    '<td><span class="status '+(r.status==='ready'?'ready':'preparing')+'">'+(r.status==='ready'?'Terkonfirmasi':'Menunggu')+'</span></td></tr>';
  }).join('')
    :'<tr><td colspan="5" class="empty-state">Belum ada reservasi — tambah lewat halaman Reservasi.</td></tr>';
  const servedRows=served.length?served.map(o=>{
    const t=esc(String(o.table||o.guest||'-'));
    const name=esc(String(o.guest||'Tamu'));
    const items=esc((o.detail&&o.detail.length)?o.detail.map(i=>i.qty+'x '+i.name).join(', '):(o.items||'-'));
    const when=esc(String(o.servedAt?fmtHm(Number(o.servedAt)):o.time||''));
    return '<tr><td><b>'+t+'</b><span class="subcell">'+name+'</span></td>'+
      '<td>'+items+'</td>'+
      '<td>'+when+'</td>'+
      '<td><span class="status served">Tersaji</span></td></tr>';
  }).join(''):'<tr><td colspan="4" class="empty-state">Belum ada pesanan selesai diantar.</td></tr>';
  return `${heading('Antar Ke Meja','Alur disederhanakan: pesanan <b>siap dari dapur</b> → pelayan menekan <b>Acc &amp; antar</b> → langsung ditandai <b>Tersaji</b>. Tidak ada tahap "sedang diantar" agar alur kerja tidak membingungkan.','<button class="btn" data-action="refresh-pelayan"><span class="btn-icon">↻</span> Segarkan</button>')}
  <div class="stats-grid">
    ${stat('Menunggu Acc pelayan',String(ready.length),'siap dari dapur · perlu diantar','✓',ready.length?'segera antar':'lancar')}
    ${stat('Sudah tersaji',String(served.length),'selesai diantar hari ini','☑',served.length?served.length+' meja':'belum ada')}
    ${stat('Sedang dimasak',String(prep.length),'masih di dapur','♨',prep.length?prep.length+' antrean':'lancar')}
    ${stat('Meja terisi',used+' / '+tableCount(),'berdasarkan reservasi aktif','▦',resList.length+' jadwal berikutnya')}
  </div>
  <div class="kitchen-board kitchen-board-single">
    ${pelayanCol('Siap diantar',toServe,o=>o.cls==='delivering'
      ?'<button class="btn" data-action="deliver-done:'+esc(String(o.id))+'">Sampai di meja ✓</button>'
      :'<button class="btn btn-primary" data-action="serve-order:'+esc(String(o.id))+'">Acc &amp; antar ✓</button>','Tidak ada pesanan yang menunggu. Semua sudah tersaji.')}
  </div>
  <div class="panel" style="margin-top:14px"><div class="panel-head"><div><div class="panel-title">Selesai · tersaji</div><div class="panel-caption">Pesanan yang sudah diantar dan diterima tamu</div></div></div>
    <div class="table-wrap"><table><thead><tr><th>Meja / Tamu</th><th>Pesanan</th><th>Waktu</th><th>Status</th></tr></thead><tbody>${servedRows}</tbody></table></div></div>
  <div class="panel" style="margin-top:14px"><div class="panel-head"><div><div class="panel-title">Reservasi berikutnya</div><div class="panel-caption">Sambut tamu & siapkan meja sebelum pesanan diantar</div></div><button class="link-btn" data-page="reservations">Semua reservasi →</button></div>
    <div class="table-wrap"><table><thead><tr><th>Tamu</th><th>Jadwal</th><th>Meja</th><th>Orang</th><th>Status</th></tr></thead><tbody>${resRows}</tbody></table></div></div>`;
}
function endOfResLabel(r){
  const e=resEndMs(r);
  return e?fmtHm(e):'';
}

/* ---------- Sub-workspace Pelayan: KOSONGKAN MEJA ----------
   Tugas pelayan: meng-Acc meja yang sudah kosong SEBELUM durasi reservasi
   habis. Saat di-Acc, r.clearedAt diisi waktu sekarang → resEndMs() maju ke
   waktu itu, sehingga status meja langsung berubah menjadi "Tersedia" dan
   reservasi berikutnya bisa memakai meja tersebut. Semua terhubung ke data
   reservasi (bukan status meja manual). */
function resTableBusyNow(r){
  if(!r||r.status==='cancelled')return false;
  const s=resStart(r);
  if(!s)return false;
  const now=Date.now();
  const e=resEndMs(r);
  return now>=s.getTime()&&now<e;
}
/* Sisa menit meja terpakai menurut durasi terjadwal (bukan efektif) */
function resSchedRemainMin(r){
  const s=resStart(r);
  const e=resSchedEndMs(r);
  if(!s||!e)return 0;
  return Math.max(0,Math.round((e-Date.now())/60000));
}
function pelayanMejaPage(){
  const now=Date.now();
  const all=sortedReservations().filter(r=>r&&r.status!=='cancelled');
  const busy=all.filter(resTableBusyNow);                     /* meja sedang terisi (efektif) */
  const pending=busy.filter(r=>!(Number(r.clearedAt)>0));     /* menunggu Acc pelayan */
  const usedNow=usedTables();
  const free=Math.max(0,tableCount()-usedNow);
  const card=r=>{
    const rid=esc(String(r.id));
    const cap=tableCapacity(r.table);
    const already=Number(r.clearedAt)>0;
    const remain=resSchedRemainMin(r);
    const clearedAt=already?fmtHm(Number(r.clearedAt)):'';
    return '<div class="booking-card'+(already?' is-cancelled':'')+'"><div>'+
      '<b>Meja '+esc(String(r.table))+' · '+esc(r.name||'Tamu')+'</b>'+
      '<small>'+esc(String(r.guests))+' orang (kap. '+cap+')<br>'+fmtDate(r.date)+' · '+esc(String(r.time||''))+' – '+esc(endOfResLabel(r)||'')+' · sisa durasi '+remain+' menit</small>'+
      '</div><div class="booking-side">'+
      (already
        ?'<span class="status ready">Meja sudah kosong ✓</span><small class="booking-hist">Di-Acc pukul '+esc(clearedAt)+' — meja kembali Tersedia &amp; bisa dipesan lagi</small>'
        :'<span class="status preparing">Terisi</span><button class="btn btn-primary" data-action="acc-clear-table:'+rid+'" title="Tandai meja sudah kosong sebelum durasi berakhir" aria-label="Acc meja '+esc(String(r.table))+' kosong">✓ Acc Meja Kosong</button>')+
      '</div></div>';
  };
  const pendingGrid=pending.length?pending.map(card).join('')
    :'<div class="empty-block"><span class="empty-icon">⌂</span><b>Tidak ada meja yang menunggu Acc</b><small>Tidak ada reservasi yang sedang berlangsung, atau semua meja sudah di-Acc kosong.</small></div>';
  return `${heading('Kosongkan Meja','Tugas pelayan — <b>Acc meja yang sudah tamu tinggalkan</b> sebelum durasi reservasi habis. Begitu di-Acc, status meja otomatis berubah menjadi <b>Tersedia</b> dan siap dipakai reservasi berikutnya.','<button class="btn" data-action="refresh-pelayan"><span class="btn-icon">↻</span> Segarkan</button>')}
  <div class="stats-grid">${stat('Perlu di-Acc',String(pending.length),'meja terisi menunggu konfirmasi','⌂',pending.length?'segera Acc':'lancar')}${stat('Meja terisi',usedNow+' / '+tableCount(),'berdasarkan reservasi aktif','▦','')}${stat('Meja tersedia',free+' meja','siap untuk tamu berikutnya','◈','')}</div>
  <div class="panel"><div class="panel-head"><div><div class="panel-title">Meja terisi · menunggu Acc</div><div class="panel-caption">Durasi meja masih berjalan — Acc bila tamu sudah pergi agar meja bebas lebih awal</div></div></div><div class="booking-grid">${pendingGrid}</div></div>`;
}

function reservationsPage(){
  promoteDueScheduled();
  const all=sortedReservations();
  const active=all.filter(r=>r.status!=='cancelled');
  const cancelled=all.filter(r=>r.status==='cancelled');
  const waiting=active.filter(r=>r.status!=='ready').length;
  const confirmed=active.length-waiting;
  const now=Date.now();
  const usedNow=usedTables();
  const free=Math.max(0,tableCount()-usedNow);
  const today=todayIso();
  const usedToday={};active.forEach(r=>{if(String(r.date)===today)usedToday[r.table]=1});
  const near=nearestReservation(active);
  const prog=!near?inProgressReservation(active):null;
  const progFlow=prog?resFlowOf(prog):null;
  const nextStrip=near
    ? '<div class="res-next lvl-'+near.cd.level+'"><span class="res-next-icon">⏱</span><div><b>Prioritas berikutnya · '+esc(near.res.name)+'</b><small>'+fmtDate(near.res.date)+' pukul '+esc(near.res.time)+' · Meja '+esc(String(near.res.table))+' (kap. '+tableCapacity(near.res.table)+' orang) · '+esc(String(near.res.guests))+' orang'+(near.res.status==='ready'?' · DP diterima':' · menunggu DP')+'</small></div><span class="res-next-time" data-cd-time="'+(resStart(near.res)?resStart(near.res).getTime():0)+'">'+esc(near.cd.label)+'</span></div>'
    : progFlow
      ? '<div class="res-next res-next-flow lvl-soon"><span class="res-next-icon">'+progFlow.icon+'</span><div><b>'+esc(prog.name)+' · '+esc(progFlow.label)+'</b><small>'+fmtDate(prog.date)+' pukul '+esc(prog.time)+' · Meja '+esc(String(prog.table))+' (kap. '+tableCapacity(prog.table)+' orang) · '+esc(String(prog.guests))+' orang · Pesanan '+esc(progFlow.ids)+'</small></div><span class="res-next-time is-flow">'+esc(progFlow.sub)+'</span></div>'
      : active.length
        ? '<div class="res-next is-empty"><span class="res-next-icon">▦</span><div><b>Belum ada jadwal mendatang</b><small>Semua jadwal sudah lewat dari waktu sekarang — periksa status pesanannya di kartu jadwal di bawah.</small></div></div>'
        : '<div class="res-next is-empty"><span class="res-next-icon">▦</span><div><b>Belum ada jadwal mendatang</b><small>Hitung mundur reservasi muncul di sini mengikuti tanggal &amp; jam yang dipilih pelanggan.</small></div></div>';
  const grid=active.length?active.map(bookingCard).join(''):emptyResBlock();
  const histPanel=cancelled.length
    ?'<div class="panel" style="margin-top:14px"><div class="panel-head"><div><div class="panel-title">Riwayat reservasi</div><div class="panel-caption">Reservasi yang dibatalkan — <b>datanya tidak dihapus</b>, tetap tersimpan untuk arsip owner</div></div>'+(window.canPerm('reservations','delete')?'<button class="btn btn-mini btn-mini-danger" data-action="clear-res-history" title="Hapus semua riwayat reservasi yang dibatalkan" aria-label="Hapus riwayat reservasi">🗑 Hapus Riwayat Reservasi</button>':'')+'</div><div class="booking-grid">'+cancelled.map(bookingCard).join('')+'</div></div>'
    :'';
  const canManageTables=window.canPerm('tables','update');
  return `${heading('Reservasi meja','Buat jadwal booking lengkap dengan pilihan meja &amp; menu — jadwal bisa diubah, dan pembatalan hanya menandai status "Dibatalkan" tanpa menghapus data.',
    (canManageTables?'<button class="btn" data-action="tables-manage"><span class="btn-icon">▦</span> Kelola Meja</button>':'')+
    (window.canPerm('reservations','create')?'<button class="btn btn-primary" data-action="booking"><span class="btn-icon">＋</span> Reservasi baru</button>':''))}
  <div class="stats-grid">${stat('Total reservasi',active.length+' booking','Tersimpan & tersinkron dengan akun','▦','')}${stat('Menunggu DP',waiting+' booking','Link pembayaran dikirim','◷','')}${stat('DP diterima',confirmed+' booking','Terkonfirmasi otomatis','✓','')}${stat('Meja terpakai',usedNow+' meja','Sisa '+free+' dari '+tableCount()+' meja','⌂',Object.keys(usedToday).length+' meja terpakai hari ini')}</div>
  ${tableStatusPanel()}
  <div class="panel"><div class="panel-head"><div><div class="panel-title">Jadwal reservasi</div><div class="panel-caption">Urut berdasarkan tanggal &amp; jam · hitung mundur <b>Dimulai dalam …</b> berdetak tiap detik, lalu otomatis berganti jadi <b>status pesanan</b> (disiapkan dapur / sudah disajikan) begitu pesanan mulai diolah</div></div><button class="btn date-btn" data-action="date">▦ ${active.length} jadwal</button></div>${nextStrip}<div class="booking-grid">${grid}</div></div>
  ${histPanel}`
}
/* Empty state reservasi (poin 13): informasi + tombol, bukan halaman kosong */
function emptyResBlock(){
  return '<div class="empty-block"><span class="empty-icon">▦</span><b>Belum ada reservasi</b><small>Belum ada reservasi yang dibuat untuk tanggal ini. Buat jadwal baru agar meja dan dapur bisa disiapkan lebih awal.</small>'+(window.canPerm('reservations','create')?'<button class="btn btn-primary" data-action="booking"><span class="btn-icon">＋</span> Tambah Reservasi</button>':'')+'</div>';
}
/* Tampilan status meja: dihitung langsung dari data reservasi (bukan warna manual) */
function tableStatusPanel(){
  const now=Date.now(),today=todayIso();
  const list=tablesMaster();
  const chips=list.map(t=>{
    const no=Number(t.no),cap=tableCapacity(no);
    let busy=null,upcoming=null;
    activeReservations().forEach(r=>{
      if(Number(r.table)!==no)return;
      const s=resStart(r);
      if(!s)return;
      if(now>=s.getTime()&&now<resEndMs(r))busy=r;
      else if(!busy&&String(r.date)===today&&s.getTime()>now&&(!upcoming||s.getTime()<resStart(upcoming).getTime()))upcoming=r;
    });
    return '<div class="meja-chip '+(busy?'busy':'free')+'">'+(t.facility?'<span class="tbl-fac" title="'+esc(String(t.note||'Fasilitas meja'))+'">'+esc(String(t.facility))+'</span>':'')+tableFeeBadge(no)+'<b>Meja '+String(no).padStart(2,'0')+'</b><small>kap. '+cap+' orang</small><span class="tbl-badge '+(busy?'busy':'free')+'">'+(busy?'Sudah dipesan':'Tersedia')+'</span>'+(busy?'<i>'+(busy.name||'Tamu')+' · '+esc(String(busy.time||''))+'</i>':(upcoming?'<i>berikutnya '+esc(String(upcoming.time||''))+'</i>':''))+(t.facility&&t.note?'<i class="tbl-fac-note" title="'+esc(String(t.note))+'">'+esc(String(t.note))+'</i>':'')+'</div>';
  }).join('');
  const empty=list.length?'':'<div class="empty-block"><span class="empty-icon">▦</span><b>Belum ada meja</b><small>Tambahkan meja lewat tombol <b>Kelola Meja</b> di atas.</small>'+(window.canPerm('tables','update')?'<button type="button" class="btn btn-primary" data-action="tables-manage">＋ Tambah Meja</button>':'')+'</div>';
  return '<div class="panel" style="margin-bottom:14px"><div class="panel-head"><div><div class="panel-title">Status meja · saat ini</div><div class="panel-caption">Dihitung langsung dari data reservasi — hijau berarti meja siap dipakai, merah berarti sudah dipesan</div></div></div><div class="meja-grid">'+chips+'</div>'+empty+'<div class="meja-legend"><span><i class="dot free"></i> Hijau = Tersedia</span><span><i class="dot busy"></i> Merah = Tidak tersedia / sudah dipesan</span></div></div>';
}
/* ---------- Kelola Meja (modul Reservasi) ----------
   Tambah / hapus meja sesuka hati, atur kapasitas, lalu isi Fasilitas
   (VIP, VVIP, Rooftop… — teks bebas milik pemilik, OPSIONAL) beserta
   Catatan fasilitas (opsional, teks bebas) yang menjelaskan apa yang didapat
   tamu dari fasilitas tersebut. Keduanya langsung tampil di kartu meja. */
let tablesDraft=null;
/* baca isi form ke draf sebelum modal digambar ulang (tambah/hapus baris) */
function tablesReadDraft(){
  if(!tablesDraft||!modalEl)return tablesDraft||[];
  modalEl.querySelectorAll('[data-tbl-row]').forEach(row=>{
    const i=Number(row.getAttribute('data-tbl-row'));
    const t=tablesDraft[i];if(!t)return;
    const g=k=>{const el=row.querySelector('[data-tbl="'+k+'"]');return el?String(el.value||'').trim():''};
    t.no=g('no');t.capacity=g('capacity');
    t.facility=g('facility').slice(0,30);
    t.note=g('note').slice(0,120);
    t.fee=g('fee').replace(/[^\d]/g,'').slice(0,12);
  });
  return tablesDraft;
}
function tablesNextNo(){
  const used=(tablesDraft||[]).map(t=>parseInt(String(t.no),10)).filter(n=>isFinite(n));
  let n=1;while(used.indexOf(n)>=0)n++;
  return n;
}
function tablesManageHtml(){
  const list=tablesDraft||[];
  const rows=list.map((t,i)=>`<div class="tbl-manage-row" data-tbl-row="${i}">
      <label class="field"><span>No. meja</span><input class="input input-sm num-in" data-tbl="no" inputmode="numeric" min="1" value="${esc(t.no)}" aria-label="Nomor meja baris ${i+1}"></label>
      <label class="field"><span>Kapasitas (orang)</span><input class="input input-sm num-in" data-tbl="capacity" inputmode="numeric" min="1" value="${esc(t.capacity)}" aria-label="Kapasitas meja baris ${i+1}"></label>
      <label class="field"><span>Fasilitas <i class="opt-tag">opsional</i></span><input class="input input-sm" data-tbl="facility" maxlength="30" placeholder="VIP / VVIP / Rooftop" value="${esc(t.facility||'')}" aria-label="Fasilitas meja baris ${i+1}"></label>
      <label class="field"><span>Catatan fasilitas <i class="opt-tag">opsional</i></span><input class="input input-sm" data-tbl="note" maxlength="120" placeholder="Apa yang didapat tamu dari fasilitas ini" value="${esc(t.note||'')}" aria-label="Catatan fasilitas meja baris ${i+1}"></label>
      <label class="field"><span>Biaya fasilitas (Rp) <i class="opt-tag">opsional</i></span><input class="input input-sm num-in" data-tbl="fee" inputmode="numeric" min="0" placeholder="0" value="${esc(t.fee||'')}" aria-label="Biaya tambahan fasilitas meja baris ${i+1}"></label>
      <button type="button" class="link-btn danger-link tbl-manage-del" data-action="tables-del:${i}" aria-label="Hapus meja baris ${i+1}">Hapus</button>
    </div>`).join('');
  return `<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">▦</span><div><b>Kelola Meja</b><small>Tambah / hapus meja, atur kapasitas &amp; fasilitas — tersimpan otomatis</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
    <div class="tbl-manage-hint">Isian <b>Fasilitas</b>, <b>Catatan fasilitas</b> dan <b>Biaya fasilitas</b> bersifat opsional — fasilitas &amp; catatan bebas teks (mis. fasilitas <b>VVIP</b> dengan catatan <b>Privasi penuh, pelayan khusus</b>) dan langsung tampil di kartu meja, sedangkan biaya (mis. <b>10000</b> = Rp 10.000) otomatis ditambahkan ke tagihan reservasi meja tersebut.</div>
    <div class="tbl-manage-head"><span>No. meja</span><span>Kapasitas</span><span>Fasilitas</span><span>Catatan fasilitas</span><span>Biaya fasilitas</span><span></span></div>
    <div class="tbl-manage-list">${rows||'<div class="empty-state">Belum ada meja — klik <b>＋ Tambah meja</b> untuk memulai.</div>'}</div>
    <div class="tbl-manage-foot"><button type="button" class="btn btn-sm" data-action="tables-add"><span class="btn-icon">＋</span> Tambah meja</button>
      <span class="hint-inline">${list.length} meja terdaftar · nomor meja yang sudah dipakai reservasi tidak boleh dihapus</span></div>
    <div class="modal-actions"><button type="button" class="btn" data-action="close-modal">Batal</button><button type="button" class="btn btn-primary" data-action="tables-save">Simpan Meja</button></div>`;
}
function openTablesManage(){
  if(!window.canPerm('tables','update')){toast('Role Anda tidak punya izin mengelola meja.');return}
  tablesDraft=tablesMaster().map(t=>({no:String(t.no),capacity:String(t.capacity||4),facility:String(t.facility||''),note:String(t.note||''),fee:String(t.fee>0?Number(t.fee):'')}));
  openModal(tablesManageHtml(),{wide:true});
}
function tablesRedraw(){
  if(!modalEl)return;
  const box=modalEl.querySelector('.modal');
  if(box)box.innerHTML=tablesManageHtml();
}
function tablesAdd(){
  tablesReadDraft();
  if(!Array.isArray(tablesDraft))tablesDraft=[];
  tablesDraft.push({no:String(tablesNextNo()),capacity:'4',facility:'',note:'',fee:''});
  tablesRedraw();
}
function tablesDel(i){
  tablesReadDraft();
  i=Number(i);
  if(!tablesDraft||!tablesDraft[i])return;
  const no=parseInt(String(tablesDraft[i].no),10);
  const usedBy=(store.reservations||[]).filter(r=>Number(r.table)===no&&r.status!=='cancelled');
  if(usedBy.length){
    toast('Meja '+no+' masih dipakai '+usedBy.length+' reservasi aktif — batalkan dulu reservasinya sebelum menghapus.');
    return;
  }
  tablesDraft.splice(i,1);
  tablesRedraw();
  toast('Meja '+no+' dihapus dari daftar — klik Simpan Meja untuk menyimpan.');
}
function tablesSave(){
  tablesReadDraft();
  const list=tablesDraft||[];
  if(!list.length){toast('Minimal harus ada 1 meja.');return}
  const seen={},clean=[];
  for(let i=0;i<list.length;i++){
    const t=list[i];
    const no=parseInt(String(t.no).replace(/\D/g,''),10);
    if(!isFinite(no)||no<1||no>999){toast('Nomor meja pada baris '+(i+1)+' tidak valid (1–999).');return}
    if(seen[no]){toast('Nomor meja '+no+' duplikat — setiap meja harus bernomor unik.');return}
    seen[no]=1;
    const cap=parseInt(String(t.capacity).replace(/\D/g,''),10);
    if(!isFinite(cap)||cap<1||cap>500){toast('Kapasitas meja '+no+' tidak valid (1–500 orang).');return}
    const row={no:no,capacity:cap};
    const fac=String(t.facility||'').trim().slice(0,30);
    const note=String(t.note||'').trim().slice(0,120);
    const feeRaw=String(t.fee==null?'':t.fee).replace(/[^\d]/g,'');
    const fee=feeRaw?parseInt(feeRaw,10):0;
    if(!isFinite(fee)||fee<0||fee>1000000000){toast('Biaya fasilitas meja '+no+' tidak valid (angka 0 – 1.000.000.000).');return}
    if(fac)row.facility=fac;
    if(note)row.note=note;
    if(fee)row.fee=fee;
    clean.push(row);
  }
  const before=JSON.stringify(store.tables||[]);
  store.tables=clean;
  if(!saveStore()){store.tables=JSON.parse(before);toast('Gagal menyimpan data meja.');return}
  tablesDraft=null;
  closeModal();
  render('reservations',true);
  toast('Master meja tersimpan · '+clean.length+' meja'+(clean.filter(t=>t.facility).length?' · '+clean.filter(t=>t.facility).length+' punya fasilitas':'')+'.');
}
/* ---------- Menu produk: pemesanan & pembayaran ---------- */
/* ---------- Kategori & jenis produk ----------
   Kategori = kelompok besar (Makanan, Makanan ringan, Minuman, Pastry, Dessert…)
   Jenis    = rincian dalam kategori (Kopi, Non-kopi, Nasi, Teh, Kue…) */
const CATEGORIES=['Makanan','Makanan ringan','Minuman','Pastry','Dessert','Lainnya'];
function mapLegacyCat(s){
  const l=String(s||'').toLowerCase();
  if(!l)return '';
  if(/kopi|non-kopi|teh|jus|minuman|drink|milkshake|smoothie/.test(l))return 'Minuman';
  if(/roti|bread|bakery|kue|cake/.test(l))return 'Pastry';
  if(/dessert|gelato|es krim|ice cream|puding/.test(l))return 'Dessert';
  if(/ringan|snack|kudapan|keripik|fries/.test(l))return 'Makanan ringan';
  if(/makan|nasi|berat|rice|ayam|ikan|mie/.test(l))return 'Makanan';
  return '';
}
function applyCategory(p){
  if(!p)return '';
  const old=String(p.cat||'').trim();
  const exact=CATEGORIES.find(c=>c.toLowerCase()===old.toLowerCase());
  if(exact){p.cat=exact;return p.cat}
  const mapped=mapLegacyCat(old);
  if(mapped){
    if(!p.type&&old)p.type=old;   /* kategori lama ('Kopi') menjadi jenis */
    p.cat=mapped;
  }else{
    p.cat=old||'Lainnya';         /* kategori buatan sendiri tetap dipakai */
  }
  return p.cat;
}
const DEFAULT_PRODUCTS=[
  {id:'p1',name:'Kopi Susu Gula Aren',price:32000,cat:'Minuman',type:'Kopi',sold:48,stock:40,variants:[{name:'Regular'},{name:'Large',price:38000}],image:'',available:true},
  {id:'p2',name:'Matcha Latte',price:38000,cat:'Minuman',type:'Non-kopi',sold:26,stock:25,variants:[{name:'Regular'},{name:'Large',price:44000}],image:'',available:true},
  {id:'p3',name:'Croissant Butter',price:28000,cat:'Pastry',type:'Roti',sold:19,stock:12,variants:[],image:'',available:true},
  {id:'p4',name:'Nasi Ayam Kecombrang',price:52000,cat:'Makanan',type:'Nasi',sold:32,stock:15,variants:[{name:'Biasa'},{name:'Porsi besar',price:62000}],image:'',available:true},
  {id:'p5',name:'Burnt Cheesecake',price:42000,cat:'Dessert',type:'Kue',sold:14,stock:8,variants:[],image:'',available:true},
  {id:'p6',name:'Es Teh Leci',price:25000,cat:'Minuman',type:'Teh',sold:21,stock:0,variants:[],image:'',available:false}
];
let products=[];
const productById=id=>products.find(p=>p.id===id);
const productNote=p=>(p.cat||'Menu')+(p.type?' · '+p.type:'')+' · '+(p.sold||0)+' terjual';
const variantName=v=>typeof v==='string'?v:(v&&v.name)||'';
function variantPrice(p,v){
  const x=(p&&p.variants||[]).find(y=>variantName(y)===variantName(v));
  const pr=x&&typeof x==='object'?Number(x.price):0;
  return pr>0?pr:(p&&Number(p.price)||0);
}
function variantDelta(p,v){return variantPrice(p,v)-((p&&Number(p.price))||0)}
/* ---------- Stok produk OTOMATIS dari resep (BOM) ----------
   Selama produk punya resep, stoknya TIDAK diisi manual: stok = berapa
   porsi maksimal yang benar-benar bisa dibuat dari stok bahan baku di
   Persediaan (bahan yang paling cepat habis yang menentukan). Produk yang
   belum punya resep tetap memakai stok manual sampai resepnya dibuat. */
function productRecipes(pid){return (store.recipes||[]).filter(r=>String(r.productId)===String(pid)&&(r.items||[]).length>0)}
const productHasRecipe=p=>!!p&&productRecipes(p.id).length>0;
const productStockIsAuto=p=>productHasRecipe(p);
function productStock(p){
  if(!p)return 0;
  const rs=productRecipes(p.id);
  if(!rs.length)return Number(p.stock)||0;
  let max=Infinity;
  rs.forEach(r=>{const m=bomBreakdown(r).maxPortions;if(m<max)max=m});
  return isFinite(max)?Math.max(0,Math.floor(max)):0;
}
/* hook untuk modul bantu (core/insights.js, core/roles.js) yang membaca
   snapshot data sendiri — angka stoknya ikut memakai hitungan resep ini */
window.RasaProductStock=productStock;
window.RasaProductStockIsAuto=productStockIsAuto;
const isSoldOut=p=>!p||!p.available||!(productStock(p)>0);
/* Ikon produk tanpa emoji: foto produk bila ada, kalau tidak pakai inisial nama */
function productInitials(p){
  const words=String((p&&p.name)||'').trim().split(/\s+/).filter(Boolean);
  const ini=(words[0]?words[0][0]:'')+(words[1]?words[1][0]:'');
  return (ini||'R').toUpperCase();
}
function productThumb(p){
  if(p&&p.image)return '<img src="'+p.image+'" alt="'+esc(p.name||'')+'">';
  return '<span class="food-initials">'+esc(productInitials(p))+'</span>';
}
const lineKey=(id,variant)=>id+'|'+(variant||'');
const normKey=s=>String(s||'').indexOf('|')>=0?String(s):lineKey(String(s),'');
let cart={}; /* { key: {pid,variant,qty} } */
const cartLines=()=>Object.keys(cart).map(k=>{
  const c=cart[k],p=productById(c.pid);
  if(!p)return null;
  return {key:k,product:p,variant:c.variant||'',qty:c.qty,price:(Number(c.price)>0?Number(c.price):p.price),sub:(Number(c.price)>0?Number(c.price):p.price)*c.qty,label:p.name+(c.variant?' · '+c.variant:'')};
}).filter(Boolean);
const cartCount=()=>Object.keys(cart).reduce((n,k)=>n+cart[k].qty,0);
const cartTotal=()=>cartLines().reduce((n,l)=>n+l.sub,0);
const inCartQty=id=>Object.keys(cart).filter(k=>cart[k].pid===id).reduce((n,k)=>n+cart[k].qty,0);
function addToCart(id,variant,qty,price){
  const p=productById(id);if(!p)return;
  if(isSoldOut(p)){toast(p.name+' sedang habis.');return}
  qty=qty||1;
  const key=lineKey(id,variant);
  const cur=cart[key]?cart[key].qty:0;
  const stock=productStock(p);
  const room=stock-inCartQty(id);
  if(room<=0){toast('Stok '+p.name+' tinggal '+stock+'.');return}
  if(qty>room){qty=room;toast('Ditambahkan sesuai sisa stok: '+qty+'.')}
  const unit=Number(price)>0?Number(price):variantPrice(p,variant);
  cart[key]={pid:id,variant:variant||'',qty:cur+qty,price:unit};
  saveStore();
  render('menu',true);
  toast(p.name+(variant?' ('+variant+')':'')+' masuk keranjang · '+money(unit)+'.');
}
function subFromCart(key){
  const k=normKey(key);
  if(!cart[k])return;
  cart[k].qty-=1;
  if(cart[k].qty<=0)delete cart[k];
  saveStore();
  render('menu',true);
}
let pickingProduct='';
/* Opsi yang ditawarkan modal "Pilih varian".
   Selalu memuat pilihan dasar (harga normal, tanpa varian) bila menu belum
   menawarkannya — pengguna harus tetap bisa memesan versi normal, mis.
   Nasi Goreng tanpa "Spicy". Nama varian dasar (Normal/Biasa/Regular/…)
   dianggap sudah mewakili pilihan normal, jadi tidak ditambahkan dua kali. */
const BASE_VARIANT_NAMES=['normal','biasa','regular','original','standar','standard','polos','basic'];
function variantOptions(p){
  const list=(p&&p.variants||[]).map(v=>{
    const nm=String(variantName(v));
    return {name:nm,label:nm,price:variantPrice(p,v),delta:variantDelta(p,v)};
  });
  const hasBase=list.some(o=>o.name===''||BASE_VARIANT_NAMES.indexOf(o.name.trim().toLowerCase())>=0);
  if(hasBase)return list;
  return [{name:'',label:'Normal',price:Number(p&&p.price)||0,delta:0}].concat(list);
}
function openVariantPicker(id){
  const p=productById(id);if(!p)return;
  if(isSoldOut(p)){toast(p.name+' sedang habis.');return}
  if(!(p.variants||[]).length){addToCart(id,'',1);return}
  pickingProduct=id;
  const opts=variantOptions(p);
  const first=opts[0];
  const rows=opts.map((o,i)=>{
    return '<label class="pv-row'+(i===0?' on':'')+'"><input type="radio" name="pvV" value="'+esc(o.name)+'"'+(i===0?' checked':'')+'>'+
      '<span class="pv-name">'+esc(o.label)+'</span>'+
      '<span class="pv-price">'+money(o.price)+(o.delta?'<i class="'+(o.delta>0?'up':'down')+'">'+(o.delta>0?'+':'−')+money(Math.abs(o.delta))+'</i>':'')+'</span></label>';
  }).join('');
  openModal('<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">'+esc(productInitials(p))+'</span><div><b>'+esc(p.name)+'</b><small>'+esc(productNote(p))+'</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>'+
    (p.image?'<div class="modal-img"><img src="'+p.image+'" alt=""></div>':'')+
    '<span class="field-label">Pilih varian &amp; harga</span><div class="pv-list">'+rows+'</div>'+
    '<input type="hidden" id="pvVariant" value="'+esc(first.name)+'">'+
    '<div class="field-row"><label class="field"><span>Jumlah</span><input class="input" type="number" id="pvQty" min="1" max="'+Math.max(1,productStock(p))+'" value="1"></label><label class="field"><span>Sisa stok</span><input class="input" value="'+productStock(p)+'" disabled><small class="hint-inline">'+(productStockIsAuto(p)?'otomatis dari resep':'stok manual')+'</small></label></div>'+
    '<div class="pv-total">Total sementara <b id="pvTotal">'+money(first.price)+'</b></div>'+
    '<div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button><button class="btn btn-primary" data-action="add-variant:'+p.id+'">Tambah ke keranjang</button></div>');
}
function updatePvTotal(){
  const p=productById(pickingProduct);if(!p)return;
  /* varian kosong = pilihan normal (harga dasar produk), bukan varian pertama */
  const hid=document.getElementById('pvVariant');
  const sel=hid?String(hid.value||''):'';
  const q=parseInt(fieldVal('pvQty'),10)||1;
  const price=sel?variantPrice(p,sel):(Number(p.price)||0);
  const el=document.getElementById('pvTotal');
  if(el)el.textContent=money(price*q);
}
function pvPickChanged(target){
  if(!target)return;
  if(target.name==='pvV'){
    const hid=document.getElementById('pvVariant');if(hid)hid.value=target.value;
    const rows=document.querySelectorAll('.pv-row');
    rows.forEach(r=>{const i=r.querySelector('input');r.classList.toggle('on',!!(i&&i.checked))});
  }
  updatePvTotal();
}
function confirmVariant(id){
  const p=productById(id);if(!p)return;
  const variant=fieldVal('pvVariant')||'';
  const qty=parseInt(fieldVal('pvQty'),10)||1;
  const price=variantPrice(p,variant);
  closeModal();
  addToCart(id,variant,qty,price);
}

/* ---------- Kelola menu: varian, stok, foto produk + komposisi bahan baku (BOM) ---------- */
let pendingMenuImage='';
let menuBomDraft=[];
function autoSkuFor(name){
  const words=String(name||'PRD').trim().toUpperCase().replace(/[^A-Z0-9\s]/g,'').split(/\s+/).filter(Boolean);
  const code=(words.length>=3?words.slice(0,3).map(w=>w[0]).join(''):(words.join('').slice(0,3)||'PRD'));
  const num=String((products.length+1)).padStart(3,'0');
  return code+'-'+num;
}
function menuBomRowHtml(it,i){
  const curInv=it.invId?invById(it.invId):null;
  const invOpts=store.inventory.map(x=>
    '<option value="'+esc(String(x.id))+'"'+(String(it.invId)===String(x.id)?' selected':'')+'>'+esc(x.name)+' ('+esc(x.unit)+')</option>'
  ).join('');
  const units=curInv?compatibleUnits(curInv.unit):[{v:'g',l:'Gram'},{v:'ml',l:'ml'},{v:'pcs',l:'Pcs'}];
  const activeU=it.u||(curInv?defaultRecipeUnit(curInv.unit):'g');
  const unitOpts=units.map(u=>'<option value="'+esc(u.v)+'"'+(unitKey(u.v)===unitKey(activeU)?' selected':'')+'>'+esc(u.l)+'</option>').join('');
  const m=recipeItemMetrics(Object.assign({},it,{u:activeU}));
  return '<div class="mbom-row" data-mbom-row="'+i+'">'+
    '<select class="input input-sm" data-mbom-inv="'+i+'" aria-label="Pilih bahan baku"><option value="">— Pilih bahan baku —</option>'+invOpts+'</select>'+
    '<input class="input input-sm num-in" data-mbom-qty="'+i+'" inputmode="decimal" placeholder="0" value="'+(m.dispQty?fmtQty(m.dispQty):'')+'" aria-label="Takaran">'+
    '<select class="input input-sm" data-mbom-unit="'+i+'" aria-label="Satuan takaran">'+unitOpts+'</select>'+
    '<div class="mbom-waste-wrap"><input class="input input-sm num-in" data-mbom-waste="'+i+'" inputmode="decimal" placeholder="0" value="'+(m.waste||0)+'" aria-label="Susut persen"><span>%</span></div>'+
    '<span class="mbom-sub" data-mbom-sub="'+i+'">'+money(Math.round(m.subtotal))+'</span>'+
    '<button type="button" class="icon-x" data-action="menu-bom-remove:'+i+'" aria-label="Hapus bahan">×</button>'+
  '</div>';
}
function menuBomSummaryHtml(priceOverride){
  const valid=menuBomDraft.filter(it=>it&&it.invId&&Number(it.qty)>0);
  const bd=bomBreakdown({items:valid,yield:1});
  const price=priceOverride!=null?priceOverride:(parseInt(fieldVal('mfPrice'),10)||0);
  const hpp=Math.round(bd.hppPer);
  const gp=price-hpp;
  const margin=price>0?(gp/price*100):0;
  const mCls=marginCls(price,gp);
  return '<div class="mbom-summary" id="menuBomSummary">'+
    '<div><span>HPP Bahan / Porsi</span><b>'+money(hpp)+'</b></div>'+
    '<div><span>Estimasi Laba Kotor</span><b class="'+(gp>=0?'pos':'neg')+'">'+(price?money(gp):'—')+'</b></div>'+
    '<div><span>Margin Laba</span>'+(price&&valid.length?'<span class="bom-margin-pill '+mCls+'">'+margin.toFixed(1).replace('.',',')+'%</span>':'<b>—</b>')+'</div>'+
  '</div>';
}
function menuBomSectionHtml(p){
  if(!window.canPerm('recipes','read'))return '';
  const canEditBom=window.canPerm('recipes','update');
  const hasInv=store.inventory.length>0;
  const rows=menuBomDraft.length
    ? menuBomDraft.map((it,i)=>menuBomRowHtml(it,i)).join('')
    : '<div class="mbom-empty">'+(hasInv?'Belum ada takaran bahan baku. Klik <b>+ Tambah Bahan</b> untuk menentukan komposisi (mis. 18 gr kopi, 150 ml susu, 1 ml sirup).':'Belum ada bahan di Persediaan. Tambahkan bahan baku terlebih dahulu di halaman <b>Persediaan</b>.')+'</div>';
  return '<div class="mbom-box">'+
    '<div class="mbom-head">'+
      '<div><b>Komposisi Bahan Baku &amp; Takaran</b><small>Otomatis tampil di Dapur, memotong stok saat dipesan &amp; menghitung margin laba</small></div>'+
      (p&&canEditBom?'<button type="button" class="link-btn" data-action="menu-open-studio:'+esc(String(p.id))+'">Buka Studio Resep →</button>':'')+
    '</div>'+
    (menuBomDraft.length?'<div class="mbom-cols"><span>Nama Bahan</span><span>Takaran</span><span>Satuan</span><span>Susut</span><span style="text-align:right">Subtotal</span><span></span></div>':'')+
    '<div class="mbom-list" id="menuBomList">'+rows+'</div>'+
    (canEditBom&&hasInv?'<div class="mbom-foot"><button type="button" class="btn btn-sm" data-action="menu-bom-add">＋ Tambah Bahan Baku</button></div>':'')+
    menuBomSummaryHtml(p?Number(p.price)||0:0)+
  '</div>';
}
function refreshMenuBomLive(){
  if(!modalEl)return;
  menuBomDraft.forEach((it,i)=>{
    const subEl=modalEl.querySelector('[data-mbom-sub="'+i+'"]');
    if(subEl){
      const m=recipeItemMetrics(it);
      subEl.textContent=money(Math.round(m.subtotal));
    }
  });
  const box=modalEl.querySelector('#menuBomSummary');
  if(box){
    const tmp=document.createElement('div');
    tmp.innerHTML=menuBomSummaryHtml(parseInt(fieldVal('mfPrice'),10)||0);
    if(tmp.firstChild)box.replaceWith(tmp.firstChild);
  }
}
function menuBomSyncRow(i){
  const it=menuBomDraft[i];
  if(!it||!modalEl)return;
  const invSel=modalEl.querySelector('[data-mbom-inv="'+i+'"]');
  const qtyEl=modalEl.querySelector('[data-mbom-qty="'+i+'"]');
  const unitSel=modalEl.querySelector('[data-mbom-unit="'+i+'"]');
  const wasteEl=modalEl.querySelector('[data-mbom-waste="'+i+'"]');
  if(invSel)it.invId=String(invSel.value||'');
  const x=it.invId?invById(it.invId):null;
  const chosenU=(unitSel&&unitSel.value)|| (x?defaultRecipeUnit(x.unit):'g');
  it.u=chosenU;
  const rawDisp=qtyEl?parseAmount(qtyEl.value):0;
  if(x&&isFinite(rawDisp)&&rawDisp>0){
    const f=unitConvert(chosenU,x.unit);
    it.qty=roundQ(rawDisp*(f||1));
  }else{
    it.qty=0;
  }
  const w=wasteEl?parseAmount(wasteEl.value):0;
  it.waste=(isFinite(w)&&w>=0&&w<=99)?w:0;
  refreshMenuBomLive();
}
function menuBomInvChanged(i){
  const it=menuBomDraft[i];
  if(!it||!modalEl)return;
  const invSel=modalEl.querySelector('[data-mbom-inv="'+i+'"]');
  it.invId=String(invSel?invSel.value:'');
  const x=it.invId?invById(it.invId):null;
  it.u=x?defaultRecipeUnit(x.unit):'g';
  const unitSel=modalEl.querySelector('[data-mbom-unit="'+i+'"]');
  if(unitSel&&x){
    unitSel.innerHTML=compatibleUnits(x.unit).map(u=>'<option value="'+esc(u.v)+'"'+(unitKey(u.v)===unitKey(it.u)?' selected':'')+'>'+esc(u.l)+'</option>').join('');
  }
  menuBomSyncRow(i);
}
function menuBomAdd(){
  if(!store.inventory.length){toast('Tambahkan bahan baku di Persediaan terlebih dahulu.');return}
  const used=menuBomDraft.map(it=>String(it.invId||''));
  const next=store.inventory.find(x=>used.indexOf(String(x.id))<0)||store.inventory[0];
  const u=defaultRecipeUnit(next.unit);
  const f=unitConvert(u,next.unit)||1;
  const defDisp=(unitKey(u)==='g'||unitKey(u)==='ml')?10:1;
  menuBomDraft.push({invId:String(next.id),u:u,qty:roundQ(defDisp*f),waste:0});
  const list=modalEl&&modalEl.querySelector('#menuBomList');
  if(list){
    const box=list.closest('.mbom-box');
    const p=modalCtx&&modalCtx!=='new'?productById(modalCtx):null;
    if(box){
      const tmp=document.createElement('div');
      tmp.innerHTML=menuBomSectionHtml(p);
      if(tmp.firstChild)box.replaceWith(tmp.firstChild);
    }
    refreshMenuBomLive();
    const lastQty=modalEl.querySelector('[data-mbom-qty="'+(menuBomDraft.length-1)+'"]');
    if(lastQty){lastQty.focus();lastQty.select()}
  }
}
function menuBomRemove(i){
  menuBomDraft.splice(Number(i)||0,1);
  const box=modalEl&&modalEl.querySelector('.mbom-box');
  const p=modalCtx&&modalCtx!=='new'?productById(modalCtx):null;
  if(box){
    const tmp=document.createElement('div');
    tmp.innerHTML=menuBomSectionHtml(p);
    if(tmp.firstChild)box.replaceWith(tmp.firstChild);
  }
  refreshMenuBomLive();
}
function menuFormBody(p){
  const variants=(p&&p.variants||[]).map(v=>variantName(v)+(typeof v==='object'&&Number(v.price)>0?':'+v.price:'')).join(', ');
  const preview=p&&p.image?p.image:'';
  const catOpts=CATEGORIES.concat(products.map(x=>x.cat).filter(c=>c&&CATEGORIES.indexOf(c)<0)).filter((v,i,a)=>a.indexOf(v)===i);
  const typeOpts=['Kopi','Non-kopi','Teh','Jus','Nasi','Ayam','Ikan','Mie','Roti','Kue','Snack'].concat(products.map(x=>x.type).filter(Boolean)).filter((v,i,a)=>a.indexOf(v)===i);
  const r=p?recipeOf(p.id):null;
  const sku=(p&&p.sku)||(r&&r.sku)||'';
  /* Produk ber-resep: stok TIDAK diisi manual — dihitung otomatis dari
     berapa porsi yang bisa dibuat dari stok bahan baku (lihat productStock). */
  const autoStock=!!(p&&productStockIsAuto(p));
  const stockField=autoStock
    ? '<label class="field"><span>Jumlah stok</span><input class="input" type="number" id="mfStock" min="0" value="'+productStock(p)+'" readonly aria-readonly="true"><small class="hint-inline">Otomatis dari resep · takaran bahan baku di bawah</small></label>'
    : '<label class="field"><span>Jumlah stok</span><input class="input" type="number" id="mfStock" min="0" value="'+(p?(p.stock||0):'')+'" placeholder="20"><small class="hint-inline">Manual · atur resep supaya stok ikut dihitung otomatis</small></label>';
  return '<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">'+(p?esc(productInitials(p)):'＋')+'</span><div><b>'+(p?'Ubah menu &amp; resep':'Tambah menu baru')+'</b><small>Detail produk, foto, takaran bahan baku &amp; estimasi margin</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>'+
    '<div class="mf-grid">'+
      '<div class="mf-fields">'+
        '<div class="field-row"><label class="field"><span>Kategori</span><input class="input" id="mfCat" list="mfCatList" maxlength="20" placeholder="Minuman" value="'+esc(p?p.cat:'')+'"></label>'+
        '<label class="field"><span>Jenis</span><input class="input" id="mfType" list="mfTypeList" maxlength="20" placeholder="Kopi" value="'+esc(p?(p.type||''):'')+'"></label></div>'+
        '<div class="field-row"><label class="field"><span>Nama produk</span><input class="input" id="mfName" maxlength="44" placeholder="Contoh: Nasi Goreng Spesial" value="'+esc(p?p.name:'')+'"></label>'+
        '<label class="field"><span>SKU (opsional)</span><input class="input" id="mfSku" maxlength="24" placeholder="Contoh: KSA-001" value="'+esc(sku)+'"></label></div>'+
        '<div class="field-row"><label class="field"><span>Harga jual (Rp)</span><input class="input" type="number" id="mfPrice" min="0" step="500" value="'+(p?p.price:'')+'" placeholder="25000"></label>'+
        stockField+'</div>'+
        '<label class="field"><span>Varian &amp; harga (pisahkan koma, format Nama:harga)</span><input class="input" id="mfVariants" maxlength="70" placeholder="Regular, Large:38000" value="'+esc(variants)+'"></label>'+
        '<label class="field"><span>Status penjualan</span><select class="input" id="mfStatus"><option value="on"'+(!p||p.available?' selected':'')+'>Tersedia</option><option value="off"'+(p&&!p.available?' selected':'')+'>Habis / nonaktif</option></select></label>'+
        '<datalist id="mfCatList">'+catOpts.map(c=>'<option value="'+esc(c)+'">').join('')+'</datalist>'+
        '<datalist id="mfTypeList">'+typeOpts.map(t=>'<option value="'+esc(t)+'">').join('')+'</datalist>'+
      '</div>'+
      '<div class="mf-media">'+
        '<span class="field-label">Foto produk</span>'+
        '<div class="mf-photo">'+(preview?'<img id="mfPreview" src="'+preview+'" alt="">':'<img id="mfPreview" alt="" style="display:none">')+'<span class="mf-photo-empty" id="mfPreviewEmpty"'+(preview?' style="display:none"':'')+'>＋</span></div>'+
        '<label class="btn mf-pick" for="mfImage"><span class="btn-icon">▣</span> Pilih gambar</label>'+
        '<input type="file" id="mfImage" accept="image/*" hidden>'+
        '<button class="btn btn-ghost" data-action="remove-menu-image">Hapus gambar</button>'+
        '<small>Foto dipotong jadi persegi 360px agar seragam dan ringan.</small>'+
      '</div>'+
    '</div>'+
    menuBomSectionHtml(p||null)+
    '<div class="modal-actions">'+(p?'<button class="btn btn-danger" data-action="delete-menu:'+p.id+'">Hapus menu</button>':'')+'<button class="btn" data-action="close-modal">Batal</button><button class="btn btn-primary" data-action="save-menu:'+(p?p.id:'new')+'">Simpan menu</button></div>';
}
function openMenuForm(id){
  const p=id&&id!=='new'?productById(id):null;
  modalCtx=p?String(p.id):'new';
  pendingMenuImage=p?(p.image||''):'';
  const r=p?recipeOf(p.id):null;
  menuBomDraft=(r&&r.items)?r.items.filter(it=>it&&it.invId).map(it=>({
    invId:String(it.invId),qty:Number(it.qty)||0,
    u:it.u?String(it.u):((invById(it.invId)||{}).unit||''),
    waste:Number(it.waste)||0,kind:it.kind||'',v:it.v||''
  })):[];
  openModal(menuFormBody(p||null),{wide:true});
  const n=document.getElementById('mfName');if(n)n.focus();
}
function handleMenuImage(file){
  if(!file)return;
  if(!/^image\//.test(file.type)){toast('Pilih file gambar (JPG atau PNG).');return}
  if(file.size>8*1024*1024){toast('Ukuran gambar maksimal 8 MB.');return}
  const reader=new FileReader();
  reader.onload=e=>cropSquare(e.target.result,360,url=>{
    pendingMenuImage=url;
    const pv=document.getElementById('mfPreview');
    if(pv){pv.src=url;pv.style.display='block'}
    const ph=document.getElementById('mfPreviewEmpty');if(ph)ph.style.display='none';
    toast('Foto siap — jangan lupa klik Simpan menu.');
  });
  reader.onerror=()=>toast('File gagal dibaca.');
  reader.readAsDataURL(file);
}
function saveMenu(id){
  const name=fieldVal('mfName');
  const sku=fieldVal('mfSku').slice(0,24);
  const price=parseInt(fieldVal('mfPrice'),10);
  const p0=(id&&id!=='new')?productById(id):null;
  /* stok produk ber-resep TIDAK diinput manual — dipakai nilai hasil hitung resep */
  const autoStock=!!(p0&&productStockIsAuto(p0));
  const stock=autoStock?productStock(p0):parseInt(fieldVal('mfStock'),10);
  if(!name){toast('Nama produk wajib diisi.');return}
  if(isNaN(price)||price<0){toast('Harga tidak valid.');return}
  if(!autoStock&&(isNaN(stock)||stock<0)){toast('Jumlah stok tidak valid.');return}
  /* sinkronkan baris takaran bahan baku dari modal menu */
  menuBomDraft.forEach((_,idx)=>menuBomSyncRow(idx));
  const bomItems=menuBomDraft.filter(it=>it&&it.invId&&Number(it.qty)>0).map(it=>{
    const o={invId:String(it.invId),qty:roundQ(it.qty)};
    if(it.u)o.u=String(it.u).slice(0,10);
    if(Number(it.waste)>0)o.waste=Number(it.waste);
    if(it.kind)o.kind=String(it.kind);
    if(it.v)o.v=String(it.v);
    return o;
  });
  const variants=fieldVal('mfVariants').split(',').map(s=>s.trim()).filter(Boolean).map(s=>{
    const bits=s.split(':');
    const nm=(bits[0]||'').trim().slice(0,18);
    if(!nm)return null;
    let pr=0;
    if(bits.length>1){const n=parseInt(bits.slice(1).join(':'),10);pr=isNaN(n)||n<0?0:n}
    return {name:nm,price:pr};
  }).filter(Boolean).slice(0,6);
  const rawCat=(fieldVal('mfCat')||'').trim();
  const catExact=CATEGORIES.find(c=>c.toLowerCase()===rawCat.toLowerCase());
  const data={
    name:name,sku:sku,price:price,stock:stock,variants:variants,
    cat:catExact||rawCat||'Lainnya',
    type:(fieldVal('mfType')||'').trim().slice(0,20),
    available:fieldVal('mfStatus')!=='off',
    image:pendingMenuImage
  };
  const isNew=(id==='new'||!id);
  let backup=null,targetId=String(id||'');
  if(isNew){targetId='m'+Date.now();products.push(Object.assign({id:targetId,sold:0},data))}
  else{const p=productById(id);if(!p){closeModal();toast('Produk tidak ditemukan.');return}backup=Object.assign({},p);Object.assign(p,data);targetId=String(p.id)}
  store.products=products;
  /* simpan/perbarui resep bahan baku bila diisi langsung dari form menu */
  let bomSaved=false;
  if(window.canPerm('recipes','update')&&bomItems.length){
    /* utamakan resep tanpa varian (resep umum produk) supaya resep per-varian tidak tertimpa */
    let ri=store.recipes.findIndex(r=>String(r.productId)===String(targetId)&&!r.variant);
    if(ri<0)ri=store.recipes.findIndex(r=>String(r.productId)===String(targetId));
    const existing=ri>=0?store.recipes[ri]:null;
    const subItems=existing?(existing.items||[]).filter(x=>x&&x.sub):[];
    const mergedItems=bomItems.concat(subItems);
    const rec=Object.assign({},existing||{id:rid('rc'),productId:targetId,version:'v1.0',active:true},{items:mergedItems});
    if(sku)rec.sku=sku;
    if(ri>=0)store.recipes[ri]=rec;else store.recipes.push(rec);
    if(!Array.isArray(store.recipeLog))store.recipeLog=[];
    store.recipeLog.push({id:rid('rl'),productId:targetId,t:Date.now(),items:mergedItems.slice(),
      yield:recipeYield(rec),by:actorName(),note:existing?'Memperbarui takaran dari Menu':'Membuat resep dari Menu'});
    if(store.recipeLog.length>500)store.recipeLog=store.recipeLog.slice(-500);
    bomSaved=true;
  }
  /* stok produk ber-resep = hasil hitung resep — selalu dicerminkan ke p.stock
     supaya modul bantu (Alert Center, dashboard staf) ikut melihat angka yang sama */
  if(autoStock){const pp=productById(targetId);if(pp)pp.stock=productStock(pp)}
  if(!saveStore()){toast('Gagal menyimpan — penyimpanan browser penuh.');if(isNew)products.pop();else Object.assign(productById(id),backup);return}
  menuBomDraft=[];
  closeModal();render('menu');
  toast((isNew?('Menu '+name+' ditambahkan'):('Menu '+name+' diperbarui'))+(bomSaved?' · resep '+bomItems.length+' bahan tersimpan.':''));
}
function deleteMenu(id){
  const i=products.findIndex(p=>p.id===id);
  if(i<0){closeModal();return}
  const name=products[i].name;
  products.splice(i,1);
  store.products=products;
  Object.keys(cart).forEach(k=>{if(cart[k].pid===id)delete cart[k]});
  if(!saveStore()){toast('Gagal menyimpan perubahan.');return}
  closeModal();render('menu');
  toast('Menu '+name+' dihapus.');
}
function clearMenuImage(){
  pendingMenuImage='';
  const pv=document.getElementById('mfPreview');
  if(pv){pv.removeAttribute('src');pv.style.display='none'}
  const ph=document.getElementById('mfPreviewEmpty');if(ph)ph.style.display='block';
}

/* ---------- Kosongkan semua data pesanan ---------- */
function askClearOrders(){
  const n=orders.length;
  if(!n){toast('Daftar pesanan sudah kosong.');return}
  openModal('<div class="modal-head"><span class="provider-mark" style="--pm:#8a3324">🗑</span><div><b>Kosongkan semua pesanan?</b><small>'+n+' pesanan dikosongkan dari workspace ini saja</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>'+
    '<p class="modal-text">Riwayat pada halaman <b>Pesanan</b> dan antrean <b>Kitchen display</b> akan dikosongkan (dipindahkan ke arsip). Data pada workspace <b>Ringkasan</b> — penjualan, rata-rata transaksi, channel, dan daftar pesanan terbaru — <b>tidak ikut terhapus</b> dan tetap tersimpan. Untuk menghapus semuanya, gunakan tombol <b>↺ Reset Data</b> di Ringkasan. Tindakan ini tidak bisa dibatalkan.</p>'+
    '<div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button><button class="btn btn-danger" data-action="confirm-clear-orders">Ya, kosongkan</button></div>');
}
function clearOrders(){
  if(!orders.length){closeModal();toast('Daftar pesanan sudah kosong.');return}
  const backup=orders.slice();
  const archBackup=archivedOrders().slice();
  store.archive=archBackup.concat(orders); /* riwayat disimpan sebagai arsip ringkasan */
  orders.length=0; /* array yang sama dengan store.orders */
  store.orders=orders;
  if(!saveStore()){orders.push.apply(orders,backup);store.archive=archBackup;toast('Gagal menyimpan.');return}
  closeModal();
  render(currentPage);
  toast('Workspace Pesanan & dapur dikosongkan · data Ringkasan tetap tersimpan.');
}

/* ---------- Segarkan ringkasan ---------- */
function refreshDashboard(){
  store=loadStore();          /* baca ulang data terbaru dari perangkat */
  orders=store.orders;
  products=store.products;
  cart=store.cart||{};
  render('overview');
  if(window.RasaSync&&window.RasaSync.enabled){
    window.RasaSync.pull().then(()=>toast('Ringkasan disegarkan dari server · '+nowHM()));
  }else{
    toast('Ringkasan disegarkan · '+nowHM());
  }
}
/* ---------- Reset data (verifikasi 2 langkah) ---------- */
function askResetData(){
  const n=orders.length;
  openModal('<div class="modal-head"><span class="provider-mark" style="--pm:#8a3324">↺</span><div><b>Reset data operasional?</b><small>Langkah verifikasi 1 dari 2</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>'+
    '<p class="modal-text">Reset akan mengembalikan <b>semua data</b> ke kondisi awal: <b>penjualan kembali Rp 0</b> ('+n+' pesanan &amp; arsip dihapus, lalu dihitung ulang dari nol), <b>'+(store.reservations||[]).length+' reservasi</b>, <b>'+products.length+' menu</b> (termasuk foto &amp; varian), keranjang, serta pengaturan nama restoran, foto profil, dan tautan akun. Tema tampilan warna pilihan Anda tetap dipertahankan.</p>'+
    '<p class="modal-note">Belum ada yang dihapus — klik <b>Lanjutkan</b> bila ingin melanjutkan ke verifikasi terakhir.</p>'+
    '<div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button><button class="btn btn-danger" data-action="reset-step1">Lanjutkan</button></div>');
}
function askResetConfirm(){
  openModal('<div class="modal-head"><span class="provider-mark" style="--pm:#8a3324">⚠</span><div><b>Yakin direset permanen?</b><small>Langkah verifikasi 2 dari 2</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>'+
    '<p class="modal-text">Ini konfirmasi terakhir. Seluruh data operasional akan <b>terhapus permanen</b>, penjualan <b>dimulai lagi dari Rp 0</b> dan dihitung ulang sejak awal. Tindakan ini tidak bisa dibatalkan.</p>'+
    '<div class="modal-actions"><button class="btn" data-action="close-modal">Batalkan reset</button><button class="btn btn-danger" data-action="confirm-reset">Ya, reset sekarang</button></div>');
}
function resetAllData(){
  const keepTheme=(store&&store.theme)||'espresso';
  let backup=null;
  try{backup=localStorage.getItem(STORE_KEY)}catch(e){}
  try{localStorage.removeItem(STORE_KEY)}catch(e){}
  store=freshStore();          /* kembali ke kondisi baru — semua data kosong */
  store.theme=keepTheme;       /* tema tampilan tetap dipakai */
  orders=store.orders;
  products=store.products;
  cart=store.cart||{};
  if(!saveStore()){
    if(backup){try{localStorage.setItem(STORE_KEY,backup)}catch(e){}}
    store=loadStore();orders=store.orders;products=store.products;cart=store.cart||{};
    applyTheme();
    closeModal();toast('Gagal menyimpan reset — data lama dipulihkan.');return;
  }
  applyTheme();
  currentPage='overview';
  closeModal();
  render('overview');
  toast('Data direset — semua data kembali kosong seperti baru dibuka.');
}
function nextOrderId(){
  let max=1000;
  historyOrders().forEach(o=>{const n=parseInt(String(o.id).replace(/\D/g,''),10);if(isFinite(n)&&n>max)max=n});
  return '#RS-'+(max+1);
}
function nowHM(){const d=new Date();return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')}
function cartBar(){
  const lines=cartLines();if(!lines.length)return '';
  const n=cartCount();
  const rows=lines.map(l=>'<div class="cart-line"><span class="cart-line-name" title="'+esc(l.label)+'">'+l.qty+'× '+esc(l.label)+'</span><span class="cart-line-sub">'+money(l.sub)+'</span><button class="cart-line-x" data-action="remove-line:'+l.key+'" title="Buang dari keranjang" aria-label="Buang '+esc(l.label)+'">×</button></div>').join('');
  return '<div class="cart-bar"><div class="cart-bar-info"><b>'+n+' item dipilih</b><span>Total '+money(cartTotal())+'</span></div>'+
    '<div class="cart-lines">'+rows+'</div>'+
    '<div class="cart-bar-actions"><button class="btn btn-ghost" data-action="clear-cart">Buang keranjang</button><button class="btn btn-primary" data-action="checkout">Lihat keranjang &amp; bayar →</button></div></div>';
}
function removeLine(key){
  const k=normKey(key);
  if(!cart[k]){toast('Item sudah tidak ada di keranjang.');return}
  const p=productById(cart[k].pid);
  delete cart[k];
  saveStore();
  render('menu',true);
  toast((p?p.name:'Item')+' dibuang dari keranjang.');
}
function clearCart(){
  if(!cartCount()){toast('Keranjang sudah kosong.');return}
  cart={};
  saveStore();
  render('menu',true);
  toast('Keranjang dikosongkan.');
}
function productCard(p){
  const out=isSoldOut(p);
  const qty=inCartQty(p.id);
  const variants=p.variants||[];
  let control;
  if(out){control='<span class="status pending">Habis</span>'}
  else if(variants.length){
    control=(qty?'<span class="picked">✓ '+qty+' di keranjang</span>':'')+'<button class="btn btn-add" data-action="pick-variant:'+p.id+'">＋ Pilih varian</button>';
  }
  else if(qty>0){
    const k=lineKey(p.id,'');
    control='<div class="stepper"><button class="step" data-action="cart-sub:'+k+'" aria-label="Kurangi">−</button><b>'+qty+'</b><button class="step" data-action="cart-add:'+k+'" aria-label="Tambah">＋</button></div>';
  }
  else{control='<button class="btn btn-add" data-action="cart-add:'+p.id+'">＋ Tambah</button>'}
  const st=productStock(p);
  const badge=out?'<span class="status pending">Habis</span>':'<span class="avail yes">Tersedia</span><span class="stock-badge" title="'+(productStockIsAuto(p)?'Dihitung otomatis dari resep &amp; stok bahan baku':'Stok manual')+'">Stok '+st+(productStockIsAuto(p)?' ·auto':'')+'</span>';
  const rec=window.canPerm('recipes','read')?recipeOf(p.id):null;
  let bomChip='';
  if(rec&&(rec.items||[]).length){
    /* Angka kartu produk memakai recipeEconomics yang sama dengan Studio
       (varian '' = tampilan default studio) → HPP & margin identik dengan
       Simulasi Biaya & HPP (Real-time), termasuk desimal marginnya. */
    const eco=recipeEconomics(rec,'',Number(p.price)||0);
    const pr=eco.price,mg=eco.margin,mc=marginCls(pr,eco.gp);
    bomChip='<div class="product-bom-bar"><span class="pbm-hpp">HPP '+money(eco.hpp)+'</span>'+(pr?'<span class="bom-margin-pill sm '+mc+'">Margin '+mg.toFixed(1).replace('.',',')+'%</span>':'')+
      (window.canPerm('recipes','update')?'<button class="pbm-link" data-action="menu-open-studio:'+esc(String(p.id))+'">Resep ('+rec.items.length+') →</button>':'')+'</div>';
  }else if(window.canPerm('recipes','update')){
    bomChip='<div class="product-bom-bar empty"><button class="pbm-link" data-action="menu-open-studio:'+esc(String(p.id))+'">＋ Atur resep &amp; takaran</button></div>';
  }
  const hay=esc(searchHay(p));
  return '<div class="product-card'+(out?' sold-out':'')+'" data-search="'+hay+'">'+
    '<div class="product-row"><div class="food-icon">'+productThumb(p)+'</div>'+
    '<div class="product-info"><b>'+esc(p.name)+'</b><small>'+esc(productNote(p))+'</small>'+
    (variants.length?'<div class="variant-chips">'+variants.map(v=>{const nm=variantName(v),d=variantDelta(p,v);return '<span class="vchip">'+esc(nm)+(d?'<b class="'+(d>0?'up':'down')+'">'+(d>0?'+':'−')+money(Math.abs(d))+'</b>':'')+'</span>'}).join('')+'</div>':'')+'</div>'+
    '<div class="product-side"><div class="product-price">'+money(p.price)+'</div>'+(window.canPerm('menu','update')?'<button class="chip-edit" data-action="edit-menu:'+p.id+'" title="Ubah menu" aria-label="Ubah '+esc(p.name)+'">✎</button>':'')+'</div></div>'+
    bomChip+
    '<div class="product-actions"><span class="product-meta">'+badge+'</span>'+control+'</div>'+
  '</div>';
}
function receiptRows(lines){
  return lines.map(l=>'<div class="receipt-row"><span>'+l.qty+'× '+esc(l.label||l.name||(l.product&&l.product.name)||'')+'</span><b>'+money(l.sub!=null?l.sub:(l.price*l.qty))+'</b></div>').join('');
}
function openCheckout(){
  const lines=cartLines();
  if(!lines.length){toast('Keranjang masih kosong. Pilih menu dulu.');return}
  openModal('<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">⌗</span><div><b>Keranjang & pembayaran</b><small>'+cartCount()+' item dari menu produk</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>'+
    '<div class="receipt">'+receiptRows(lines)+'<div class="receipt-total"><span>Total bayar</span><b id="coTotal">'+money(cartTotal())+'</b></div></div>'+
    '<label class="field"><span>Nama pembeli</span><input class="input" id="coName" maxlength="40" placeholder="Nama Anda (opsional)" autocomplete="off"></label>'+
    '<div class="field-row">'+
      '<label class="field"><span>Jenis pesanan</span><select class="input" id="coType"><option>Makan di Tempat</option><option>Bawa Pulang</option></select></label>'+
      '<label class="field"><span>Nomor meja</span><input class="input" id="coTable" maxlength="12" placeholder="Opsional — mis. 7" autocomplete="off"><small class="fee-hint" id="coTableFee" hidden></small></label>'+
    '</div>'+
    '<label class="field"><span>Metode pembayaran</span><select class="input" id="coMethod"><option>QRIS</option><option>Tunai di kasir</option><option>Kartu debit / kredit</option><option>E-wallet (GoPay / OVO)</option></select></label>'+
    '<div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button><button class="btn btn-primary" data-action="pay-now" id="coPayBtn">Bayar '+money(cartTotal())+'</button></div>'+
    '<small class="modal-note">Pembayaran pada prototipe ini disimulasikan — tidak ada uang yang benar-benar dipotong. Struk pelanggan terbit otomatis setelah pembayaran berhasil.</small>');
  const n=document.getElementById('coName');if(n)n.focus();
  coTableFeeHint();
}
/* Hint biaya fasilitas di modal kasir: begitu nomor meja yang diketik cocok
   dengan meja berfasilitas, ringkasan & tombol Bayar ikut menambah biayanya. */
function coTableFeeHint(){
  const hint=document.getElementById('coTableFee');
  const btn=document.getElementById('coPayBtn');
  const tot=document.getElementById('coTotal');
  if(!hint)return;
  const t=tableMetaFromInput(fieldVal('coTable'));
  const f=tableFeeFor(fieldVal('coTable'));
  const base=cartTotal();
  if(tot)tot.textContent=money(base+f);
  if(btn)btn.textContent='Bayar '+money(base+f);
  if(!f||!t){hint.hidden=true;hint.textContent='';return}
  const fac=t.facility?String(t.facility):'Fasilitas';
  hint.hidden=false;
  hint.textContent='Meja '+t.no+' · '+fac+' · '+money(f)+' akan ditambahkan ke total';
}
/* Kolom "Diskon (Rp)" & "Uang diterima (Rp)" dihapus dari modal
   Keranjang & pembayaran: total yang dibayar selalu total keranjang,
   tanpa potongan manual dan tanpa input uang diterima. */
function payNow(){
  const lines=cartLines();
  if(!lines.length){closeModal();toast('Keranjang kosong.');return}
  if(!modalEl)return;
  const name=fieldVal('coName')||'Tamu';
  const method=fieldVal('coMethod')||'QRIS';
  const orderType=fieldVal('coType')||'Makan di Tempat';
  const table=fieldVal('coTable');
  /* meja berfasilitas (VIP/VVIP…) menambahkan biayanya ke total —
     dicatat di pesanan (tableFee) agar kolom Channel & struk ikut mencatat */
  const tmeta=tableMetaFromInput(table);
  const tableFee=tableFeeFor(table);
  const discount=0;
  const total=cartTotal()+tableFee;
  const paid=total;
  const count=cartCount();
  modalEl.querySelector('.modal').innerHTML='<div class="center-text"><div class="spinner"></div><b>Memproses pembayaran…</b><small>'+esc(method)+' · '+money(total)+'</small></div>';
  setTimeout(()=>{
    const order={
      id:nextOrderId(),guest:name,items:count+' item',type:'QR · Self-order',
      total:money(total),status:'Dibayar',cls:'paid',time:nowHM(),at:Date.now(),day:dayKey(),
      detail:lines.map(l=>({name:l.label||l.product.name,variant:l.variant||'',qty:l.qty,price:(Number(l.price)>0?Number(l.price):l.product.price),pid:l.product.id})),
      method:method,mine:true,
      /* data struk: selalu ikut transaksi, bukan data contoh */
      cashier:String(store.ownerName||'').trim(),orderType:orderType,table:table,
      /* biaya fasilitas meja (0 bila bukan meja berfasilitas) — dipakai
         kolom Channel, ringkasan penjualan & baris di struk */
      tableFee:tableFee,tableFacility:(tmeta&&tmeta.facility)?String(tmeta.facility):'',
      discount:discount,paid:paid,change:Math.max(0,paid-total),ref:'',payStatus:'Lunas'
    };
    orders.unshift(order);
    store.orders=orders;
    if(!saveStore()){orders.shift();return}
    applyBom(order);
    if(window.RasaInsights){window.RasaInsights.updateBell();setTimeout(()=>window.RasaInsights.syncNotifications(),150)}
    cart={};
    store.cart=cart;
    if(modalEl){
      modalEl.querySelector('.modal').innerHTML=
        '<div class="modal-success"><div class="ok">✓</div><div class="center-text"><b>Pembayaran berhasil</b><small>Pesanan '+order.id+' tercatat di halaman <b>Pesanan</b>.</small></div>'+
        '<div class="receipt">'+receiptRows(cartCountLines(order))+(discount?'<div class="receipt-row"><span>Diskon / potongan</span><b>− '+money(discount)+'</b></div>':'')+'<div class="receipt-total"><span>Total dibayar</span><b>'+order.total+'</b></div></div>'+
        '<div class="modal-actions" style="justify-content:center"><button class="btn" data-action="receipt:'+esc(String(order.id))+'">🧾 Lihat struk</button><button class="btn btn-primary" data-action="finish-pay">Lihat pesanan saya</button></div></div>';
    }
    render('menu',true);
    toast('Pembayaran berhasil · '+order.id);
  },1400);
}
const cartCountLines=o=>(o.detail||[]).map(d=>({name:d.name,qty:d.qty,price:d.price,sub:d.price*d.qty}));
function finishPay(){
  closeModal();
  render('menu');
  setTimeout(()=>{
    const el=document.getElementById('myOrders');
    if(el&&el.scrollIntoView)el.scrollIntoView({behavior:'smooth',block:'start'});
  },80);
}
function myOrdersPanel(){
  const mine=historyOrders().filter(o=>o.mine);
  const body=mine.length?mine.map(o=>{
    const lines=(o.detail||[]).map(d=>'<li>'+d.qty+'× '+esc(d.name)+'<span>'+money(d.price*d.qty)+'</span></li>').join('');
    const cancelled=o.cls==='cancelled';
    /* Tombol Batalkan disembunyikan begitu pesanan berjalan: Diproses (preparing),
       Siap (ready), Diantar (delivering) & Tersaji (served) — hanya struk yang tampil. */
    const running=['preparing','ready','delivering','served'].indexOf(String(o.cls))>=0;
    const actions=cancelled?'<div class="my-order-actions"><span class="cancelled-note">Pesanan dibatalkan</span></div>'
      :'<div class="my-order-actions">'+receiptBtn(o.id)+(running?'':'<button class="btn btn-ghost" data-action="cancel-order:'+esc(String(o.id))+'">Batalkan pesanan</button>')+'</div>';
    return '<div class="my-order'+(cancelled?' is-cancelled':'')+'"><div class="my-order-top"><b>'+o.id+'</b><span class="status '+o.cls+'">'+o.status+'</span><small>'+o.time+' · '+esc(o.method||o.type)+'</small></div>'+
      '<ul class="my-order-items">'+lines+'</ul>'+
      '<div class="my-order-foot"><span>Total pembayaran'+(o.guest?' · '+esc(o.guest):'')+'</span><b>'+o.total+'</b></div>'+actions+'</div>';
  }).join(''):'<div class="empty-state">Belum ada pesanan. Pilih menu di atas, lalu klik <b>Bayar</b> — pesanan Anda akan tampil di sini dan di halaman <b>Pesanan</b>.</div>';
  return '<div class="panel" id="myOrders"><div class="panel-head"><div><div class="panel-title">Pesanan saya</div><div class="panel-caption">Rincian item dan jumlah total yang Anda bayar ('+mine.length+' pesanan) · bisa dibatalkan sebelum disiapkan</div></div><button class="link-btn" data-page="orders">Lihat di halaman Pesanan →</button></div><div class="my-orders">'+body+'</div></div>';
}
function askCancelOrder(id){
  const o=historyOrders().find(x=>String(x.id)===String(id));
  if(!o){toast('Pesanan tidak ditemukan.');return}
  if(o.cls==='cancelled'){toast('Pesanan sudah dibatalkan.');return}
  openModal('<div class="modal-head"><span class="provider-mark" style="--pm:#8a3324">✕</span><div><b>Batalkan pesanan '+esc(String(o.id))+'?</b><small>'+esc(o.items||'')+' · '+esc(o.total)+'</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>'+
    '<p class="modal-text">Pesanan berstatus <b>'+esc(o.status)+'</b> akan ditandai <b>Dibatalkan</b> dan hilang dari antrean dapur. Total yang sudah dibayar tidak lagi dihitung di ringkasan penjualan.</p>'+
    '<div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button><button class="btn btn-danger" data-action="confirm-cancel-order:'+esc(String(o.id))+'">Ya, batalkan pesanan</button></div>');
}
function cancelOrder(id){
  const o=historyOrders().find(x=>String(x.id)===String(id));
  if(!o){closeModal();toast('Pesanan tidak ditemukan.');return}
  const backup={cls:o.cls,status:o.status,restocked:o.restocked};
  /* bila stok sempat dipotong saat pesanan dibayar, kembalikan dengan angka
     yang sama (snapshot bomLines) dan catat ke log stok sebagai restock */
  const invBak=store.inventory.map(x=>({x:x,stock:x.stock}));
  const prodBak=products.map(p=>({p:p,stock:p.stock,sold:p.sold}));
  const logLen=(store.stockLog||[]).length;
  const restored=restockOrder(o);
  o.cls='cancelled';o.status='Dibatalkan';
  store.orders=orders;
  if(!saveStore()){
    o.cls=backup.cls;o.status=backup.status;o.restocked=backup.restocked;
    if(restored){
      invBak.forEach(b=>{b.x.stock=b.stock});
      prodBak.forEach(b=>{b.p.stock=b.stock;b.p.sold=b.sold});
      if(Array.isArray(store.stockLog))store.stockLog.length=Math.min(logLen,store.stockLog.length);
    }
    toast('Gagal menyimpan perubahan.');return
  }
  closeModal();
  render(currentPage);
  toast('Pesanan '+o.id+' dibatalkan'+(restored?' · stok bahan dikembalikan & tercatat di log':'')+'.');
}
let activeMenuCat='Semua';
let menuQuery='';                 /* pencarian cepat POS (Blok G) */
function menuCategories(){
  const cats=[];
  products.forEach(p=>{const c=p.cat||'Lainnya';if(cats.indexOf(c)<0)cats.push(c)});
  return cats.sort((a,b)=>{
    const ia=CATEGORIES.indexOf(a),ib=CATEGORIES.indexOf(b);
    return (ia<0?99:ia)-(ib<0?99:ib)||(a<b?-1:a>b?1:0);
  });
}
/* satu sumber kebenaran untuk pencarian POS: haystack huruf kecil yang
   dipakai menuMatches() saat render dan disimpan ke atribut data-search */
function searchHay(p){
  return [p.name,p.cat,p.type].filter(Boolean).join(' ').toLowerCase();
}
function menuMatches(p,q){
  if(!q)return true;
  return searchHay(p).indexOf(q)>=0;
}
function menuPage(){
  const cats=menuCategories();
  /* Tombol aksi menu hanya untuk yang berhak mengubah menu — staf yang hanya
     membaca tidak melihat tombol yang pasti ditolak (membingungkan). */
  const canAddMenu=window.canPerm('menu','create');
  if(activeMenuCat!=='Semua'&&cats.indexOf(activeMenuCat)<0)activeMenuCat='Semua';
  const q=menuQuery.trim().toLowerCase();
  const base=activeMenuCat==='Semua'?products:products.filter(p=>(p.cat||'Lainnya')===activeMenuCat);
  const hits=base.filter(p=>menuMatches(p,q)).length;
  const chips='<button class="filter-chip'+(activeMenuCat==='Semua'?' selected':'')+'" data-menucat="Semua">Semua menu · '+products.length+'</button>'+
    cats.map(c=>{const n=products.filter(p=>(p.cat||'Lainnya')===c).length;
      return '<button class="filter-chip'+(activeMenuCat===c?' selected':'')+'" data-menucat="'+esc(c)+'">'+esc(c)+' · '+n+'</button>'}).join('');
  /* semua kartu ikut dirender; kata kunci diterapkan lewat filterMenuDom()
     supaya mengetik/menghapus huruf tetap bisa memperluas hasil tanpa render ulang */
  const cards=base.map(productCard).join('');
  const empty=products.length
    ? '<div class="empty-state">Tidak ada produk pada kategori ini. Klik <b>Tambah menu</b> atau pilih kategori lain.</div>'
    : '<div class="empty-state">Belum ada menu sama sekali — restoran Anda masih baru. Klik <b>Tambah menu</b> untuk menambahkan produk pertama.</div>';
  return `${heading('Menu & produk','Pilih kategori — Makanan, Makanan ringan, Minuman, Pastry, Dessert — agar produk lebih cepat ditemukan; kelola varian, stok, dan foto di sini. Pembeli bisa langsung memesan.',(canAddMenu?'<button class="btn btn-primary" data-action="add-menu"><span class="btn-icon">＋</span> Tambah menu</button>':''))}
  <div class="filter-row">${chips}</div>
  <div class="panel"><div class="panel-head menu-head"><div><div class="panel-title">${activeMenuCat==='Semua'?'Menu aktif':'Menu · '+esc(activeMenuCat)}</div><div class="panel-caption">Klik ✎ untuk mengubah kategori, jenis, varian, stok, dan foto · <b id="menuCount">${hits}</b> produk ditampilkan</div></div>
  <div class="menu-search"><input class="input" id="menuSearch" type="search" placeholder="⌕ Cari menu, kategori, atau jenis…" value="${esc(menuQuery)}" autocomplete="off" aria-label="Cari menu"><button class="link-btn menu-search-x" data-action="menu-search-clear" aria-label="Hapus pencarian" ${menuQuery?'':'hidden'}>✕</button></div></div>
  <div class="menu-grid">${cards||empty}</div></div>
  ${cartBar()}
  ${myOrdersPanel()}`
}
/* ============================================================
   BLOK D — Persediaan & Resep (Bill of Materials)
   Stok bahan nyata, terhubung ke produk lewat resep, dan otomatis
   berkurang saat pesanan dibayar. Semua perubahan ikut sinkronisasi.
   ============================================================ */
const INV_CATEGORIES=['Bahan utama','Protein','Kopi','Teh','Dairy','Sirup','Bumbu','Bahan dasar','Kemasan','Lainnya'];
const invById=id=>store.inventory.find(x=>String(x.id)===String(id));
const rid=p=>p+Date.now().toString(36)+Math.floor(Math.random()*1000).toString(36);
const dayKey=(d)=>{const x=d||new Date();return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0')};
const invValue=()=>store.inventory.reduce((n,x)=>n+(Number(x.stock)||0)*(Number(x.cost)||0),0);
const invLow=()=>store.inventory.filter(x=>(Number(x.stock)||0)<=(Number(x.min)||0));
function logValue(kind){
  const today=dayKey();
  return (store.stockLog||[]).filter(e=>e&&e.kind===kind&&e.day===today)
    .reduce((n,e)=>n+(Math.abs(Number(e.qty)||0)*(Number(e.cost)||0)),0);
}
/* Semua perubahan stok wajib melewati titik ini: setiap baris log menyimpan
   sumber transaksinya (ref), alasan (kind), stok sebelum & sesudah, serta
   pelakunya — sehingga riwayat stok selalu bisa diaudit. */
function pushStockLog(invId,qty,kind,ref,cost,extra){
  if(!Array.isArray(store.stockLog))store.stockLog=[];
  const q=Number(qty)||0;
  const x=invById(invId);
  const e={t:Date.now(),day:dayKey(),invId:String(invId),qty:q,kind:String(kind||'').slice(0,12),
    ref:String(ref||'').slice(0,40),cost:Number(cost)||0};
  if(x){
    e.after=Math.max(0,Math.round(((Number(x.stock)||0))*1e6)/1e6);
    e.before=Math.max(0,Math.round((e.after-q)*1e6)/1e6);
  }
  if(extra&&typeof extra==='object')Object.assign(e,extra);
  /* pelaku wajib tercatat di SEMUA baris log (audit), dan catatan dibatasi
     60 karakter agar tidak pernah membuat validasi server menolak seluruh log */
  if(!e.by)e.by=actorName();
  if(e.note!=null)e.note=String(e.note).slice(0,60);
  store.stockLog.push(e);
  if(store.stockLog.length>500)store.stockLog=store.stockLog.slice(-500);
}
const fmtQty=v=>{
  const n=Number(v)||0;
  const r=Math.round(n*1e6)/1e6;
  const abs=Math.abs(r);
  const maxFrac=abs>0&&abs<0.01?6:abs>0&&abs<1?4:3;
  return r.toLocaleString('id-ID',{maximumFractionDigits:maxFrac});
};

/* ---------- Pembantu modul operasional (Persediaan · Resep · Pengadaan) ---------- */
const suppliers=()=>Array.isArray(store.suppliers)?store.suppliers:[];
const purchaseRequests=()=>Array.isArray(store.purchaseRequests)?store.purchaseRequests:[];
const purchaseOrders=()=>Array.isArray(store.purchaseOrders)?store.purchaseOrders:[];
const recipeLogs=()=>Array.isArray(store.recipeLog)?store.recipeLog:[];
const supplierById=id=>suppliers().find(s=>String(s.id)===String(id));
const prById=id=>purchaseRequests().find(p=>String(p.id)===String(id));
const poById=id=>purchaseOrders().find(p=>String(p.id)===String(id));
function actorName(){
  const u=sessionUser();
  const n=String((u&&(u.name||u.email))||store.ownerName||'').trim();
  return (n||'Owner').slice(0,60);
}
/* ---------- Konversi satuan campuran (g/kg · ml/l · pcs) ----------
   Menampilkan setara satuan besar-kecil agar stok tidak salah baca. */
const UNIT_PAIR={kg:['g',1000],g:['kg',0.001],gr:['kg',0.001],gram:['kg',0.001],l:['ml',1000],liter:['ml',1000],lt:['ml',1000],ml:['l',0.001]};
function convLabel(qty,unit){
  const n=Number(qty)||0;
  const pair=UNIT_PAIR[String(unit||'').trim().toLowerCase()];
  if(!pair)return '';
  const alt=n*pair[1];
  return '≈ '+fmtQty(alt)+' '+pair[0];
}
/* ---------- Konversi satuan saat satuan bahan diubah ----------
   Setiap angka yang dinyatakan dalam satuan bahan (stok, minimum, harga beli,
   takaran resep, qty PR/PO, harga pemasok) harus ikut dikonversi — kalau tidak,
   "10 kg" diam-diam menjadi "10 g" dan seluruh nilai persediaan salah. */
const UNIT_DIM={ /* satuan → [dimensi, faktor ke satuan dasar] */
  mg:['mass',0.001],g:['mass',1],gr:['mass',1],gram:['mass',1],grams:['mass',1],
  kg:['mass',1000],kilo:['mass',1000],kilogram:['mass',1000],kilograms:['mass',1000],
  ml:['vol',1],cc:['vol',1],
  l:['vol',1000],liter:['vol',1000],litre:['vol',1000],liters:['vol',1000],lt:['vol',1000],
  pcs:['count',1],pc:['count',1],buah:['count',1],butir:['count',1],biji:['count',1],unit:['count',1],lembar:['count',1]
};
const unitKey=u=>String(u||'').trim().toLowerCase();
function unitInfo(u){
  const k=unitKey(u);
  if(UNIT_DIM[k])return UNIT_DIM[k];
  /* dukung input umum seperti "1kg", "500g", "1liter", "250ml" */
  const m=/^(\d+(?:[.,]\d+)?)\s*([a-z]+)$/.exec(k);
  if(m){
    const mult=parseFloat(m[1].replace(',','.'));
    const base=UNIT_DIM[m[2]];
    if(base&&isFinite(mult)&&mult>0)return [base[0],base[1]*mult];
  }
  return null;
}
/* pengali dari satuan lama ke satuan baru — null bila tidak sebanding */
function unitConvert(from,to){
  const a=unitInfo(from),b=unitInfo(to);
  if(!a||!b||a[0]!==b[0])return null;
  return a[1]/b[1];
}
const roundQ=v=>Math.round(Number(v)*1e6)/1e6;
/* Pilihan satuan kompatibel untuk input takaran resep (mis. kg → Gram / kg / mg, liter → ml / Liter) */
function compatibleUnits(baseUnit){
  const info=unitInfo(baseUnit);
  const raw=String(baseUnit||'pcs').trim()||'pcs';
  if(!info)return [{v:raw,l:raw}];
  if(info[0]==='mass')return [{v:'g',l:'Gram'},{v:'kg',l:'kg'},{v:'mg',l:'mg'}];
  if(info[0]==='vol')return [{v:'ml',l:'ml'},{v:'liter',l:'Liter'}];
  if(info[0]==='count'){
    const opts=[{v:'pcs',l:'Pcs'},{v:'buah',l:'Buah'},{v:'butir',l:'Butir'}];
    if(!opts.some(o=>unitKey(o.v)===unitKey(raw)))opts.unshift({v:raw,l:raw});
    return opts;
  }
  return [{v:raw,l:raw}];
}
function defaultRecipeUnit(baseUnit){
  const k=unitKey(baseUnit);
  if(k==='kg'||k==='kilo'||k==='kilogram'||k==='kilograms')return 'g';
  if(k==='l'||k==='liter'||k==='litre'||k==='liters'||k==='lt')return 'ml';
  return String(baseUnit||'pcs').trim()||'pcs';
}
function unitShort(u){
  const k=unitKey(u);
  if(k==='g'||k==='gr'||k==='gram'||k==='grams')return 'gr';
  if(k==='kg'||k==='kilo'||k==='kilogram'||k==='kilograms')return 'kg';
  if(k==='mg')return 'mg';
  if(k==='ml'||k==='cc')return 'ml';
  if(k==='l'||k==='liter'||k==='litre'||k==='liters'||k==='lt')return 'L';
  if(k==='pcs'||k==='pc')return 'pcs';
  return String(u||'').trim()||'unit';
}
function unitDisplayName(u){
  const k=unitKey(u);
  if(k==='g'||k==='gr'||k==='gram'||k==='grams')return 'Gram';
  if(k==='ml'||k==='cc')return 'ml';
  if(k==='l'||k==='liter'||k==='litre'||k==='liters'||k==='lt')return 'Liter';
  if(k==='pcs'||k==='pc')return 'Pcs';
  return String(u||'').trim()||'unit';
}
/* Di mana bahan ini dipakai? (resep, permintaan beli, PO, harga pemasok) */
function invRefs(id){
  const sid=String(id);
  const hit=list=>(list||[]).filter(o=>(o.items||[]).some(it=>String(it.invId)===sid)).length;
  return {
    recipes:hit(store.recipes),prs:hit(purchaseRequests()),
    pos:hit(purchaseOrders()),sups:hit(suppliers())
  };
}
/* Ikutkan konversi ke seluruh dokumen yang menyimpan angka dalam satuan bahan:
   qty × faktor, harga per satuan ÷ faktor (nilai total tetap sama). */
function convertInvRefs(id,factor,newUnit){
  const sid=String(id);
  const scale=(v,f)=>roundQ(Number(v)*f);
  const price=v=>Math.max(0,Math.round(Number(v)/factor));
  if(factor!==1){
    store.recipes.forEach(r=>(r.items||[]).forEach(it=>{
      if(String(it.invId)===sid&&Number(it.qty)>0)it.qty=scale(it.qty,factor);
    }));
    purchaseRequests().forEach(p=>(p.items||[]).forEach(it=>{
      if(String(it.invId)!==sid)return;
      if(Number(it.qty)>0)it.qty=scale(it.qty,factor);
      if(Number(it.price)>0)it.price=price(it.price);
    }));
    purchaseOrders().forEach(p=>(p.items||[]).forEach(it=>{
      if(String(it.invId)!==sid)return;
      ['qty','recv','rej'].forEach(k=>{if(Number(it[k])>0)it[k]=scale(it[k],factor)});
      if(Array.isArray(it.rejects))it.rejects.forEach(rj=>{if(Number(rj.qty)>0)rj.qty=scale(rj.qty,factor)});
      if(Number(it.price)>0)it.price=price(it.price);
    }));
    suppliers().forEach(s=>(s.items||[]).forEach(it=>{
      if(String(it.invId)===sid&&Number(it.price)>0)it.price=price(it.price);
    }));
  }
  if(newUnit)purchaseOrders().forEach(p=>(p.items||[]).forEach(it=>{
    if(String(it.invId)===sid&&it.unit)it.unit=String(newUnit).slice(0,10);
  }));
}
/* Tanggal periode laporan (harian · mingguan · bulanan · tahunan) */
function periodRange(kind){
  const d=new Date();
  const iso=x=>x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');
  if(kind==='day')return{from:iso(d),to:iso(d),label:'Hari ini'};
  if(kind==='week'){const s=new Date(d.getTime()-6*864e5);return{from:iso(s),to:iso(d),label:'7 hari terakhir'}}
  if(kind==='month'){const s=new Date(d.getFullYear(),d.getMonth(),1);return{from:iso(s),to:iso(d),label:'Bulan ini'}}
  if(kind==='year'){const s=new Date(d.getFullYear(),0,1);return{from:iso(s),to:iso(d),label:'Tahun ini'}}
  return{from:'0000-01-01',to:'9999-12-31',label:'Semua waktu'};
}
const inPeriod=(day,from,to)=>String(day||'')>=String(from||'')&&String(day||'')<=String(to||'');
/* Tanggal pesanan: field `day` (baru) → timestamp `at` → hari ini (data lama) */
function orderDay(o){
  if(o&&o.day)return String(o.day);
  if(o&&o.at)return dayKey(new Date(o.at));
  return dayKey();
}

const INV_LOG_KINDS=[
  {k:'all',label:'Semua'},{k:'bom',label:'Pemakaian resep'},{k:'purchase',label:'Pembelian masuk'},
  {k:'restock',label:'Restock'},{k:'waste',label:'Rusak / waste'},{k:'expired',label:'Kedaluwarsa'},
  {k:'opname',label:'Stock opname'},{k:'correction',label:'Koreksi'},{k:'adjust',label:'Penyesuaian lama'}
];
const INV_LOG_LABEL={bom:'Pemakaian resep',purchase:'Pembelian masuk',restock:'Restock',waste:'Rusak / waste',
  expired:'Kedaluwarsa',opname:'Stock opname',correction:'Koreksi',adjust:'Penyesuaian',recipe:'Pemakaian resep',
  retur:'Retur pelanggan',damaged:'Rusak / tumpah'};
const daysLeft=iso=>Math.ceil((Date.parse(String(iso)+'T00:00:00')-Date.parse(dayKey()+'T00:00:00'))/864e5);
let invHistoryOpen=false,invLogFilter='all',invLogQuery='';
function invStatus(x){
  const s=Number(x.stock)||0,m=Number(x.min)||0;
  if(x.expiry&&String(x.expiry)<dayKey())return{label:'Kedaluwarsa',cls:'cancelled'};
  if(s<=0)return{label:'Habis',cls:'cancelled'};
  if(s<=m)return{label:'Rendah',cls:'pending'};
  if(m>0&&s<=m*1.5)return{label:'Menipis',cls:'preparing'};
  return{label:'Aman',cls:'ready'};
}
function invExpiryCell(x){
  const exp=x.expiry?String(x.expiry):'';
  if(!exp)return x.batch?('<span class="subcell">Batch '+esc(x.batch)+'</span>'):'';
  const left=daysLeft(exp);
  const txt=left<0?('⚠ Kedaluwarsa '+fmtDate(exp)):(left<=7?('Ed '+fmtDate(exp)+' · '+left+' hari lagi'):('Ed '+fmtDate(exp)));
  return '<span class="subcell">'+txt+(x.batch?' · Batch '+esc(x.batch):'')+'</span>';
}
function invLogRows(){
  const log=(store.stockLog||[]).slice().sort((a,b)=>(Number(b.t)||0)-(Number(a.t)||0)).slice(0,80);
  if(!log.length)return '<tr><td colspan="7" class="empty-state">Belum ada perubahan stok. Setiap pembelian, pemakaian resep, waste, dan opname akan tercatat di sini.</td></tr>';
  return log.map(e=>{
    const x=invById(e.invId);
    const q=Number(e.qty)||0;
    const kind=String(e.kind||'');
    return `<tr data-kind="${esc(kind)}" data-hay="${esc(((x&&x.name)||'')+' '+(e.ref||'')+' '+(e.note||'')+' '+(e.by||''))}">
      <td>${fmtDate(e.day||dayKey())}<span class="subcell">${e.t?new Date(e.t).toTimeString().slice(0,5):''}</span></td>
      <td><b>${esc(x?x.name:'Bahan terhapus')}</b><span class="subcell">${esc(e.ref||'tanpa rujukan')}</span></td>
      <td>${esc(INV_LOG_LABEL[kind]||kind||'—')}</td>
      <td style="text-align:right"><b style="color:${q<0?'var(--red)':'var(--gold-deep)'}">${q<0?'−':(q>0?'+':'')}${fmtQty(Math.abs(q))} ${esc(x?x.unit:'')}</b>
        <span class="subcell">${fmtQty(e.before==null?0:e.before)} → ${fmtQty(e.after==null?0:e.after)}</span></td>
      <td>${money((Math.abs(q))*(Number(e.cost)||0))}</td>
      <td>${esc(e.by||'—')}</td>
      <td>${esc((e.note||'').slice(0,40))||'—'}</td></tr>`;
  }).join('');
}
function invHistoryPanel(){
  if(!invHistoryOpen)return '';
  const chips=INV_LOG_KINDS.map(k=>`<button class="filter-chip${invLogFilter===k.k?' selected':''}" data-action="inv-log:${k.k}">${k.label}</button>`).join('');
  return `<div class="panel" id="invLogPanel">
    <div class="panel-head"><div><div class="panel-title">Riwayat perubahan stok</div>
    <div class="panel-caption">Semua perubahan wajib punya sumber transaksi · maksimal 80 entri terakhir</div></div>
    <button class="link-btn" data-action="inv-history">Tutup riwayat ×</button></div>
    <div class="inv-log-tools">${chips}
      <input class="input input-sm" id="invLogSearch" placeholder="Cari bahan / rujukan / pelaku…" value="${esc(invLogQuery)}" aria-label="Cari riwayat stok"></div>
    <div class="table-wrap"><table><thead><tr><th>Waktu</th><th>Bahan &amp; sumber</th><th>Jenis</th><th style="text-align:right">Jumlah (sebelum → sesudah)</th><th style="text-align:right">Nilai</th><th>Pelaku</th><th>Catatan</th></tr></thead>
    <tbody id="invLogBody">${invLogRows()}</tbody></table></div>
    <div class="hint">Jenis log: <b>Pembelian masuk</b> hanya datang dari penerimaan PO · <b>Pemakaian resep</b> dari pembayaran pesanan · <b>Stock opname</b> &amp; <b>Koreksi</b> dari penyesuaian manual.</div>
  </div>`;
}
function filterInvLogDom(){
  const q=String(invLogQuery||'').trim().toLowerCase();
  document.querySelectorAll('#invLogBody tr[data-kind]').forEach(tr=>{
    const okKind=invLogFilter==='all'||tr.getAttribute('data-kind')===invLogFilter;
    const hay=tr.getAttribute('data-hay')||'';
    tr.hidden=!(okKind&&(!q||hay.indexOf(q)>=0));
  });
}
function inventoryPage(){
  const canWrite=window.canPerm('inventory','update');
  const canCreate=window.canPerm('inventory','create');
  const canDelete=window.canPerm('inventory','delete');
  const rows=store.inventory.length?store.inventory.map(x=>{
    const st=invStatus(x);
    const acts=[];
    /* Kolom Aksi sengaja ringkas: hanya Ubah & Hapus. Koreksi stok lewat
       "◎ Stok opname" di judul, riwayat lewat " Riwayat stok" di judul —
       dua tombol lama (Stok & Riwayat per baris) dihapus karena redundan. */
    if(canWrite)acts.push('<button class="link-btn" data-action="inv-edit:'+esc(String(x.id))+'">Ubah</button>');
    if(canDelete)acts.push('<button class="link-btn danger-link" data-action="inv-del:'+esc(String(x.id))+'">Hapus</button>');
    const conv=convLabel(x.stock,x.unit);
    return `<tr><td><b>${esc(x.name)}</b>${invExpiryCell(x)}</td>
      <td>${esc(x.cat||'Lainnya')}</td>
      <td>${fmtQty(x.stock)} ${esc(x.unit)}${conv?'<span class="subcell">'+conv+'</span>':''}</td>
      <td>${fmtQty(x.min)} ${esc(x.unit)}</td>
      <td>${money(x.cost)}<span class="subcell">per ${esc(x.unit)}</span></td>
      <td>${money((Number(x.stock)||0)*(Number(x.cost)||0))}</td>
      <td><span class="status ${st.cls}">${st.label}</span></td>
      <td style="text-align:right;white-space:nowrap">${acts.join(' · ')||'—'}</td></tr>`;
  }).join(''):'<tr><td colspan="8" class="empty-state">Belum ada bahan. Tambahkan bahan pertama, lalu hubungkan ke produk lewat halaman <b>Resep / BOM</b>.</td></tr>';
  const recipesCount=store.recipes.length;
  const expired=store.inventory.filter(x=>x.expiry&&String(x.expiry)<dayKey()).length;
  const soon=store.inventory.filter(x=>x.expiry&&String(x.expiry)>=dayKey()&&daysLeft(x.expiry)<=7).length;
  const low=invLow().length;
  return `${heading('Persediaan bahan baku','Stok real-time yang terhubung ke resep (BOM) dan berkurang otomatis saat pesanan dibayar.',
    (canCreate?'<button class="btn" data-action="inv-add"><span class="btn-icon">＋</span> Tambah bahan</button>':'')+
    (canWrite?'<button class="btn" data-action="inv-opname">◎ Stok opname</button>':'')+
    '<button class="btn btn-primary" data-page="recipes">▦ Kelola resep ('+recipesCount+') →</button>')}
  <div class="stats-grid">
    ${stat('Nilai persediaan',money(invValue()),store.inventory.length+' jenis bahan baku','▧','')}
    ${stat('Stok menipis',low+' bahan','Perlu dibuat purchase order','◷',low?'perlu restock':'semua aman')}
    ${stat('Pemakaian hari ini',money(logValue('bom')),'Berdasarkan resep (BOM)','↘',logValue('purchase')?'+ '+money(logValue('purchase'))+' pembelian masuk':'belum ada pembelian')}
    ${stat('Kedaluwarsa',expired+' kedaluwarsa',soon+' mendekati kadaluwarsa','⚠',expired||soon?'perlu ditindaklanjuti':'semua masih aman')}
  </div>
  <div class="panel">
    <div class="panel-head"><div><div class="panel-title">Bahan baku</div>
    <div class="panel-caption">Pengurangan otomatis sesuai Bill of Materials saat pesanan dibayar · harga beli dipakai langsung untuk HPP</div></div>
    <button class="link-btn" data-action="inv-history">⇅ Riwayat stok</button></div>
    <div class="table-wrap"><table><thead><tr><th>Bahan baku</th><th>Kategori</th><th>Stok tersedia</th><th>Minimum</th><th>Harga beli</th><th>Nilai stok</th><th>Status</th><th style="text-align:right">Aksi</th></tr></thead>
    <tbody>${rows}</tbody></table></div>
    <div class="hint">Stok berkurang otomatis mengikuti resep setiap produk yang dibayar, dan <b>hanya bertambah</b> saat barang diterima dari purchase order. Stok tidak boleh kurang dari 0 — validasi juga dilakukan di server saat disinkronkan.</div>
  </div>
  ${invHistoryPanel()}`;
}

function invFormHtml(id,preset){
  const isNew=id==='new';
  const pre=preset||{};
  const isPack=isNew&&String(pre.cat||'').toLowerCase()==='kemasan';
  const x=isNew?{name:'',cat:pre.cat||'Bahan utama',unit:pre.unit||'kg',stock:'',min:'',cost:''}:(invById(id)||{});
  return `<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">▧</span><div><b>${isNew?(isPack?'Tambah kemasan baru':'Tambah bahan baku'):'Ubah bahan baku'}</b><small>Data persediaan · tersinkron ke server</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
  <label class="field"><span>${isPack?'Nama kemasan':'Nama bahan'}</span><input class="input" id="invName" maxlength="60" placeholder="${isPack?'Contoh: Gelas Cup 12oz + Tutup + Sedotan':'Contoh: Biji kopi Arabika'}" value="${esc(x.name||'')}"></label>
  <div class="field-row">
    <label class="field"><span>Kategori</span><select class="input" id="invCat">${INV_CATEGORIES.map(c=>`<option${c===(x.cat||'Bahan utama')?' selected':''}>${c}</option>`).join('')}</select></label>
    <label class="field"><span>Satuan</span><input class="input" id="invUnit" list="invUnitList" maxlength="10" placeholder="kg / g / liter / ml / pcs" value="${esc(x.unit||'')}"><datalist id="invUnitList"><option value="kg"><option value="g"><option value="liter"><option value="ml"><option value="pcs"></datalist></label>
  </div>
  <div class="field-row">
    <label class="field"><span>Stok tersedia</span><input class="input" id="invStock" inputmode="decimal" placeholder="${isPack?'100':'10'}" value="${esc(x.stock===''?'':x.stock)}"></label>
    <label class="field"><span>Stok minimum</span><input class="input" id="invMin" inputmode="decimal" placeholder="${isPack?'20':'2'}" value="${esc(x.min===''?'':x.min)}"></label>
    <label class="field"><span>Harga per satuan (Rp)</span><input class="input" id="invCost" inputmode="numeric" placeholder="${isPack?'850':'160000'}" value="${esc(x.cost===''?'':x.cost)}"></label>
  </div>
  <div class="field-row">
    <label class="field"><span>Tanggal kedaluwarsa (opsional)</span><input class="input" type="date" id="invExpiry" value="${esc(x.expiry||'')}"></label>
    <label class="field"><span>Nomor batch (opsional)</span><input class="input" id="invBatch" maxlength="24" placeholder="Contoh: L-2026-0912" value="${esc(x.batch||'')}"></label>
  </div>
  <div class="hint">${isPack?'Kemasan yang dibuat akan langsung masuk ke <b>Persediaan</b> (kategori Kemasan) dan bisa dipakai untuk menghitung <b>Biaya Kemasan &amp; Overhead</b> di Resep &amp; BOM.':'Gunakan satuan standar (<b>kg</b>, <b>g</b>, <b>liter</b>, <b>ml</b>, <b>pcs</b>) — di Studio Resep Anda bebas memasukkan takaran dalam <b>Gram</b> atau <b>ml</b> secara otomatis.'}</div>
  <div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button>
  <button class="btn btn-primary" data-action="save-inv:${esc(id)}">${isNew?(isPack?'Simpan kemasan':'Simpan bahan'):'Simpan perubahan'}</button></div>`;
}
let invFormId=null,invShownUnit=null,invAutoAddKind='';
function openInvForm(id,preset){
  const perm=id==='new'?'create':'update';
  if(!window.canPerm('inventory',perm)){toast('Role Anda tidak punya izin '+(perm==='create'?'menambah':'mengubah')+' persediaan.');return}
  if(id!=='new'&&!invById(id)){toast('Bahan tidak ditemukan.');return}
  invAutoAddKind=(id==='new'&&preset&&preset.autoAddKind)?String(preset.autoAddKind):'';
  openModal(invFormHtml(id,preset));
  invFormId=id;
  const cur=id==='new'?{unit:(preset&&preset.unit)||'kg'}:(invById(id)||{unit:'kg'});
  invShownUnit=String(cur.unit||'kg');   /* satuan yang berlaku untuk angka di form */
  const n=document.getElementById('invName');if(n)n.focus();
}
/* Dipanggil saat satuan diubah: angka stok/minimum/harga ikut dikonversi di layar
   (WYSIWYG), atau satuan ditolak bila tidak sebanding. Idempoten — aman dipanggil
   lagi saat menyimpan bila event 'change' belum sempat terjadi. */
function invUnitChanged(){
  if(!modalEl)return;
  const uEl=modalEl.querySelector('#invUnit');if(!uEl)return;
  const target=String(uEl.value||'').trim();
  const from=invShownUnit==null?target:invShownUnit;
  if(unitKey(target)===unitKey(from)){invShownUnit=target;return}
  const factor=unitConvert(from,target);
  if(factor==null){
    /* Satuan tidak sebanding (massa ↔ volum ↔ jumlah / satuan tak dikenal):
       hanya boleh bila tidak ada angka atau tautan yang perlu ditafsirkan ulang. */
    const fresh=invFormId==='new';
    const ref=fresh?{recipes:0,prs:0,pos:0,sups:0}:invRefs(invFormId);
    const curS=Number(numVal('invStock',0,1e9))||0;
    const curM=Number(numVal('invMin',0,1e9))||0;
    const why=[];
    if(curS>0||curM>0)why.push('stok/minimum masih terisi');
    if(ref.recipes)why.push('dipakai di '+ref.recipes+' resep');
    if(ref.prs+ref.pos)why.push('ada permintaan/PO belanja');
    if(ref.sups)why.push('ada harga pemasok');
    if(!fresh&&why.length){
      uEl.value=from;
      toast('Satuan "'+(target||'-')+'" tidak sebanding dengan "'+from+'" ('+why.join(', ')+') — pilih satuan setara (kg↔g, liter↔ml) atau buat bahan baru.');
      return;
    }
    invShownUnit=target;   /* belum ada angka yang perlu dikonversi */
    return;
  }
  if(factor!==1){
    const sEl=modalEl.querySelector('#invStock'),mEl=modalEl.querySelector('#invMin'),cEl=modalEl.querySelector('#invCost');
    const num=el=>{const v=String(el&&el.value||'').trim();return v===''?null:parseAmount(v)};
    const ns=num(sEl),nm=num(mEl),nc=num(cEl);
    if(ns!=null&&isFinite(ns))sEl.value=fmtQty(roundQ(ns*factor));
    if(nm!=null&&isFinite(nm))mEl.value=fmtQty(roundQ(nm*factor));
    if(nc!=null&&isFinite(nc))cEl.value=fmtQty(Math.max(0,Math.round(nc/factor)));
  }
  invShownUnit=target;
}
/* Angka dari input form persediaan. Harus memakai parseAmount yang sama dengan
   parser lain di aplikasi: koma = desimal, titik = pemisah ribuan bila polanya
   jelas. Cara lama (membuang SEMUA titik) membuat "2,4" jadi 24 dan "1.5" jadi
   15 — stok lama yang bersifat pecahan salah simpan saat form disimpan ulang. */
function numVal(id,min,max){
  const raw=fieldVal(id);
  if(raw==='')return null;
  const n=parseAmount(raw);
  if(!isFinite(n)||n<min||n>max)return NaN;
  return n;
}
function saveInv(id){
  invFormId=id;
  invUnitChanged();   /* samakan angka form dengan satuan yang dipilih (idempoten) */
  const name=fieldVal('invName');
  if(!name){toast('Nama bahan wajib diisi.');return}
  if(name.length>60){toast('Nama bahan maksimal 60 karakter.');return}
  const unit=fieldVal('invUnit')||'pcs';
  if(unit.length>10){toast('Satuan maksimal 10 karakter.');return}
  const cat=fieldVal('invCat')||'Lainnya';
  const stock=numVal('invStock',0,1e9);
  const min=numVal('invMin',0,1e9);
  const cost=numVal('invCost',0,1e12);
  if(stock===null||isNaN(stock)){toast('Stok harus angka 0 ke atas.');return}
  if(min===null||isNaN(min)){toast('Stok minimum harus angka 0 ke atas.');return}
  if(cost===null||isNaN(cost)){toast('Harga per satuan harus angka 0 ke atas.');return}
  const expiry=fieldVal('invExpiry');
  if(expiry&&!/^\d{4}-\d{2}-\d{2}$/.test(expiry)){toast('Tanggal kedaluwarsa tidak valid.');return}
  const batch=fieldVal('invBatch');
  if(batch.length>24){toast('Nomor batch maksimal 24 karakter.');return}
  const isNew=id==='new';
  if(isNew){
    if(!window.canPerm('inventory','create')){toast('Role Anda tidak punya izin menambah bahan.');return}
    store.inventory.push({id:rid('i'),name:name,cat:cat,unit:unit,stock:stock,min:min,cost:cost,expiry:expiry,batch:batch});
    if(stock>0)pushStockLog(store.inventory[store.inventory.length-1].id,stock,'correction','stok awal',cost,{note:'Stok awal saat bahan dibuat',by:actorName()});
    if(!saveStore()){
      store.inventory.pop();
      if(stock>0)store.stockLog.pop();
      return;
    }
    const newInv=store.inventory[store.inventory.length-1];
    if(invAutoAddKind&&currentPage==='recipes'&&recipeDraft){
      const u=defaultRecipeUnit(newInv.unit);
      const f=unitConvert(u,newInv.unit)||1;
      const qtyDisp=(invAutoAddKind==='pack'||unitKey(u)==='pcs')?1:((unitKey(u)==='g'||unitKey(u)==='ml')?10:1);
      recipeDraft.items.push({invId:String(newInv.id),qty:roundQ(qtyDisp*f),u:u,waste:0,kind:invAutoAddKind});
    }
    invAutoAddKind='';
    toast((cat==='Kemasan'?'Kemasan':'Bahan')+' "'+name+'" ditambahkan.');
  }else{
    const x=invById(id);
    if(!x){toast('Bahan tidak ditemukan.');return}
    if(!window.canPerm('inventory','update')){toast('Role Anda tidak punya izin mengubah persediaan.');return}
    const backup=Object.assign({},x);
    const prevStock=Number(x.stock)||0;
    const prevUnit=String(x.unit||'');
    const unitChanged=unitKey(unit)!==unitKey(prevUnit);
    let refBak=null;
    if(unitChanged){
      const factor=unitConvert(prevUnit,unit);
      if(factor==null){
        /* satuan tidak sebanding — jangan pernah menafsirkan ulang angka lama */
        const ref=invRefs(id);
        if(prevStock>0||(Number(x.min)||0)>0||ref.recipes||ref.prs||ref.pos||ref.sups){
          toast('Satuan tidak bisa diubah dari "'+prevUnit+'" ke "'+unit+'": masih ada stok/minimum atau dokumen (resep, PR/PO, harga pemasok) yang memakai satuan lama.');
          return;
        }
      }else{
        refBak=JSON.stringify({r:store.recipes,p:store.purchaseOrders,q:store.purchaseRequests,s:store.suppliers});
        convertInvRefs(id,factor,unit);   /* qty resep/PO ikut, harga per satuan ikut */
      }
    }
    Object.assign(x,{name:name,cat:cat,unit:unit,stock:stock,min:min,cost:cost,expiry:expiry,batch:batch});
    /* mengubah angka stok lewat form = perubahan stok → wajib tercatat di log.
       Bila satuan ikut berubah, selisih dihitung terhadap stok lama yang sudah
       dikonversi (5 liter → 5000 ml = selisih 0, BUKAN +4995), supaya laporan
       "masuk" tidak membengkak. Konversi murni tetap dicatat sebagai baris log
       berjumlah 0 dengan catatan konversi (jejak audit tanpa mengubah angka). */
    const factor=unitChanged?(unitConvert(prevUnit,unit)||1):1;
    const delta=roundQ(stock-prevStock*factor);
    let logged=false;
    if(unitChanged||delta!==0){
      const note=unitChanged
        ?('Satuan '+prevUnit+' → '+unit+' · '+fmtQty(prevStock)+' → '+fmtQty(stock)+' '+unit)
        :'Diubah langsung pada form bahan';
      pushStockLog(x.id,delta,'correction','form bahan',x.cost,{note:note,by:actorName()});
      logged=true;
    }
    if(!saveStore()){
      Object.assign(x,backup);
      if(logged)store.stockLog.pop();
      if(refBak){const b=JSON.parse(refBak);store.recipes=b.r;store.purchaseOrders=b.p;store.purchaseRequests=b.q;store.suppliers=b.s}
      toast('Gagal menyimpan perubahan.');return
    }
    toast('Bahan "'+name+'" diperbarui'+(unitChanged?' · satuan '+prevUnit+' → '+unit:'')+(delta!==0?' · stok berubah '+fmtQty(prevStock)+' → '+fmtQty(stock)+' '+unit:'')+'.');
  }
  closeModal();render(currentPage==='recipes'?'recipes':'inventory',true);
}
const ADJ_MODES=[['opname','Stok opname (hitung ulang fisik)'],['in','Masuk stok (tambah)'],['out','Keluar stok (kurang)']];
const ADJ_REASONS={
  opname:[['opname','Hitung ulang (stock opname)'],['correction','Koreksi data bahan']],
  in:[['purchase','Pembelian masuk (tanpa PO)'],['retur','Retur / kembali dari pelanggan'],['correction','Koreksi penambahan']],
  out:[['recipe','Pemakaian resep'],['damaged','Rusak / tumpah / hilang'],['expired','Kedaluwarsa'],['correction','Koreksi pengurangan']]
};
let adjDraft=null;
function adjPreview(d){
  const x=invById(d.id);if(!x)return '—';
  const cur=Number(x.stock)||0;
  const raw=String(d.qty==null?'':d.qty).trim();
  const n=raw===''?null:parseAmount(raw);
  const val=(n==null||!isFinite(n))?cur:(d.mode==='in'?cur+n:(d.mode==='out'?cur-n:n));
  /* tidak di-clamp ke 0: kalau hasilnya minus, pengguna harus melihatnya
     sebelum tombol Simpan menolak dengan pesan "stok tidak boleh negatif" */
  return fmtQty(Math.round(val*1000)/1000)+' '+x.unit;
}
function invAdjustHtml(){
  const d=adjDraft;
  const x=d?invById(d.id):null;
  if(!x)return '';
  const isOp=d.mode==='opname';
  const reasons=ADJ_REASONS[d.mode]||ADJ_REASONS.opname;
  return `<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">⇄</span><div><b>${isOp?'Stok opname':'Penyesuaian stok'}</b><small>${esc(x.name)} · stok saat ini ${fmtQty(x.stock)} ${esc(x.unit)}</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
  <label class="field"><span>Jenis penyesuaian</span><select class="input" id="adjMode">${ADJ_MODES.map(m=>`<option value="${m[0]}"${m[0]===d.mode?' selected':''}>${m[1]}</option>`).join('')}</select></label>
  <label class="field"><span>${isOp?'Hasil hitung fisik ('+esc(x.unit)+')':'Jumlah '+esc(x.unit)}</span>
    <input class="input" id="adjQty" inputmode="decimal" placeholder="${isOp?fmtQty(x.stock):'0'}" value="${esc(d.qty==null?(isOp?fmtQty(x.stock):''):d.qty)}"></label>
  <label class="field"><span>Alasan</span><select class="input" id="adjReason">${reasons.map(r=>`<option value="${r[0]}"${r[0]===d.reason?' selected':''}>${r[1]}</option>`).join('')}</select></label>
  <label class="field"><span>Catatan (opsional)</span><input class="input" id="adjNote" maxlength="60" placeholder="Contoh: kiriman supplier pagi ini" value="${esc(d.note||'')}"></label>
  <div class="bom-total"><span>Perkiraan stok akhir</span><b id="adjPreview">${adjPreview(d)}</b></div>
  <div class="hint">Setiap perubahan stok tercatat di <b>riwayat stok</b> lengkap dengan stok sebelum → sesudah, alasan, dan pelaku.</div>
  <div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button>
  <button class="btn btn-primary" data-action="save-adjust:${esc(d.id)}">Simpan stok</button></div>`;
}
function openInvAdjust(id){
  if(!window.canPerm('inventory','update')){toast('Role Anda tidak punya izin mengubah persediaan.');return}
  const x=invById(id);if(!x){toast('Bahan tidak ditemukan.');return}
  adjDraft={id:String(id),mode:'opname',reason:'opname',qty:'',note:''};
  openModal(invAdjustHtml());
}
function adjModeChanged(){
  if(!adjDraft||!modalEl)return;
  const sel=modalEl.querySelector('#adjMode');
  adjDraft.mode=sel?sel.value:'opname';
  const reasons=ADJ_REASONS[adjDraft.mode]||ADJ_REASONS.opname;
  adjDraft.reason=reasons[0][0];
  adjDraft.qty='';
  const m=modalEl.querySelector('.modal');if(m)m.innerHTML=invAdjustHtml();
}
function adjQtyChanged(){
  if(!adjDraft||!modalEl)return;
  const el=modalEl.querySelector('#adjQty');
  if(el)adjDraft.qty=el.value;
  const note=modalEl.querySelector('#adjNote');if(note)adjDraft.note=note.value;
  const prev=modalEl.querySelector('#adjPreview');
  if(prev)prev.textContent=adjPreview(adjDraft);
}
function saveAdjust(id){
  const x=invById(id);if(!x){toast('Bahan tidak ditemukan.');return}
  if(!window.canPerm('inventory','update')){toast('Role Anda tidak punya izin mengubah persediaan.');return}
  const mode=fieldVal('adjMode')||'opname';
  const qty=numVal('adjQty',0,1e9);
  if(qty===null||isNaN(qty)){toast('Jumlah harus angka 0 ke atas.');return}
  const reason=fieldVal('adjReason')||'correction';
  const note=fieldVal('adjNote');
  if(note.length>60){toast('Catatan maksimal 60 karakter.');return}
  const cur=Number(x.stock)||0;
  let stock,delta;
  if(mode==='in'){stock=cur+qty;delta=qty}
  else if(mode==='out'){
    if(qty>cur){toast('Pengeluaran melebihi stok tersedia ('+fmtQty(cur)+' '+x.unit+') — stok tidak boleh negatif.');return}
    stock=cur-qty;delta=-qty;
  }else{stock=qty;delta=qty-cur}
  if(delta===0){closeModal();adjDraft=null;toast('Stok tidak berubah.');return}
  if(stock<0){toast('Stok tidak boleh negatif.');return}
  const backup=x.stock;
  x.stock=Math.round(stock*1000)/1000;
  pushStockLog(x.id,delta,reason,'manual',x.cost,{note:note||'',by:actorName()});
  if(!saveStore()){x.stock=backup;store.stockLog.pop();toast('Gagal menyimpan perubahan.');return}
  adjDraft=null;closeModal();render('inventory',true);
  toast('Stok '+x.name+' → '+fmtQty(x.stock)+' '+x.unit+' · '+String(INV_LOG_LABEL[reason]||reason).toLowerCase()+' tercatat di riwayat.');
}
/* ---------- Stock opname menyeluruh: hitung fisik seluruh bahan sekaligus ---------- */
function openInvOpname(){
  if(!window.canPerm('inventory','update')){toast('Role Anda tidak punya izin mengubah persediaan.');return}
  if(!store.inventory.length){toast('Belum ada bahan untuk diopname.');return}
  const rows=store.inventory.map((x,i)=>`<div class="bom-row">
    <b>${esc(x.name)}</b>
    <input class="input input-sm" data-opname="${i}" inputmode="decimal" value="${fmtQty(x.stock)}" aria-label="Hasil hitung ${esc(x.name)}">
    <span class="bom-unit">${esc(x.unit)}</span>
    <span class="bom-cost">min ${fmtQty(x.min)}</span>
    <span class="hint-inline">tercatat ${fmtQty(x.stock)}</span></div>`).join('');
  openModal(`<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">◎</span><div><b>Stock opname</b><small>Isi dengan hasil hitung fisik — selisih tercatat sebagai opname</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
  <div class="bom-list">${rows}</div>
  <div class="hint">Baris yang tidak diubah tidak akan menghasilkan transaksi. Setiap selisih dicatat ke riwayat stok dengan alasan <b>Stock opname</b> dan pelaku Anda.</div>
  <div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button>
  <button class="btn btn-primary" data-action="save-opname">Simpan opname</button></div>`);
}
function saveInvOpname(){
  if(!window.canPerm('inventory','update')){toast('Role Anda tidak punya izin mengubah persediaan.');return}
  const inputs=modalEl?modalEl.querySelectorAll('[data-opname]'):[];
  const changes=[];let bad='';
  inputs.forEach(el=>{
    const i=parseInt(el.getAttribute('data-opname'),10);
    const x=store.inventory[i];if(!x)return;
    const raw=String(el.value||'').trim();
    if(raw==='')return;
    const n=parseAmount(raw);
    if(!isFinite(n)||n<0){bad=bad||(x.name+': angka tidak valid');return}
    const cur=Number(x.stock)||0;
    if(Math.abs(n-cur)<1e-9)return;
    changes.push({x:x,from:cur,to:Math.round(n*1000)/1000});
  });
  if(bad){toast('Hasil hitung tidak valid — '+bad+'.');return}
  if(!changes.length){closeModal();toast('Tidak ada selisih hitung — semua stok sama dengan catatan.');return}
  const backups=changes.map(c=>({x:c.x,stock:c.x.stock}));
  changes.forEach(c=>{
    c.x.stock=c.to;
    pushStockLog(c.x.id,c.to-c.from,'opname','opname '+dayKey(),c.x.cost,{note:'Opname fisik '+dayKey(),by:actorName()});
  });
  if(!saveStore()){
    backups.forEach(b=>{b.x.stock=b.stock});
    changes.forEach(()=>{store.stockLog.pop()});
    toast('Gagal menyimpan opname.');return;
  }
  closeModal();render(currentPage==='recipes'?'recipes':'inventory',true);
  toast('Opname tersimpan · '+changes.length+' bahan berubah selisihnya.');
}
function askDeleteInv(id){
  if(!window.canPerm('inventory','delete')){toast('Role Anda tidak punya izin menghapus bahan.');return}
  const x=invById(id);if(!x){toast('Bahan tidak ditemukan.');return}
  const used=store.recipes.filter(r=>(r.items||[]).some(it=>String(it.invId)===String(id))).length;
  openModal(`<div class="modal-head"><span class="provider-mark" style="--pm:#b0473a">✕</span><div><b>Hapus bahan ${esc(x.name)}?</b><small>${used} resep memakai bahan ini</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
  <p class="modal-text">Bahan akan dihapus dari daftar persediaan${used?' beserta penggunaannya di <b>'+used+' resep</b>':''}. Riwayat log stok tetap tersimpan.</p>
  <div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button>
  <button class="btn btn-danger" data-action="inv-del-confirm:${esc(id)}">Hapus bahan</button></div>`);
}
function deleteInv(id){
  const i=store.inventory.findIndex(x=>String(x.id)===String(id));
  if(i<0){toast('Bahan tidak ditemukan.');return}
  const removed=store.inventory.splice(i,1)[0];
  const touched=store.recipes.filter(r=>(r.items||[]).some(it=>String(it.invId)===String(id)));
  const backups=touched.map(r=>({r:r,items:r.items.slice()}));
  touched.forEach(r=>{r.items=r.items.filter(it=>String(it.invId)!==String(id))});
  if(!saveStore()){
    store.inventory.splice(i,0,removed);
    backups.forEach(b=>{b.r.items=b.items});
    toast('Gagal menyimpan perubahan.');return;
  }
  closeModal();render(currentPage==='recipes'?'recipes':'inventory',true);
  toast('Bahan "'+removed.name+'" dihapus'+(touched.length?' dari '+touched.length+' resep':'')+'.');
}

/* ---------- Resep / BOM ---------- */
/* ---------- Resep: SATU BARIS PER VARIAN ----------
   Produk dengan varian (mis. Cappucino Small & Large) mendapat satu resep —
   dan satu baris daftar — untuk tiap varian. Resep lama yang belum punya
   varian tetap terbaca sebagai resep umum produk (fallback). */
function recipesOfPid(pid){return (store.recipes||[]).filter(r=>String(r.productId)===String(pid))}
function recipeOf(pid){
  const list=recipesOfPid(pid);
  return list.find(r=>!r.variant)||list[0]||undefined;
}
function recipeOfVariant(pid,variant){
  const list=recipesOfPid(pid);
  const v=String(variant||'');
  if(v){const hit=list.find(r=>String(r.variant||'')===v);if(hit)return hit}
  return list.find(r=>!r.variant)||list[0]||undefined;
}
const recipeVariantNames=p=>((p&&p.variants)||[]).map(variantName).filter(Boolean);
/* Jumlah porsi per batch (default 1). Takaran resep dihitung PER BATCH:
   kebutuhan per porsi = takaran ÷ yield, sehingga menjual N porsi memakai
   takaran × N ÷ yield — bukan takaran × N (yang melebih-biaya resep
   multi-porsi sebesar faktor yield). */
const recipeYield=r=>r&&Number(r.yield)>0?Number(r.yield):1;
const portionsMult=(r,portions)=>(Number(portions)||0)/recipeYield(r);
/* Bentangkan resep menjadi daftar pemakaian bahan riil:
   - baris dengan `sub`  = sub-resep produk lain (dibentangkan berulang, anti-loop)
   - baris dengan `v`    = bahan khusus varian (ikut hanya saat varian cocok)
   - baris dengan `waste`= susut (%) 0..99 ikut memperbesar kebutuhan & HPP
   - `mult`             = perporsi × jumlah porsi yang dipesan */
function expandBomItems(items,mult,variant,seen,out){
  (items||[]).forEach(it=>{
    if(it&&it.v&&variant&&String(it.v)!==String(variant))return;
    const wf=1+(Math.max(0,Math.min(99,Number(it&&it.waste)||0))/100);
    if(it&&it.sub){
      const key=String(it.sub);
      if(seen[key])return;                       /* jangan berputar antar sub-resep */
      const sr=recipeOf(key);if(!sr)return;
      const nest=Object.assign({},seen);nest[key]=1;
      /* `it.qty` = porsi sub-resep per batch induk → dibagi yield sub-resep
         (takaran sub-resep juga per batch, bukan per porsi) */
      const subY=Number(sr.yield)>0?Number(sr.yield):1;
      expandBomItems(sr.items,((Number(it.qty)||1)*wf*mult)/subY,variant,nest,out);
      return;
    }
    if(!it||!it.invId)return;
    const q=(Number(it.qty)||0)*wf*mult;
    if(q<=0)return;
    const hit=out.find(o=>String(o.invId)===String(it.invId));
    if(hit)hit.qty+=q;else out.push({invId:String(it.invId),qty:q});
  });
  return out;
}
function bomUsage(r,mult,variant){return expandBomItems((r&&r.items)||[],mult||1,variant,{},[])}
/* Rincian satu baris bahan resep (konversi satuan tampilan, harga per satuan pilihan, susut, subtotal) */
function recipeItemMetrics(it){
  const waste=Math.max(0,Math.min(99,Number(it&&it.waste)||0));
  const wf=1+(waste/100);
  if(it&&it.sub){
    const sp=productById(it.sub);
    const subR=sp?recipeOf(sp.id):null;
    const subPer=subR?(bomCost(subR)/recipeYield(subR)):0;
    const qty=Number(it.qty)||0;
    return {
      isSub:true,isPack:false,subProd:sp,inv:null,
      name:sp?sp.name:'Sub-resep hilang',
      dispQty:qty,unit:'porsi',baseUnit:'porsi',
      unitCost:subPer,waste:waste,subtotal:qty*subPer*wf
    };
  }
  const x=it&&it.invId?invById(it.invId):null;
  const baseUnit=x?String(x.unit||'pcs'):'';
  const rawU=it&&it.u?String(it.u):baseUnit;
  const toDisp=(rawU&&baseUnit&&unitKey(rawU)!==unitKey(baseUnit))?unitConvert(baseUnit,rawU):1;
  const validU=(toDisp!==null&&toDisp>0)?rawU:baseUnit;
  const fDisp=(validU&&baseUnit&&unitKey(validU)!==unitKey(baseUnit))?(unitConvert(baseUnit,validU)||1):1;
  const fBase=(validU&&baseUnit&&unitKey(validU)!==unitKey(baseUnit))?(unitConvert(validU,baseUnit)||1):1;
  const baseQty=Number(it&&it.qty)||0;
  const dispQty=roundQ(baseQty*fDisp);
  const baseCost=x?(Number(x.cost)||0):0;
  const unitCost=baseCost*fBase;
  const subtotal=baseQty*wf*baseCost;
  const isPack=(it&&it.kind==='pack')||((!it||it.kind!=='raw')&&x&&String(x.cat||'').toLowerCase()==='kemasan');
  return {
    isSub:false,isPack:isPack,subProd:null,inv:x,
    name:x?x.name:'Bahan hilang',
    dispQty:dispQty,unit:validU,baseUnit:baseUnit,
    unitCost:unitCost,waste:waste,subtotal:subtotal
  };
}
/* Rincian biaya batch & HPP per porsi: pisahkan Bahan Baku vs Kemasan & Overhead + estimasi maks. porsi */
function bomBreakdown(r,variant){
  const items=(r&&r.items)||[];
  const yieldN=recipeYield(r);
  const overhead=Math.max(0,Number(r&&r.overhead)||0);
  let rawBatch=0,packBatch=0;
  items.forEach(it=>{
    if(it&&it.v&&variant&&String(it.v)!==String(variant))return;
    const m=recipeItemMetrics(it);
    if(m.isPack)packBatch+=m.subtotal;else rawBatch+=m.subtotal;
  });
  packBatch+=overhead;
  const total=rawBatch+packBatch;
  const rawPer=rawBatch/yieldN;
  const packPer=packBatch/yieldN;
  const hppPer=total/yieldN;
  const rawPct=total>0?Math.round((rawBatch/total)*100):0;
  const packPct=total>0?(100-rawPct):0;
  /* estimasi maks porsi yang bisa diproduksi dari stok persediaan saat ini */
  const perPortionUsage=bomUsage(r,1/yieldN,variant);
  let maxPortions=perPortionUsage.length?Infinity:0;
  perPortionUsage.forEach(u=>{
    const x=invById(u.invId);
    if(!x||u.qty<=0){maxPortions=0;return}
    /* +1e-9 menahan kesalahan titik-koma (mis. 4,8 ÷ 0,1 = 47,999… jangan
       sampai dibulatkan jadi 47 porsi) */
    const avail=Math.floor((Number(x.stock)||0)/u.qty+1e-9);
    if(avail<maxPortions)maxPortions=avail;
  });
  if(!isFinite(maxPortions))maxPortions=0;
  return {
    rawBatch:rawBatch,packBatch:packBatch,overhead:overhead,total:total,
    yieldN:yieldN,rawPer:rawPer,packPer:packPer,hppPer:hppPer,
    rawPct:rawPct,packPct:packPct,maxPortions:maxPortions
  };
}
function bomCost(r,variant){
  if(!r)return 0;
  const ov=Math.max(0,Number(r.overhead)||0);
  return ov+bomUsage(r,1,variant).reduce((n,u)=>{
    const x=invById(u.invId);
    return n+u.qty*(x?Number(x.cost)||0:0);
  },0);
}
function recipeSummary(it){
  const m=recipeItemMetrics(it);
  if(m.isSub)return fmtQty(m.dispQty)+' porsi '+esc(m.name);
  if(!m.inv)return 'Bahan hilang';
  return fmtQty(m.dispQty)+' '+esc(unitShort(m.unit))+' '+esc(m.name);
}
function recipeLogPanel(){
  const logs=recipeLogs().slice().sort((a,b)=>(Number(b.t)||0)-(Number(a.t)||0)).slice(0,10);
  const body=logs.length?logs.map(e=>{
    const p=productById(e.productId);
    const items=(e.items||[]).map(recipeSummary).join(' · ')||'—';
    return `<tr><td>${fmtDate(dayKeyOf(e.t))}<span class="subcell">${e.t?new Date(e.t).toTimeString().slice(0,5):''}</span></td>
      <td><b>${esc(p?p.name:'Produk terhapus')}</b><span class="subcell">${esc(e.note||'Perubahan komposisi')}${e.version?' · '+esc(e.version):''}${Number(e.yield)>1?' · '+e.yield+' porsi per batch':''}</span></td>
      <td>${items}</td><td>${esc(e.by||'—')}</td></tr>`;
  }).join(''):'<tr><td colspan="4" class="empty-state">Belum ada perubahan resep. Setiap penyimpanan resep akan tercatat di sini — transaksi penjualan lama tidak dihitung ulang.</td></tr>';
  return `<div class="panel">
    <div class="panel-head"><div><div class="panel-title">Riwayat perubahan resep</div>
    <div class="panel-caption">Komposisi lama tetap tercatat · COGS pesanan lama tersimpan snapshot</div></div></div>
    <div class="table-wrap"><table><thead><tr><th>Waktu</th><th>Produk</th><th>Komposisi</th><th>Diubah oleh</th></tr></thead><tbody>${body}</tbody></table></div>
  </div>`;
}
const dayKeyOf=ms=>{const d=new Date(Number(ms)||Date.now());return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};

/* ---------- Resep & BOM Studio state ---------- */
let recipeStudioPid='';
let recipeStudioVariant='';
let recipeListFilter='all';
let recipeListQuery='';
let recipeDraft=null;

const BOM_SVG_GRIP='<svg class="bom-ico-grip" width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="5.5" cy="3.5" r="1.2"/><circle cx="10.5" cy="3.5" r="1.2"/><circle cx="5.5" cy="8" r="1.2"/><circle cx="10.5" cy="8" r="1.2"/><circle cx="5.5" cy="12.5" r="1.2"/><circle cx="10.5" cy="12.5" r="1.2"/></svg>';
const BOM_SVG_TREE='<svg class="bom-ico-sub" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22v-6"/><path d="M12 16a5 5 0 0 0 5-5c0-3-2.5-6-5-9-2.5 3-5 6-5 9a5 5 0 0 0 5 5z"/></svg>';
const BOM_SVG_TRASH='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>';
const BOM_SVG_DUP='<svg class="ui-ico sm" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const BOM_SVG_SAVE='<svg class="ui-ico sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>';
const BOM_SVG_BACK='<svg class="ui-ico sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>';

function bumpRecipeVersion(ver){
  const m=/^v?(\d+)\.(\d+)$/.exec(String(ver||'').trim());
  if(!m)return 'v1.1';
  return 'v'+m[1]+'.'+(parseInt(m[2],10)+1);
}
function defaultVariantLabel(){
  /* label untuk resep TANPA varian = "Normal" */
  return 'Normal';
}
/* Varian bawaan studio saat membuka tanpa varian tertentu = "Normal"
   (resep umum produk, disimpan tanpa field variant) */
const defaultVariantFor=()=>'';
function initRecipeDraft(pid,variant,seed){
  const p=productById(pid);
  if(!p)return null;
  const v=String(variant==null?defaultVariantFor(p):variant);
  /* urutan sumber: resep varian itu sendiri → salinan dari varian yang sedang
     diedit (bila varian tujuan belum punya resep) → resep umum produk lama */
  const exact=recipesOfPid(pid).find(r=>String(r.variant||'')===v)||null;
  let src=exact||null;
  if(!src&&seed)src=seed;
  /* varian "Normal" (kosong) TIDAK mewarisi resep varian lain — bila resep
     umumnya belum ada, studio mulai kosong agar tidak menyalin resep Small/Large. */
  if(!src&&v)src=recipeOfVariant(pid,v);
  const r=src;
  const items=(r&&r.items?r.items.map(it=>{
    const o={qty:Number(it.qty)||0};
    if(it.sub)o.sub=String(it.sub);
    else o.invId=String(it.invId||'');
    if(it.v)o.v=String(it.v);
    if(it.u)o.u=String(it.u);
    if(Number(it.waste)>0)o.waste=Number(it.waste);
    if(it.kind)o.kind=String(it.kind);
    return o;
  }):[]);
  return {
    pid:String(pid),
    variant:v,
    sku:String((r&&r.sku)||(p.sku)||autoSkuFor(p.name)),
    variantLabel:v?String(v):'Normal',
    simVariant:v||'',
    yield:(r&&Number(r.yield)>0)?Number(r.yield):1,
    yieldUnit:String((r&&r.yieldUnit)||'Porsi'),
    version:String((r&&r.version)||'v1.0'),
    active:r?(r.active!==false):true,
    overhead:Number(r&&r.overhead)||0,
    notes:String((r&&r.notes)||''),
    simPrice:null,
    items:items
  };
}
function activeDraftPrice(d,p){
  if(d&&d.simPrice!==null&&isFinite(Number(d.simPrice))&&Number(d.simPrice)>=0)return Number(d.simPrice);
  /* harga jual memakai aturan varian yang sama dengan daftar resep & kartu menu */
  if(d&&d.simVariant)return variantPrice(p,d.simVariant);
  return Number(p&&p.price)||0;
}
function fmtUnitPrice(unitCost,unit){
  const rounded=unitCost>=100?Math.round(unitCost):(Math.round(unitCost*10)/10);
  const str=rounded.toLocaleString('id-ID',{maximumFractionDigits:1});
  return 'Rp '+str+'/'+unitShort(unit);
}
function recipeStudioRowHtml(it,i,p,canWrite){
  const dis=canWrite?'':' disabled';
  const m=recipeItemMetrics(it);
  const variants=((p&&p.variants)||[]).map(variantName).filter(Boolean);
  const varTag=variants.length
    ? `<select class="bom-var-pill" data-bom-var="${i}" aria-label="Varian khusus"${dis}><option value="">Semua varian</option>${variants.map(v=>`<option value="${esc(v)}"${String(it.v||'')===v?' selected':''}>${esc(v)}</option>`).join('')}</select>`
    : '';
  if(it.sub){
    const subOpts=products.filter(pp=>String(pp.id)!==String(p&&p.id)&&recipeOf(pp.id)).map(pp=>
      `<option value="${esc(String(pp.id))}"${String(it.sub)===String(pp.id)?' selected':''}>${esc(pp.name)} (Sub-Resep)</option>`
    ).join('');
    return `<tr class="bom-tr bom-tr-sub" data-bom-idx="${i}">
      <td class="bom-td-name">
        <div class="bom-name-cell">
          <span class="bom-grip">${BOM_SVG_GRIP}</span>
          <select class="bom-cell-in bom-pick-sel" data-bom-sub="${i}" aria-label="Pilih sub-resep"${dis}>${subOpts||'<option value="">Sub-resep hilang</option>'}</select>
          <span class="bom-sub-badge" title="Sub-resep">${BOM_SVG_TREE}</span>
          ${varTag}
        </div>
      </td>
      <td class="bom-td-qty"><input class="bom-cell-in num-in" data-bom-qty="${i}" inputmode="decimal" value="${fmtQty(m.dispQty)}" aria-label="Takaran sub-resep"${dis}></td>
      <td class="bom-td-unit"><span class="bom-cell-static">Porsi</span></td>
      <td class="bom-td-waste"><div class="bom-waste-box"><input class="bom-cell-in num-in" data-bom-waste="${i}" inputmode="decimal" value="${m.waste}" aria-label="Susut persen"${dis}><span>%</span></div></td>
      <td class="bom-td-price"><span class="bom-price-pill" data-bom-uprice="${i}">${esc(fmtUnitPrice(m.unitCost,'porsi'))}</span></td>
      <td class="bom-td-sub" data-bom-subcost="${i}">${money(Math.round(m.subtotal))}</td>
      <td class="bom-td-act">${canWrite?`<button type="button" class="bom-del-btn" data-action="recipe-remove:${i}" aria-label="Hapus baris">${BOM_SVG_TRASH}</button>`:''}</td>
    </tr>`;
  }
  const x=m.inv;
  const invOpts=store.inventory.map(inv=>
    `<option value="${esc(String(inv.id))}"${String(it.invId)===String(inv.id)?' selected':''}>${esc(inv.name)}</option>`
  ).join('');
  const units=x?compatibleUnits(x.unit):[{v:m.unit||'pcs',l:unitDisplayName(m.unit||'pcs')}];
  const unitOpts=units.map(u=>
    `<option value="${esc(u.v)}"${unitKey(u.v)===unitKey(m.unit)?' selected':''}>${esc(u.l)}</option>`
  ).join('');
  return `<tr class="bom-tr${m.isPack?' bom-tr-pack':''}" data-bom-idx="${i}">
    <td class="bom-td-name">
      <div class="bom-name-cell">
        <span class="bom-grip">${BOM_SVG_GRIP}</span>
        <select class="bom-cell-in bom-pick-sel" data-bom-inv="${i}" aria-label="Pilih bahan baku"${dis}>${invOpts||'<option value="">Bahan hilang</option>'}</select>
        ${m.isPack?'<span class="bom-kind-tag is-pack">Kemasan</span>':''}
        ${varTag}
      </div>
    </td>
    <td class="bom-td-qty"><input class="bom-cell-in num-in" data-bom-qty="${i}" inputmode="decimal" value="${fmtQty(m.dispQty)}" aria-label="Takaran bahan"${dis}></td>
    <td class="bom-td-unit"><select class="bom-cell-in bom-unit-sel" data-bom-unit="${i}" aria-label="Satuan takaran"${dis}>${unitOpts}</select></td>
    <td class="bom-td-waste"><div class="bom-waste-box"><input class="bom-cell-in num-in" data-bom-waste="${i}" inputmode="decimal" value="${m.waste}" aria-label="Susut persen"${dis}><span>%</span></div></td>
    <td class="bom-td-price"><span class="bom-price-pill" data-bom-uprice="${i}">${esc(fmtUnitPrice(m.unitCost,m.unit))}</span></td>
    <td class="bom-td-sub" data-bom-subcost="${i}">${money(Math.round(m.subtotal))}</td>
    <td class="bom-td-act">${canWrite?`<button type="button" class="bom-del-btn" data-action="recipe-remove:${i}" aria-label="Hapus baris">${BOM_SVG_TRASH}</button>`:''}</td>
  </tr>`;
}
function recipeStudioHtml(){
  const d=recipeDraft||initRecipeDraft(recipeStudioPid);
  if(!d){recipeStudioPid='';return recipesListHtml()}
  recipeDraft=d;
  const p=productById(d.pid);
  if(!p){recipeStudioPid='';recipeDraft=null;return recipesListHtml()}
  const canWrite=window.canPerm('recipes','update');
  const dis=canWrite?'':' disabled';
  const eco=recipeEconomics({items:d.items,yield:d.yield,overhead:d.overhead},d.simVariant,activeDraftPrice(d,p));
  const bd=eco.bd,price=eco.price,hpp=eco.hpp,gp=eco.gp,margin=eco.margin,fc=eco.fc;
  const mCls=marginCls(price,gp);
  const prodOpts=products.map(pp=>{
    const hasR=!!recipeOf(pp.id);
    return `<option value="${esc(String(pp.id))}"${String(pp.id)===String(p.id)?' selected':''}>${esc(pp.name)}${hasR?' ✓':''}</option>`;
  }).join('');
  const variants=(p.variants||[]).map(variantName).filter(Boolean);
  /* opsi varian untuk studio: varian produk + varian yang sedang dibuka
     (bila varian itu sudah punya resep sendiri walau tak ada di p.variants) */
  const curVariant=String(d.variant||'');
  const variantOpts=(function(){
    const list=variants.slice();
    if(curVariant&&list.indexOf(curVariant)<0)list.push(curVariant);
    /* "Normal" = resep tanpa varian (resep umum produk) — selalu tersedia,
       baik untuk produk ber-varian (Small/Large) maupun produk tanpa varian. */
    return [{v:'',l:'Normal'}].concat(list.map(v=>({v:v,l:v})))
      .map(o=>`<option value="${esc(o.v)}"${o.v===curVariant?' selected':''}>${esc(o.l)}</option>`).join('');
  })();
  const yieldUnits=['Porsi','Cup','Gelas','Piring','Mangkuk','Batch','Botol','Pcs'];
  if(d.yieldUnit&&yieldUnits.indexOf(d.yieldUnit)<0)yieldUnits.unshift(d.yieldUnit);
  const rows=d.items.length
    ? d.items.map((it,i)=>recipeStudioRowHtml(it,i,p,canWrite)).join('')
    : `<tr><td colspan="7" class="bom-empty-row">Belum ada komposisi bahan baku. Klik <b>+ Tambah Bahan Baku</b> di bawah untuk memasukkan takaran (mis. 18 gr kopi, 150 ml susu, 1 ml sirup).</td></tr>`;
  const priceDiff=d.simPrice!==null&&Number(d.simPrice)!==(Number(p.price)||0);

  return `<div class="bom-studio" id="bomStudio">
    <div class="bom-topbar">
      <div class="bom-crumb-group">
        <h1 class="bom-studio-title">${esc(p.name)}${d.variantLabel?` <span class="bom-title-var">(${esc(d.variantLabel)})</span>`:''}</h1>
      </div>
      <div class="bom-top-actions">
        <button type="button" class="bom-crumb-back" data-action="recipe-back" title="Kembali ke daftar resep">${BOM_SVG_BACK} Kembali</button>
        ${canWrite?`<button type="button" class="btn bom-btn-dup" data-action="recipe-dup">${BOM_SVG_DUP} Duplikat Resep</button>
        <button type="button" class="btn btn-primary bom-btn-save" data-action="recipe-save">${BOM_SVG_SAVE} Simpan Resep</button>`:''}
      </div>
    </div>

    <div class="bom-studio-grid">
      <div class="bom-studio-main">
        <!-- Kartu 1: Produk & Yield -->
        <section class="bom-card">
          <div class="bom-card-head">
            <h2>Produk &amp; Yield</h2>
          </div>
          <div class="bom-meta-grid">
            <div class="bom-meta-item">
              <label for="bomSwitchProd">Nama Produk</label>
              <select class="bom-meta-in" id="bomSwitchProd">${prodOpts}</select>
            </div>
            <div class="bom-meta-item">
              <label for="bomSku">SKU</label>
              <input class="bom-meta-in" id="bomSku" maxlength="24" placeholder="KSA-001" value="${esc(d.sku)}"${dis}>
            </div>
            <div class="bom-meta-item">
              <label for="bomVariantSel">Varian / Ukuran</label>
              <select class="bom-meta-in" id="bomVariantSel" aria-label="Pilih varian resep">${variantOpts}</select>
            </div>
            <div class="bom-meta-item">
              <label for="bomYield">Hasil Jadi (Yield)</label>
              <div class="bom-yield-wrap">
                <input class="bom-meta-in num-in" id="bomYield" inputmode="numeric" value="${Number(d.yield)>1?Number(d.yield):''}" placeholder="1"${dis}>
                <select class="bom-meta-in bom-yield-unit" id="bomYieldUnit"${dis}>${yieldUnits.map(u=>`<option value="${esc(u)}"${u===d.yieldUnit?' selected':''}>${esc(u)}</option>`).join('')}</select>
              </div>
            </div>
          </div>
        </section>

        <!-- Kartu 2: Komposisi Bahan Baku & Kemasan -->
        <section class="bom-card">
          <div class="bom-card-head">
            <div>
              <h2>Komposisi Bahan Baku &amp; Kemasan</h2>
              <p class="bom-card-sub">Atur takaran per batch dalam gr, ml, kg, liter, atau pcs — konversi satuan &amp; susut dihitung otomatis.</p>
            </div>
          </div>

          <div class="table-wrap bom-table-wrap">
            <table class="bom-comp-table">
              <thead>
                <tr>
                  <th>Nama Bahan</th>
                  <th class="col-qty">Takaran</th>
                  <th class="col-unit">Satuan</th>
                  <th class="col-waste">Susut (%)</th>
                  <th class="col-price">Harga Satuan</th>
                  <th class="col-sub">Subtotal</th>
                  <th class="col-act"></th>
                </tr>
              </thead>
              <tbody id="bomCompBody">${rows}</tbody>
            </table>
          </div>

          ${canWrite?`<div class="bom-add-bar">
            <button type="button" class="bom-add-link" data-action="recipe-add" ${store.inventory.length?'':'disabled'}>＋ Tambah Bahan Baku</button>
            <button type="button" class="bom-add-link secondary" data-action="recipe-add-pack">＋ Tambah Kemasan</button>
            ${!store.inventory.length?`<span class="bom-no-inv">Belum ada bahan di Persediaan — <button type="button" class="link-btn" data-action="inv-add">Tambah bahan dulu</button></span>`:''}
          </div>`:''}
        </section>

        <!-- Kartu 3: Instruksi Dapur & Simulasi Batch -->
        <section class="bom-card bom-card-extras">
          <label class="field" style="margin-bottom:0">
            <span>Instruksi Singkat Dapur / KDS (opsional)</span>
            <input class="input" id="bomNotes" maxlength="200" value="${esc(d.notes)}" placeholder="Contoh: Ekstrak espresso 30 detik, tuang di atas susu &amp; es"${dis}>
          </label>
          <div class="bom-batch-sim">
            <div class="bom-batch-row">
              <label for="bomSimN">Simulasi kebutuhan produksi untuk</label>
              <input class="input input-sm num-in" id="bomSimN" inputmode="decimal" placeholder="10" value="10">
              <span>${esc(d.yieldUnit||'porsi')}</span>
              <button type="button" class="btn btn-sm" data-action="recipe-sim">Hitung Kebutuhan</button>
            </div>
            <div class="bom-sim-out" id="bomSimOut">Klik <b>Hitung Kebutuhan</b> untuk melihat total belanja &amp; kecukupan stok untuk jumlah pesanan tertentu.</div>
          </div>
        </section>
      </div>

      <!-- Sidebar Kanan: Simulasi Biaya & HPP (Real-time) -->
      <aside class="bom-studio-side">
        <div class="bom-sim-card">
          <h2 class="bom-sim-title">Simulasi Biaya &amp; HPP (Real-time)</h2>

          <div class="bom-sim-lines">
            <div class="bom-sim-line">
              <span>Total Bahan Baku</span>
              <b id="bomSimRaw">${money(Math.round(bd.rawPer))}</b>
            </div>
            <div class="bom-sim-line">
              <span>Biaya Kemasan</span>
              <b id="bomSimPack">${money(Math.round(bd.packPer))}</b>
            </div>
          </div>

          <div class="bom-sim-div"><span>total per ${esc((d.yieldUnit||'porsi').toLowerCase())}</span></div>

          <div class="bom-hpp-callout">
            <span>HPP Final per ${esc(d.yieldUnit||'Porsi')}</span>
            <strong id="bomSimHpp">${money(hpp)}</strong>
          </div>

          <div class="bom-price-block">
            <div class="bom-price-head">
              <span>Harga Jual Saat Ini</span>
              <button type="button" class="link-btn" id="bomApplyPriceBtn" data-action="recipe-apply-price" ${priceDiff&&window.canPerm('menu','update')?'':'hidden'}>Simpan ke Menu</button>
            </div>
            <div class="bom-price-edit">
              <span class="bom-rp">Rp</span>
              <input class="bom-price-in num-in" id="bomSimPrice" type="number" min="0" step="500" value="${price}" aria-label="Simulasi harga jual">
            </div>
          </div>

          <div class="bom-margin-block">
            <span class="bom-margin-label">Margin Laba Kotor</span>
            <div class="bom-margin-pill ${mCls}" id="bomSimMargin">${price?(margin.toFixed(1).replace('.',',')+'% ('+money(gp)+')'):'Atur harga jual'}</div>
          </div>

          <div class="bom-kpi-mini">
            <div><span>Food Cost</span><b id="bomSimFc">${price?fc.toFixed(1).replace('.',',')+'%':'—'}</b></div>
            <div><span>Maks. dari Stok</span><b id="bomSimMax">${d.items.length?bd.maxPortions+' '+esc((d.yieldUnit||'porsi').toLowerCase()):'—'}</b></div>
          </div>

          <div class="bom-ratio-block">
            <div class="bom-ratio-track" role="img" aria-label="Proporsi biaya bahan baku dan kemasan">
              <i class="bom-ratio-raw" id="bomBarRaw" style="width:${bd.rawPct}%"></i>
              <i class="bom-ratio-pack" id="bomBarPack" style="width:${bd.packPct}%"></i>
            </div>
            <div class="bom-ratio-legend">
              <div><span class="bom-dot raw"></span>Bahan Baku<b id="bomPctRaw">${bd.rawPct}%</b></div>
              <div><span class="bom-dot pack"></span>Kemasan<b id="bomPctPack">${bd.packPct}%</b></div>
            </div>
          </div>

          <p class="bom-sim-foot">Saat pesanan produk dibuat &amp; dibayar, stok bahan di atas otomatis berkurang sesuai takaran &amp; resep langsung tampil di Dapur (KDS).</p>
        </div>
      </aside>
    </div>
  </div>`;
}
function recipesListHtml(){
  const canWrite=window.canPerm('recipes','update');
  const q=recipeListQuery.trim().toLowerCase();
  /* SATU BARIS PER VARIAN — produk dengan varian (mis. Cappucino Small &
     Large) mendapat satu baris daftar untuk tiap varian, lengkap dengan HPP
     & margin hasil resep varian tersebut. Varian yang belum punya resep
     sendiri memakai resep umum produk sebagai pratinjau. */
  const entries=[];
  products.forEach(p=>{
    const recs=recipesOfPid(p.id);
    const generic=recs.find(r=>!r.variant)||null;
    const names=recipeVariantNames(p).slice();
    recs.forEach(r=>{const v=String(r.variant||'');if(v&&names.indexOf(v)<0)names.push(v)});
    if(!names.length){entries.push({p:p,v:'',label:'',r:generic,fallback:false});return}
    /* produk ber-varian: baris "Normal" (resep tanpa varian) SELALU tampil —
       bila resepnya belum ada, barisnya tetap ada sebagai pintu "Buat Resep". */
    entries.push({p:p,v:'',label:'Normal',r:generic,fallback:false});
    names.forEach(v=>{
      const exact=recs.find(r=>String(r.variant||'')===v)||null;
      entries.push({p:p,v:v,label:v,r:exact||generic,fallback:!exact&&!!generic});
    });
  });
  const enriched=entries.map(e=>{
    const p=e.p,r=e.r;
    const items=(r&&r.items)||[];
    /* Angka disamakan PERSIS dengan "Simulasi Biaya & HPP (Real-time)" di
       Studio memakai recipeEconomics yang sama: baris bahan khusus varian
       ikut difilter sesuai varian baris ini, harga jual memakai harga varian
       bila varian itu punya harga sendiri, dan Food cost memakai desimal
       penuh (tanpa pembulatan) supaya margin + food cost = 100%. */
    const eco=recipeEconomics(r,e.v,variantPrice(p,e.v));
    return {p:p,v:e.v,label:e.label||'',r:r,fallback:e.fallback,items:items,
      bd:items.length?eco.bd:null,hpp:eco.hpp,price:eco.price,gp:eco.gp,
      margin:eco.margin,fc:eco.fc};
  });
  const filtered=enriched.filter(x=>{
    if(recipeListFilter==='done'&&!x.items.length)return false;
    if(recipeListFilter==='none'&&x.items.length)return false;
    if(recipeListFilter==='low'&&(!x.items.length||!x.price||x.margin>=50))return false;
    if(q){
      const hay=[x.p.name,x.label||x.v,x.p.sku,x.r&&x.r.sku,x.p.cat,x.items.map(it=>recipeItemMetrics(it).name).join(' ')].filter(Boolean).join(' ').toLowerCase();
      if(hay.indexOf(q)<0)return false;
    }
    return true;
  });
  const rows=filtered.length?filtered.map(x=>{
    const p=x.p,r=x.r,items=x.items,bd=x.bd,hpp=x.hpp,price=x.price,gp=x.gp,margin=x.margin,fc=x.fc;
    const mCls=marginCls(price,gp);
    const pills=items.slice(0,3).map(it=>`<span class="bom-ing-chip">${recipeSummary(it)}</span>`).join('')
      +(items.length>3?`<span class="bom-ing-more">+${items.length-3}</span>`:'');
    const sku=(r&&r.sku)||p.sku||'';
    const ver=(r&&r.version)||'';
    const nameCell=`<b>${esc(p.name)}${x.label?' ('+esc(x.label)+')':''}</b>`+
      `<span class="subcell">${sku?esc(sku)+' · ':''}${esc(p.cat||'Menu')} · ${money(price)}${ver?' · '+esc(ver):''}</span>`+
      (x.v?'<span class="bom-var-tag">Varian</span>':'')+
      (x.fallback?'<span class="bom-var-tag is-plain" title="Belum ada resep khusus varian ini — klik edit lalu simpan untuk membuatnya">resep umum</span>':'');
    return `<tr class="bom-list-row">
      <td>${nameCell}</td>
      <td>${items.length?`<div class="bom-ing-chips">${pills}</div>`:'<span class="status pending">Belum ada resep</span>'}</td>
      <td class="num-cell">${items.length?money(hpp)+'<span class="subcell">yield '+recipeYield(r)+' '+esc((r&&r.yieldUnit)||'porsi')+'</span>':'—'}</td>
      <td>${items.length&&price?`<span class="bom-margin-pill ${mCls}">${margin.toFixed(1).replace('.',',')}% · ${money(gp)}</span>`:'—'}</td>
      <td class="num-cell">${items.length&&price?(fc>60?'<span class="status cancelled">'+fc.toFixed(1).replace('.',',')+'%</span>':fc>40?'<span class="status pending">'+fc.toFixed(1).replace('.',',')+'%</span>':'<span class="status ready">'+fc.toFixed(1).replace('.',',')+'%</span>'):'—'}</td>
      <td class="num-cell">${items.length?`<b>${bd.maxPortions}</b><span class="subcell">porsi siap</span>`:'—'}</td>
      <td style="text-align:right">
        <button class="btn btn-sm${items.length?'':' btn-primary'}" data-action="recipe-edit:${esc(String(p.id))}${x.v?'|'+esc(x.v):''}">${items.length?(canWrite?'Edit Resep':'Lihat Resep'):'Buat Resep →'}</button>
      </td>
    </tr>`;
  }).join(''):`<tr><td colspan="7" class="empty-state">${products.length?'Tidak ada produk yang cocok dengan filter ini.':
    `<div class="bom-empty-cta">
      <b>Belum ada produk &amp; resep</b>
      <p>Tambahkan produk pertama lalu langsung atur takaran bahan bakunya (gr, ml, pcs) di Studio Resep &amp; BOM.</p>
      <div class="bom-empty-btns">
        ${canWrite?'<button type="button" class="btn btn-primary" data-action="recipe-new">＋ Buat Resep Pertama</button>':''}
        ${window.canPerm('inventory','create')?'<button type="button" class="btn" data-action="inv-add">＋ Tambah Bahan Baku</button>':''}
      </div>
    </div>`}</td></tr>`;

  const withRec=enriched.filter(x=>x.items.length);
  const avgHpp=withRec.length?Math.round(withRec.reduce((n,x)=>n+x.hpp,0)/withRec.length):0;
  const withPrice=withRec.filter(x=>x.price>0);
  const avgMargin=withPrice.length?(withPrice.reduce((n,x)=>n+x.margin,0)/withPrice.length):0;
  const lowMarginCount=withPrice.filter(x=>x.margin<50).length;

  return `${heading('Resep & Bill of Materials','Atur takaran bahan baku per produk (gr, ml, pcs), hitung HPP &amp; margin laba otomatis secara real-time, tampilkan resep di Dapur, dan potong stok bahan baku otomatis saat dipesan.',
    (canWrite?'<button class="btn btn-primary" data-action="recipe-new"><span class="btn-icon">＋</span> Tambah Resep</button>':'')+
    '<button class="btn" data-page="inventory">Persediaan →</button>')}
  <div class="stats-grid">
    ${stat('Resep per varian',withRec.length+' / '+enriched.length,'baris resep (produk × varian)','✓',(enriched.length-withRec.length)+' belum diatur')}
    ${stat('Rata-rata HPP',withRec.length?money(avgHpp):'—','biaya pokok per porsi','↘',withRec.length?'termasuk susut & kemasan':'buat resep dulu')}
    ${stat('Rata-rata Margin',withPrice.length?avgMargin.toFixed(1).replace('.',',')+'%':'—','margin laba kotor produk','⌁',lowMarginCount?lowMarginCount+' margin < 50%':'semua sehat')}
    ${stat('Bahan tersedia',String(store.inventory.length),'jenis bahan di Persediaan','▧',money(invValue()))}
  </div>
  <div class="panel">
    <div class="panel-head bom-list-head">
      <div>
        <div class="panel-title">Daftar Resep &amp; Margin Produk</div>
        <div class="panel-caption">Satu baris per varian — klik <b>Edit Resep</b> / <b>Buat Resep</b> untuk membuka Studio Komposisi &amp; Simulasi HPP Real-time</div>
      </div>
      <div class="bom-list-tools">
        <input class="input input-sm" id="recipeSearch" type="search" placeholder="⌕ Cari produk atau bahan…" value="${esc(recipeListQuery)}" autocomplete="off">
      </div>
    </div>
    <div class="bom-filter-bar">
      <button type="button" class="filter-chip${recipeListFilter==='all'?' selected':''}" data-action="recipe-filter:all">Semua · ${enriched.length}</button>
      <button type="button" class="filter-chip${recipeListFilter==='done'?' selected':''}" data-action="recipe-filter:done">Ber-resep · ${withRec.length}</button>
      <button type="button" class="filter-chip${recipeListFilter==='none'?' selected':''}" data-action="recipe-filter:none">Belum ada resep · ${enriched.length-withRec.length}</button>
      <button type="button" class="filter-chip${recipeListFilter==='low'?' selected':''}" data-action="recipe-filter:low">Margin &lt; 50% · ${lowMarginCount}</button>
    </div>
    <div class="table-wrap"><table class="bom-list-table">
      <thead><tr><th>Produk / Varian</th><th>Komposisi Bahan</th><th style="text-align:right">HPP / Porsi</th><th>Margin Laba Kotor</th><th style="text-align:right">Food Cost</th><th style="text-align:right">Estimasi Stok</th><th style="text-align:right">Aksi</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <div class="hint">Saat pesanan dibuat &amp; dibayar, stok bahan baku dipotong otomatis sesuai takaran (termasuk susut %) dan resep langsung muncul di <b>Dapur / KDS</b>.</div>
  </div>
  ${recipeLogPanel()}`;
}
function recipesPage(){
  if(recipeStudioPid&&productById(recipeStudioPid))return recipeStudioHtml();
  recipeStudioPid='';
  return recipesListHtml();
}
function refreshBomLive(){
  const d=recipeDraft;
  const root=document.getElementById('bomStudio');
  if(!d||!root)return;
  const p=productById(d.pid);
  if(!p)return;
  d.items.forEach((it,i)=>{
    const m=recipeItemMetrics(it);
    const upEl=root.querySelector('[data-bom-uprice="'+i+'"]');
    if(upEl)upEl.textContent=fmtUnitPrice(m.unitCost,m.isSub?'porsi':m.unit);
    const scEl=root.querySelector('[data-bom-subcost="'+i+'"]');
    if(scEl)scEl.textContent=money(Math.round(m.subtotal));
  });
  const eco=recipeEconomics({items:d.items,yield:d.yield,overhead:d.overhead},d.simVariant,activeDraftPrice(d,p));
  const bd=eco.bd,price=eco.price,hpp=eco.hpp,gp=eco.gp,margin=eco.margin,fc=eco.fc;
  const mCls=marginCls(price,gp);
  const set=(id,val)=>{const el=document.getElementById(id);if(el)el.textContent=val};
  set('bomSimRaw',money(Math.round(bd.rawPer)));
  set('bomSimPack',money(Math.round(bd.packPer)));
  set('bomSimHpp',money(hpp));
  set('bomSimFc',price?fc.toFixed(1).replace('.',',')+'%':'—');
  set('bomSimMax',d.items.length?bd.maxPortions+' '+String(d.yieldUnit||'porsi').toLowerCase():'—');
  set('bomPctRaw',bd.rawPct+'%');
  set('bomPctPack',bd.packPct+'%');
  const mEl=document.getElementById('bomSimMargin');
  if(mEl){
    mEl.className='bom-margin-pill '+mCls;
    mEl.textContent=price?(margin.toFixed(1).replace('.',',')+'% ('+money(gp)+')'):'Atur harga jual';
  }
  const bRaw=document.getElementById('bomBarRaw'),bPack=document.getElementById('bomBarPack');
  if(bRaw)bRaw.style.width=bd.rawPct+'%';
  if(bPack)bPack.style.width=bd.packPct+'%';
  const apBtn=document.getElementById('bomApplyPriceBtn');
  if(apBtn){
    const diff=d.simPrice!==null&&Number(d.simPrice)!==(Number(p.price)||0);
    apBtn.hidden=!(diff&&window.canPerm('menu','update'));
  }
}
function bomSyncRow(i){
  const d=recipeDraft;
  const root=document.getElementById('bomStudio');
  if(!d||!root||!d.items[i])return;
  const it=d.items[i];
  const qtyEl=root.querySelector('[data-bom-qty="'+i+'"]');
  const unitEl=root.querySelector('[data-bom-unit="'+i+'"]');
  const wasteEl=root.querySelector('[data-bom-waste="'+i+'"]');
  const varEl=root.querySelector('[data-bom-var="'+i+'"]');
  const rawDisp=qtyEl?parseAmount(qtyEl.value):0;
  if(it.sub){
    if(isFinite(rawDisp)&&rawDisp>0)it.qty=roundQ(rawDisp);
    else it.qty=0;
  }else{
    const x=invById(it.invId);
    const chosenU=(unitEl&&unitEl.value)||it.u||(x?x.unit:'');
    it.u=chosenU;
    if(x&&isFinite(rawDisp)&&rawDisp>0){
      const f=unitConvert(chosenU,x.unit);
      it.qty=roundQ(rawDisp*(f||1));
    }else{
      it.qty=0;
    }
  }
  const w=wasteEl?parseAmount(wasteEl.value):0;
  it.waste=(isFinite(w)&&w>=0&&w<=99)?w:0;
  if(varEl){if(varEl.value)it.v=varEl.value;else delete it.v}
  refreshBomLive();
}
function bomRowInvChanged(i){
  const d=recipeDraft;
  const root=document.getElementById('bomStudio');
  if(!d||!root||!d.items[i])return;
  const sel=root.querySelector('[data-bom-inv="'+i+'"]');
  if(!sel)return;
  const newId=String(sel.value||'');
  const x=invById(newId);
  if(!x)return;
  const it=d.items[i];
  it.invId=newId;
  it.u=defaultRecipeUnit(x.unit);
  delete it.kind;
  const unitSel=root.querySelector('[data-bom-unit="'+i+'"]');
  if(unitSel){
    unitSel.innerHTML=compatibleUnits(x.unit).map(u=>
      `<option value="${esc(u.v)}"${unitKey(u.v)===unitKey(it.u)?' selected':''}>${esc(u.l)}</option>`
    ).join('');
  }
  bomSyncRow(i);
  render('recipes',true);
}
function bomRowSubChanged(i){
  const d=recipeDraft;
  const root=document.getElementById('bomStudio');
  if(!d||!root||!d.items[i])return;
  const sel=root.querySelector('[data-bom-sub="'+i+'"]');
  if(!sel)return;
  d.items[i].sub=String(sel.value||'');
  bomSyncRow(i);
}
function readRecipeDraft(){
  const d=recipeDraft;
  const root=document.getElementById('bomStudio')||modalEl;
  if(!d||!root)return;
  const skuEl=root.querySelector('#bomSku');
  if(skuEl)d.sku=String(skuEl.value||'').trim().slice(0,32);
  const vsEl=root.querySelector('#bomVariantSel');
  if(vsEl){
    const v=String(vsEl.value||'');
    if(v!==String(d.variant||'')){d.variant=v;d.variantLabel=v||'Normal'}
  }
  const y=root.querySelector('#bomYield');
  if(y){
    const n=parseInt(String(y.value||'').replace(/\D/g,''),10);
    d.yield=(isFinite(n)&&n>=1&&n<=1000)?n:1;
  }
  const yu=root.querySelector('#bomYieldUnit');
  if(yu)d.yieldUnit=String(yu.value||'Porsi').trim().slice(0,16);
  const ov=root.querySelector('#bomOverhead');
  if(ov){
    const n=parseAmount(ov.value);
    d.overhead=(isFinite(n)&&n>=0)?Math.round(n):0;
  }
  const nt=root.querySelector('#bomNotes');
  if(nt)d.notes=String(nt.value||'').trim().slice(0,300);
  let bad=false;
  d.items.forEach((it,i)=>{
    const qtyEl=root.querySelector('[data-bom-qty="'+i+'"]');
    const unitEl=root.querySelector('[data-bom-unit="'+i+'"]');
    const wasteEl=root.querySelector('[data-bom-waste="'+i+'"]');
    const varEl=root.querySelector('[data-bom-var="'+i+'"]');
    if(qtyEl){
      const n=parseAmount(qtyEl.value);
      if(!isFinite(n)||n<=0){bad=true}
      else if(it.sub){it.qty=roundQ(n)}
      else{
        const x=invById(it.invId);
        const chosenU=(unitEl&&unitEl.value)||it.u||(x?x.unit:'');
        it.u=chosenU;
        const f=(x&&chosenU&&unitKey(chosenU)!==unitKey(x.unit))?(unitConvert(chosenU,x.unit)||1):1;
        it.qty=roundQ(n*f);
      }
    }
    if(wasteEl){
      const w=parseAmount(wasteEl.value);
      it.waste=(isFinite(w)&&w>=0&&w<=99)?w:0;
    }
    if(varEl){if(varEl.value)it.v=varEl.value;else delete it.v}
  });
  if(bad)throw new Error('qty');
}
/* buka studio: argumen "pid" atau "pid|varian" (varian menentukan resep
   mana yang dibuka — tiap varian punya resep, HPP & margin sendiri) */
function openRecipe(arg){
  if(!window.canPerm('recipes','read')){toast('Role Anda tidak punya izin membuka resep.');return}
  const bits=String(arg==null?'':arg).split('|');
  const pid=bits[0];
  const variant=bits.length>1?bits.slice(1).join('|'):'';
  const p=productById(pid);if(!p){toast('Produk tidak ditemukan.');return}
  closeModal();
  recipeStudioPid=String(pid);
  recipeStudioVariant=String(variant||defaultVariantFor(p));
  recipeDraft=initRecipeDraft(String(pid),recipeStudioVariant);
  render('recipes',true);
  window.scrollTo({top:0,behavior:'smooth'});
}
function openRecipeNew(){
  if(!window.canPerm('recipes','update')){toast('Role Anda tidak punya izin membuat resep.');return}
  const noRec=products.filter(p=>!recipeOf(p.id));
  const hasAny=products.length>0;
  const pickOpts=(noRec.length?noRec:products).map(p=>
    `<option value="${esc(String(p.id))}">${esc(p.name)} (${money(p.price)})${recipeOf(p.id)?' — sudah ada resep (edit)':''}</option>`
  ).join('');
  const canCreateMenu=window.canPerm('menu','create');
  const newProdFields=`<div class="field-row">
      <label class="field"><span>Nama produk baru</span><input class="input" id="bomNewName" maxlength="44" placeholder="Contoh: Nasi Goreng Spesial"></label>
      <label class="field"><span>Kategori</span><select class="input" id="bomNewCat">${CATEGORIES.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select></label>
    </div>
    <div class="field-row">
      <label class="field"><span>Harga jual (Rp)</span><input class="input" id="bomNewPrice" type="number" min="0" step="500" placeholder="28000"></label>
      <label class="field"><span>SKU (opsional)</span><input class="input" id="bomNewSku" maxlength="24" placeholder="Otomatis jika kosong"></label>
    </div>
    <div class="modal-actions">
      <button type="button" class="btn" data-action="close-modal">Batal</button>
      <button type="button" class="btn btn-primary" data-action="recipe-new-create">Buat Produk &amp; Atur Resep →</button>
    </div>`;
  openModal(`<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">＋</span><div><b>${hasAny?'Pilih Produk untuk Diatur Resepnya':'Buat Produk &amp; Resep Pertama'}</b><small>${hasAny?'Produk dari Menu &amp; produk sudah terhubung otomatis — tinggal pilih, tidak perlu ketik ulang':'Belum ada menu — buat produk pertama lalu langsung atur takaran bahan bakunya'}</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
    ${hasAny?`<div class="bom-new-sec">
      <label class="field"><span>Pilih produk dari Menu &amp; produk</span>
        <select class="input" id="bomNewPick">${pickOpts}</select>
      </label>
      <div class="modal-actions" style="margin-top:8px">
        <button type="button" class="btn" data-action="close-modal">Batal</button>
        <button type="button" class="btn btn-primary" data-action="recipe-new-open">Buka Studio Resep →</button>
      </div>
      ${canCreateMenu?`<details class="bom-new-more"><summary>＋ Produk belum ada di Menu? Buat produk baru di sini</summary><div style="margin-top:12px">${newProdFields}</div></details>`:''}
    </div>`:(canCreateMenu?newProdFields:'<div class="modal-actions"><button type="button" class="btn" data-action="close-modal">Tutup</button></div>')}`);
  const nm=document.getElementById('bomNewName');
  if(!hasAny&&nm)nm.focus();
}
function recipeNewOpen(){
  const pid=fieldVal('bomNewPick');
  if(!pid){toast('Pilih produk terlebih dahulu.');return}
  openRecipe(pid);
}
function recipeNewCreate(){
  if(!window.canPerm('menu','create')){toast('Role Anda tidak punya izin menambah produk.');return}
  const name=fieldVal('bomNewName');
  const price=parseInt(fieldVal('bomNewPrice'),10)||0;
  const cat=fieldVal('bomNewCat')||'Makanan';
  const sku=fieldVal('bomNewSku').slice(0,24)||autoSkuFor(name);
  if(!name){toast('Nama produk wajib diisi.');return}
  const id='m'+Date.now();
  products.push({id:id,name:name,sku:sku,price:Math.max(0,price),stock:20,sold:0,cat:cat,type:'',variants:[],available:true,image:''});
  store.products=products;
  if(!saveStore()){products.pop();toast('Gagal menyimpan produk baru.');return}
  toast('Produk "'+name+'" dibuat — silakan tambahkan bahan baku & takarannya.');
  openRecipe(id);
}
function recipeAdd(){
  const d=recipeDraft;if(!d)return;
  if(!window.canPerm('recipes','update')){toast('Role Anda tidak punya izin mengubah resep.');return}
  if(!store.inventory.length){toast('Belum ada bahan di Persediaan — tambahkan bahan dulu.');return}
  try{readRecipeDraft()}catch(e){}
  const usedInv=d.items.filter(it=>it.invId).map(it=>String(it.invId));
  const rawList=store.inventory.filter(x=>String(x.cat||'').toLowerCase()!=='kemasan');
  const pool=rawList.length?rawList:store.inventory;
  const next=pool.find(x=>usedInv.indexOf(String(x.id))<0)||pool[0];
  const u=defaultRecipeUnit(next.unit);
  const f=unitConvert(u,next.unit)||1;
  const starterDisp=(unitKey(u)==='g'||unitKey(u)==='ml')?10:1;
  d.items.push({invId:String(next.id),qty:roundQ(starterDisp*f),u:u,waste:0});
  render('recipes',true);
  const lastQty=document.querySelector('[data-bom-qty="'+(d.items.length-1)+'"]');
  if(lastQty){lastQty.focus();lastQty.select()}
}
function recipeAddPack(){
  const d=recipeDraft;if(!d)return;
  if(!window.canPerm('recipes','update')){toast('Role Anda tidak punya izin mengubah resep.');return}
  try{readRecipeDraft()}catch(e){}
  const usedInv=d.items.filter(it=>it.invId).map(it=>String(it.invId));
  const packList=store.inventory.filter(x=>String(x.cat||'').toLowerCase()==='kemasan');
  const unusedPack=packList.find(x=>usedInv.indexOf(String(x.id))<0);
  if(unusedPack){
    const u=defaultRecipeUnit(unusedPack.unit);
    const f=unitConvert(u,unusedPack.unit)||1;
    d.items.push({invId:String(unusedPack.id),qty:roundQ(1*f),u:u,waste:0,kind:'pack'});
    render('recipes',true);
    const lastQty=document.querySelector('[data-bom-qty="'+(d.items.length-1)+'"]');
    if(lastQty){lastQty.focus();lastQty.select()}
    return;
  }
  /* belum ada item Kemasan (atau semua sudah terpakai) → buka form tambah kemasan baru lalu otomatis masuk ke resep */
  openInvForm('new',{cat:'Kemasan',unit:'pcs',autoAddKind:'pack'});
}
function recipeToggleKind(i){
  const d=recipeDraft;if(!d||!d.items[i]||d.items[i].sub)return;
  try{readRecipeDraft()}catch(e){}
  const m=recipeItemMetrics(d.items[i]);
  d.items[i].kind=m.isPack?'raw':'pack';
  render('recipes',true);
}
function recipeRemove(i){
  const d=recipeDraft;if(!d)return;
  try{readRecipeDraft()}catch(e){}
  d.items.splice(Number(i)||0,1);
  render('recipes',true);
}
function openRecipeDup(){
  const d=recipeDraft;if(!d)return;
  const curP=productById(d.pid);
  const targets=products.filter(pp=>String(pp.id)!==String(d.pid));
  if(!targets.length){toast('Tambahkan produk lain terlebih dahulu untuk menduplikat resep.');return}
  const opts=targets.map(pp=>`<option value="${esc(String(pp.id))}">${esc(pp.name)}${recipeOf(pp.id)?' (sudah ada resep — akan ditimpa)':''}</option>`).join('');
  openModal(`<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">✽</span><div><b>Duplikat Resep</b><small>Salin komposisi ${curP?esc(curP.name):'produk ini'} ke produk lain</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
    <label class="field"><span>Pilih produk tujuan</span><select class="input" id="bomDupTarget">${opts}</select></label>
    <div class="hint">Semua bahan baku, takaran, satuan, susut %, dan biaya overhead akan disalin ke produk tujuan lalu langsung dibuka di Studio Resep.</div>
    <div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button><button class="btn btn-primary" data-action="recipe-dup-apply">Duplikat &amp; Buka</button></div>`);
}
function applyRecipeDup(){
  const d=recipeDraft;if(!d)return;
  try{readRecipeDraft()}catch(e){toast('Pastikan semua takaran valid sebelum menduplikat.');return}
  const targetPid=fieldVal('bomDupTarget');
  const tp=productById(targetPid);
  if(!tp){toast('Produk tujuan tidak ditemukan.');return}
  const clonedItems=d.items.filter(it=>String(it.sub||'')!==String(targetPid)).map(it=>Object.assign({},it));
  closeModal();
  recipeStudioPid=String(targetPid);
  recipeStudioVariant=defaultVariantFor(tp);
  recipeDraft={
    pid:String(targetPid),
    variant:recipeStudioVariant,
    sku:String(tp.sku||autoSkuFor(tp.name)),
    variantLabel:recipeStudioVariant||defaultVariantLabel(tp),
    simVariant:'',
    yield:d.yield,
    yieldUnit:d.yieldUnit,
    version:'v1.0',
    active:true,
    overhead:d.overhead,
    notes:d.notes,
    simPrice:null,
    items:clonedItems
  };
  render('recipes',true);
  toast('Komposisi diduplikat ke '+tp.name+(recipeStudioVariant?' ('+recipeStudioVariant+')':'')+' — klik Simpan Resep untuk menyimpan.');
}
function recipeApplySimPrice(){
  const d=recipeDraft;if(!d)return;
  if(!window.canPerm('menu','update')){toast('Role Anda tidak punya izin mengubah harga menu.');return}
  const p=productById(d.pid);if(!p)return;
  const nextP=Math.max(0,Math.round(Number(d.simPrice)||0));
  p.price=nextP;
  store.products=products;
  if(!saveStore()){toast('Gagal menyimpan harga menu.');return}
  d.simPrice=null;
  refreshBomLive();
  toast('Harga jual '+p.name+' diperbarui ke '+money(nextP)+'.');
}
/* Simulasi kebutuhan bahan untuk N porsi (memakai yield batch yang sama
   dengan saat pesanan dibayar — takaran per batch ÷ porsi per batch). */
function recipeSim(){
  const d=recipeDraft;
  const root=document.getElementById('bomStudio')||modalEl;
  if(!d||!root)return;
  try{readRecipeDraft()}catch(e){toast('Semua takaran harus angka lebih dari 0.');return}
  const el=root.querySelector('#bomSimN');
  const n=parseAmount(el?el.value:'');
  if(!isFinite(n)||n<=0){toast('Jumlah porsi harus angka lebih dari 0.');return}
  const y=d.yield>0?d.yield:1;
  const mult=n/y;
  const lines=bomUsage({items:d.items},mult,d.simVariant||'');
  const total=bomCost({items:d.items,overhead:d.overhead},d.simVariant||'')*mult;
  const out=root.querySelector('#bomSimOut');
  if(!out)return;
  if(!lines.length){out.innerHTML='<span class="status cancelled">Belum ada bahan pada resep ini.</span>';return}
  const listHtml=lines.map(u=>{
    const x=invById(u.invId);
    const short=x&&(Number(x.stock)||0)<u.qty;
    const alt=x?convLabel(u.qty,x.unit):'';
    return '<span class="bom-sim-chip'+(short?' is-short':'')+'">'+esc(fmtQty(u.qty)+' '+(x?x.unit:'')+(alt?' '+alt:'')+' · '+(x?x.name:'bahan hilang'))+(short?' (stok kurang)':'')+'</span>';
  }).join('');
  out.innerHTML='<div class="bom-sim-chips">'+listHtml+'</div>'+
    '<div class="bom-sim-tot">Total biaya '+fmtQty(n)+' '+esc((d.yieldUnit||'porsi').toLowerCase())+': <b>'+money(Math.round(total))+'</b> · HPP per '+esc((d.yieldUnit||'porsi').toLowerCase())+': <b>'+money(Math.round(total/n))+'</b></div>';
}
function saveRecipe(){
  const d=recipeDraft;if(!d)return;
  if(!window.canPerm('recipes','update')){toast('Role Anda tidak punya izin mengubah resep.');return}
  try{readRecipeDraft()}catch(e){toast('Semua takaran harus angka lebih dari 0.');return}
  /* SATU RESEP PER VARIAN: kunci simpan = productId|varian, jadi resep
     Cappucino (Small) & (Large) tersimpan terpisah — tidak saling menimpa. */
  const variant=String(d.variant||'');
  const i=store.recipes.findIndex(r=>String(r.productId)===String(d.pid)&&String(r.variant||'')===variant);
  const prev=i>=0?Object.assign({},store.recipes[i],{items:(store.recipes[i].items||[]).slice()}):null;
  const beforeItems=prev?prev.items.slice():[];
  const yieldN=Number(d.yield)>0?Number(d.yield):1;
  const prevYield=recipeYield(prev);
  const itemsChanged=beforeItems.length!==d.items.length||beforeItems.some((b,n)=>{
    const a=d.items[n];
    return !a||String(a.invId||a.sub||'')!==String(b.invId||b.sub||'')||Number(a.qty)!==Number(b.qty)||String(a.v||'')!==String(b.v||'')||Number(a.waste||0)!==Number(b.waste||0);
  });
  const yieldChanged=yieldN!==prevYield;
  const nextVer=(prev&&(itemsChanged||yieldChanged))?bumpRecipeVersion(prev.version||'v1.0'):(d.version||'v1.0');
  const cleanItems=d.items.map(it=>{
    const o={qty:roundQ(it.qty)};
    if(it.sub)o.sub=String(it.sub);else o.invId=String(it.invId||'');
    if(it.u)o.u=String(it.u).slice(0,10);
    if(it.v)o.v=String(it.v).slice(0,30);
    if(Number(it.waste)>0)o.waste=Number(it.waste);
    if(it.kind)o.kind=String(it.kind).slice(0,12);
    return o;
  });
  const rec={
    id:i>=0?store.recipes[i].id:rid('rc'),
    productId:d.pid,
    items:cleanItems,
    version:nextVer,
    active:d.active!==false
  };
  if(variant)rec.variant=variant;
  if(yieldN>1)rec.yield=yieldN;
  if(d.yieldUnit&&d.yieldUnit!=='Porsi')rec.yieldUnit=d.yieldUnit;
  if(d.sku)rec.sku=d.sku;
  if(d.variantLabel)rec.variantLabel=d.variantLabel;
  if(Number(d.overhead)>0)rec.overhead=Math.round(Number(d.overhead));
  if(d.notes)rec.notes=d.notes;

  if(!cleanItems.length){
    if(i>=0)store.recipes.splice(i,1);
    else{toast('Belum ada bahan pada resep — klik + Tambah Bahan Baku terlebih dahulu.');return}
  }else if(i>=0){
    store.recipes[i]=rec;
  }else{
    store.recipes.push(rec);
  }
  /* sinkronkan SKU ke produk bila diubah */
  const prod=productById(d.pid);
  if(prod&&d.sku)prod.sku=d.sku;

  let logged=false;
  if(!cleanItems.length&&i>=0&&prev){
    if(!Array.isArray(store.recipeLog))store.recipeLog=[];
    store.recipeLog.push({id:rid('rl'),productId:d.pid,t:Date.now(),items:beforeItems.slice(),
      yield:prevYield,by:actorName(),note:'Menghapus resep'});
    if(store.recipeLog.length>500)store.recipeLog=store.recipeLog.slice(-500);
    logged=true;
  }else if(cleanItems.length&&(itemsChanged||yieldChanged||!prev)){
    if(!Array.isArray(store.recipeLog))store.recipeLog=[];
    store.recipeLog.push({id:rid('rl'),productId:d.pid,t:Date.now(),items:cleanItems.slice(),
      yield:yieldN,version:nextVer,by:actorName(),
      note:!beforeItems.length?'Membuat resep baru'
        :(itemsChanged?'Mengubah komposisi resep':'Mengubah jumlah porsi per batch')});
    if(store.recipeLog.length>500)store.recipeLog=store.recipeLog.slice(-500);
    logged=true;
  }
  if(!saveStore()){
    if(logged)store.recipeLog.pop();
    if(!cleanItems.length&&i>=0&&prev)store.recipes.splice(i,0,prev);
    else if(prev&&i>=0)store.recipes[i]=prev;
    else if(i<0)store.recipes.pop();
    toast('Gagal menyimpan resep.');return;
  }
  /* simpan selesai → kembali ke daftar resep (perilaku lama: Simpan menutup
     studio; tombol Kembali tetap tersedia untuk batal tanpa menyimpan) */
  recipeStudioPid='';recipeStudioVariant='';recipeDraft=null;
  render('recipes',true);
  const vTag=variant?' varian '+variant:'';
  toast(cleanItems.length?'Resep'+vTag+' tersimpan ('+nextVer+') · '+cleanItems.length+' bahan · HPP & stok aktif.':'Resep'+vTag+' dihapus.');
}

/* ---------- Pemotongan stok otomatis (BOM) saat pesanan dibayar ----------
   Satu-satunya titik pengurangan stok dari penjualan. Hasilnya di-SNAPSHOT ke
   pesanan (`bomLines` + `cogs`) supaya perubahan resep/harga beli berikutnya
   tidak pernah menghitung ulang transaksi lama, dan pembatalan pesanan dapat
   mengembalikan stok dengan angka yang sama. */
function applyBom(order){
  if(!order||order.bomApplied)return false;
  order.bomApplied=true;
  let touched=false,cogs=0;
  const snap=[];
  (order.detail||[]).forEach(d=>{
    const qty=Number(d.qty)||0;
    if(!qty)return;
    const p=d.pid?productById(d.pid):products.find(x=>x.name===d.name);
    if(p){
      /* stok produk ber-resep TIDAK diturunkan manual — ia dihitung ulang dari
         sisa bahan baku, jadi angka p.stock hanya cerminan (lihat productStock) */
      if(!productStockIsAuto(p))p.stock=Math.max(0,(Number(p.stock)||0)-qty);
      p.sold=(Number(p.sold)||0)+qty;
      touched=true;
    }
    const pid=p?p.id:(d.pid||'');
    const r=pid?recipeOfVariant(pid,d.variant||''):null;
    if(!r)return;
    let dcogs=0;   /* COGS baris ini — ikut di-snapshot ke pesanan */
    bomUsage(r,portionsMult(r,qty),d.variant||'').forEach(u=>{
      const x=invById(u.invId);if(!x)return;
      if(u.qty<=0)return;
      /* KEBIJAKAN STOK NEGATIF: pemotongan tidak pernah membuat stok di bawah 0.
         Yang dicatat adalah yang benar-benar terpotong (sebersedia stok), supaya
         before → sesudah di riwayat selalu cocok dan pembatalan pesanan hanya
         mengembalikan jumlah yang memang sempat dipotong. Sisa kebutuhan dicatat
         sebagai catatan pada baris log supaya selisihnya tetap terlacak. */
      const before=Number(x.stock)||0;
      const take=Math.max(0,Math.min(u.qty,before));
      const after=Math.round((before-take)*1e6)/1e6;
      const lack=Math.round((u.qty-take)*1e6)/1e6;
      x.stock=after;
      if(take>0){
        pushStockLog(x.id,-take,'bom',order.id,x.cost,
          {note:lack>0?('Kurang '+fmtQty(lack)+' '+x.unit+' · dipakai sebersedia'):''});
        cogs+=take*(Number(x.cost)||0);
        dcogs+=take*(Number(x.cost)||0);
        const hit=snap.find(s=>String(s.invId)===String(u.invId));
        if(hit)hit.qty+=take;else snap.push({invId:String(u.invId),qty:take});
      }else{
        pushStockLog(x.id,0,'bom',order.id,x.cost,
          {note:'Stok habis · kebutuhan '+fmtQty(lack)+' '+x.unit+' tidak terpenuhi'});
      }
      touched=true;
    });
    const ovCost=(Number(r.overhead)||0)*portionsMult(r,qty);
    if(ovCost>0){cogs+=ovCost;dcogs+=ovCost}
    /* Snapshot per baris: laporan per produk memakai angka transaksi ini,
       bukan resep aktif — perubahan harga/resep berikutnya tidak mengubahnya. */
    d.cogs=Math.round(dcogs*100)/100;
  });
  order.bomLines=snap;
  order.cogs=Math.round(cogs);
  if(touched)saveStore();
  return touched;
}
/* Pengembalian stok tercatat saat pesanan dibatalkan SETELAH sempat dipotong.
   Dijaga `restocked` agar tidak pernah mengembalikan dua kali. */
function restockOrder(o){
  if(!o||o.restocked||!o.bomApplied)return false;
  let touched=false;
  (o.detail||[]).forEach(d=>{
    const qty=Number(d.qty)||0;
    if(!qty)return;
    const p=d.pid?productById(d.pid):products.find(x=>x.name===d.name);
    if(p){
      if(!productStockIsAuto(p))p.stock=(Number(p.stock)||0)+qty;
      p.sold=Math.max(0,(Number(p.sold)||0)-qty);
      touched=true;
    }
  });
  let lines=Array.isArray(o.bomLines)?o.bomLines:null;
  if(!lines){   /* pesanan lama: pakai resep yang berlaku saat ini (yield-aware) */
    lines=[];
    (o.detail||[]).forEach(d=>{
      const qty=Number(d.qty)||0;if(!qty)return;
      const p=d.pid?productById(d.pid):products.find(x=>x.name===d.name);
      const r=p?recipeOfVariant(p.id,d.variant||''):null;
      if(r)bomUsage(r,portionsMult(r,qty),d.variant||'').forEach(u=>lines.push(u));
    });
  }
  lines.forEach(l=>{
    const x=invById(l.invId);if(!x)return;
    const add=Number(l.qty)||0;if(add<=0)return;
    x.stock=Math.round(((Number(x.stock)||0)+add)*1e6)/1e6;
    pushStockLog(x.id,add,'restock',String(o.id)+' batal',x.cost,{note:'Pembatalan pesanan'});
    touched=true;
  });
  o.restocked=true;
  return touched;
}
/* ============================================================
   BLOK F — PENGADAAN (nyata, bukan data contoh)
   Pemasok → Permintaan beli (PR) → Persetujuan → Purchase Order →
   Penerimaan barang (DI SINI stok bertambah; barang ditolak TIDAK
   menambah stok) → Invoice → Pembayaran (utang pemasok).
   Setiap keputusan menyimpan pelaku & waktunya (audit).
   ============================================================ */
const invName=id=>{const x=invById(id);return x?String(x.name):'Bahan'};
const invUnitOf=id=>{const x=invById(id);return x?String(x.unit||''):''};
function nextDocNo(prefix,list){
  let max=0;
  (list||[]).forEach(x=>{const m=/(\d+)\s*$/.exec(String((x&&x.no)||''));if(m)max=Math.max(max,parseInt(m[1],10)||0)});
  return prefix+'-'+new Date().getFullYear()+'-'+String(max+1).padStart(3,'0');
}
const poTotal=po=>(po.items||[]).reduce((n,it)=>n+(Number(it.qty)||0)*(Number(it.price)||0),0);
const poRecvValue=po=>(po.items||[]).reduce((n,it)=>n+(Number(it.recv)||0)*(Number(it.price)||0),0);
const poPaid=po=>(po.payments||[]).reduce((n,p)=>n+(Number(p.amount)||0),0);
const poInvAmount=po=>(po.invoice&&Number(po.invoice.amount)>0)?Number(po.invoice.amount):poTotal(po);
const poDue=po=>Math.max(0,Math.round(poInvAmount(po)-poPaid(po)));
function poState(po){
  const items=po.items||[];
  const total=items.reduce((n,it)=>n+(Number(it.qty)||0),0);
  const done=items.reduce((n,it)=>n+(Number(it.recv)||0)+(Number(it.rej)||0),0);
  if(total>0&&done>=total)return'received';
  if(items.some(it=>(Number(it.recv)||0)>0))return'partial';
  return po.status==='sent'?'sent':'draft';
}
const PO_STATE_BADGE={draft:['preparing','Draft'],sent:['pending','Terkirim ke pemasok'],
  partial:['preparing','Diterima sebagian'],received:['ready','Diterima']};
function poBadge(po){const m=PO_STATE_BADGE[poState(po)]||PO_STATE_BADGE.draft;return `<span class="status ${m[0]}">${m[1]}</span>`}
function poPayBadge(po){
  const paid=poPaid(po),due=poDue(po);
  if(due<=0&&paid>0)return'<span class="status ready">Lunas</span>';
  if(paid>0)return'<span class="status pending">Bayar sebagian</span>';
  return'<span class="status cancelled">Belum bayar</span>';
}
function poRecvText(po){
  const items=po.items||[];
  const q=items.reduce((n,it)=>n+(Number(it.qty)||0),0);
  const r=items.reduce((n,it)=>n+(Number(it.recv)||0),0);
  const j=items.reduce((n,it)=>n+(Number(it.rej)||0),0);
  return fmtQty(r)+'/'+fmtQty(q)+(j?' · tolak '+fmtQty(j):'');
}
const supplierPrice=(invId,supId)=>{
  const s=supId?supplierById(supId):null;
  if(s&&Array.isArray(s.items)){
    const hit=s.items.find(p=>String(p.invId)===String(invId));
    if(hit&&Number(hit.price)>0)return Number(hit.price);
  }
  const x=invById(invId);
  return x?Number(x.cost)||0:0;
};
const PR_BADGE={pending:['pending','Menunggu persetujuan'],approved:['ready','Disetujui'],
  rejected:['cancelled','Ditolak'],converted:['paid','Sudah jadi PO'],draft:['preparing','Draft']};
const prBadge=pr=>{const m=PR_BADGE[pr.status]||PR_BADGE.draft;return `<span class="status ${m[0]}">${m[1]}</span>`};
const prTotal=pr=>(pr.items||[]).reduce((n,it)=>n+(Number(it.qty)||0)*(Number(it.price)||0),0);
let procTab='po';
function procurementPage(){
  const canCreate=window.canPerm('procurement','create');
  const canUpdate=window.canPerm('procurement','update');
  const canApprove=window.canPerm('procurement','approve');
  const byDate=(a,b)=>(String(b.date||'')+String(b.no||b.id||'')).localeCompare(String(a.date||'')+String(a.no||a.id||''));
  const pos=purchaseOrders().slice().sort(byDate);
  const prs=purchaseRequests().slice().sort(byDate);
  const sups=suppliers();
  const month=periodRange('month');
  const monthRecv=pos.reduce((n,po)=>{
    const d=po.receivedAt?dayKeyOf(po.receivedAt):String(po.date||'');
    return inPeriod(d,month.from,month.to)?n+poRecvValue(po):n;
  },0);
  const due=pos.reduce((n,po)=>n+poDue(po),0);
  const active=pos.filter(po=>poState(po)!=='received').length;
  const low=invLow();
  const tabs=[['po','Purchase order',pos.length],['pr','Permintaan beli (PR)',prs.length],['supplier','Pemasok &amp; harga',sups.length]];
  const tabHtml=tabs.map(t=>`<button class="filter-chip${procTab===t[0]?' selected':''}" data-action="proc-tab:${t[0]}">${t[1]} <b>${t[2]}</b></button>`).join('');
  const actions=(canCreate?'<button class="btn" data-action="pr-new">＋ Permintaan (PR)</button><button class="btn" data-action="po-new">＋ Purchase order</button>':'')+
    (low.length&&canCreate?'<button class="btn btn-primary" data-action="po-quick">⚡ PO dari bahan menipis</button>':'');

  const poRows=pos.length?pos.map(po=>`<tr>
    <td><b>${esc(po.no||po.id)}</b><span class="subcell">${esc(po.supplierName||'Tanpa pemasok')}${po.prId?' · dari PR':''}</span></td>
    <td>${fmtDate(po.date||dayKeyOf(po.createdAt||Date.now()))}<span class="subcell">${(po.items||[]).length} barang</span></td>
    <td>${poRecvText(po)}</td>
    <td style="text-align:right">${money(poTotal(po))}<span class="subcell">diterima ${money(poRecvValue(po))}</span></td>
    <td style="text-align:right">${money(poPaid(po))}<span class="subcell">sisa ${money(poDue(po))}</span></td>
    <td>${poBadge(po)}</td><td>${poPayBadge(po)}</td>
    <td style="text-align:right;white-space:nowrap">
      <button class="link-btn" data-action="po-open:${esc(String(po.id))}">Detail</button>${' '}
      ${poState(po)==='draft'&&canApprove?`<button class="link-btn" data-action="po-send:${esc(String(po.id))}">Setujui &amp; kirim</button>`:''}
      ${poDue(po)>0&&canUpdate?`<button class="link-btn" data-action="po-pay:${esc(String(po.id))}">Bayar</button>`:''}
    </td></tr>`).join('')
    :'<tr><td colspan="8" class="empty-state">Belum ada purchase order. Buat dari bahan menipis atau mulai dari permintaan beli (PR) — stok baru bertambah setelah barang diterima.</td></tr>';

  const prRows=prs.length?prs.map(pr=>`<tr>
    <td><b>${esc(pr.no||pr.id)}</b><span class="subcell">${esc(pr.note||'Tanpa catatan')}</span></td>
    <td>${fmtDate(pr.date||dayKeyOf(pr.createdAt||Date.now()))}</td>
    <td>${esc(pr.by||'—')}</td>
    <td>${(pr.items||[]).length} barang<span class="subcell">${(pr.items||[]).map(it=>esc(invName(it.invId))).join(' · ').slice(0,60)}</span></td>
    <td style="text-align:right">${money(prTotal(pr))}</td>
    <td>${prBadge(pr)}${pr.approver?`<span class="subcell">${esc(pr.approver)} · ${pr.decidedAt?new Date(pr.decidedAt).toLocaleString('id-ID',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):''}</span>`:''}</td>
    <td style="text-align:right;white-space:nowrap">
      ${pr.status==='pending'&&canApprove?`<button class="link-btn" data-action="pr-approve:${esc(String(pr.id))}">Setujui</button> <button class="link-btn danger-link" data-action="pr-reject:${esc(String(pr.id))}">Tolak</button>`:''}
      ${pr.status==='approved'&&canCreate?`<button class="link-btn" data-action="pr-po:${esc(String(pr.id))}">Buat PO →</button>`:''}
      ${pr.status==='converted'?`<button class="link-btn" data-action="po-open:${esc(String(pr.poId||''))}">Lihat PO</button>`:'—'}
    </td></tr>`).join('')
    :'<tr><td colspan="7" class="empty-state">Belum ada permintaan beli. Ajukan PR untuk bahan yang menipis, lalu tunggu persetujuan sebelum jadi purchase order.</td></tr>';

  const supRows=sups.length?sups.map(s=>{
    const nPos=pos.filter(po=>String(po.supplierId)===String(s.id)).length;
    const nItems=(s.items||[]).length;
    const acts=[];
    if(canUpdate)acts.push(`<button class="link-btn" data-action="sup-edit:${esc(String(s.id))}">Ubah</button>`);
    if(canUpdate)acts.push(`<button class="link-btn" data-action="sup-order:${esc(String(s.id))}">Buat PO</button>`);
    if(window.canPerm('procurement','delete'))acts.push(`<button class="link-btn danger-link" data-action="sup-del:${esc(String(s.id))}">Hapus</button>`);
    return `<tr><td><b>${esc(s.name)}</b><span class="subcell">${esc(s.contact||'—')}</span></td>
      <td>${esc(s.phone||'—')}</td><td>${esc(s.address||'—')}</td>
      <td>${nItems} bahan<span class="subcell">harga tercatat</span></td>
      <td>${nPos} PO</td>
      <td style="text-align:right;white-space:nowrap">${acts.join(' · ')||'—'}</td></tr>`;
  }).join('')
    :'<tr><td colspan="6" class="empty-state">Belum ada pemasok. Tambahkan pemasok beserta daftar harganya supaya harga beli terisi otomatis saat membuat PO.</td></tr>';

  let panel='';
  if(procTab==='po'){
    panel=`<div class="panel"><div class="panel-head"><div><div class="panel-title">Purchase order</div>
      <div class="panel-caption">Stok hanya bertambah saat barang diterima — bukan saat PO dibuat</div></div>
      <div class="hint-inline">${active} PO belum selesai · ${money(due)} belum dibayar</div></div>
      <div class="table-wrap"><table><thead><tr><th>No. PO</th><th>Tanggal</th><th>Diterima</th><th style="text-align:right">Total</th><th style="text-align:right">Terbayar</th><th>Status kirim</th><th>Pembayaran</th><th style="text-align:right">Aksi</th></tr></thead>
      <tbody>${poRows}</tbody></table></div>
      <div class="hint">Alur: <b>draft → disetujui &amp; dikirim → diterima (sebagian) → invoice → dibayar</b>. Penerimaan sebagian diperbolehkan; barang rusak dicatat sebagai penolakan dan tidak menambah stok.</div></div>`;
  }else if(procTab==='pr'){
    panel=`<div class="panel"><div class="panel-head"><div><div class="panel-title">Permintaan beli (PR)</div>
      <div class="panel-caption">Diajukan staf → disetujui manajer → diubah menjadi purchase order</div></div></div>
      <div class="table-wrap"><table><thead><tr><th>No. PR</th><th>Tanggal</th><th>Pemohon</th><th>Barang</th><th style="text-align:right">Estimasi</th><th>Status &amp; keputusan</th><th style="text-align:right">Aksi</th></tr></thead>
      <tbody>${prRows}</tbody></table></div>
      <div class="hint">PR belum mengubah stok maupun utang — hanya dicatat sebagai rencana pembelian.</div></div>`;
  }else{
    panel=`<div class="panel"><div class="panel-head"><div><div class="panel-title">Pemasok &amp; daftar harga</div>
      <div class="panel-caption">Harga pemasok dipakai mengisi harga beli otomatis saat membuat PO</div></div>
      ${canCreate?'<button class="btn btn-primary" data-action="sup-new">＋ Tambah pemasok</button>':''}</div>
      <div class="table-wrap"><table><thead><tr><th>Pemasok</th><th>Telepon</th><th>Alamat</th><th>Daftar harga</th><th>Riwayat</th><th style="text-align:right">Aksi</th></tr></thead>
      <tbody>${supRows}</tbody></table></div>
      <div class="hint">Harga pemasok yang tercatat menjadi acuan HPP — saat harga beli berubah, seluruh resep per porsi ikut diperbarui otomatis (transaksi lama tetap memakai snapshot-nya).</div></div>`;
  }

  return `${heading('Pengadaan bahan baku','Permintaan beli, purchase order, penerimaan barang, dan pembayaran pemasok — semuanya terhubung ke persediaan & keuangan.',actions)}
  <div class="stats-grid">
    ${stat('PO belum selesai',active+' pesanan',money(due)+' belum dibayar','⇄',active?'menunggu penerimaan':'semua selesai')}
    ${stat('Barang diterima',money(monthRecv),month.label,'✓',(poRecvValueTotal(pos))+' nilai sepanjang waktu')}
    ${stat('Utang pemasok',money(due),pos.filter(p=>poDue(p)>0).length+' PO belum lunas','◈',due?'segera dibayar':'tidak ada utang')}
    ${stat('Pemasok aktif',sups.length+' pemasok',suppliersPriceCount()+' harga tercatat','♙',low.length?low.length+' bahan menipis':'stok aman')}
  </div>
  <div class="panel" style="margin-bottom:14px"><div class="panel-head" style="padding-bottom:0"><div class="filter-row">${tabHtml}</div></div></div>
  ${panel}`;
}
const poRecvValueTotal=pos=>pos.reduce((n,po)=>n+poRecvValue(po),0);
const suppliersPriceCount=()=>suppliers().reduce((n,s)=>n+((s.items||[]).length),0);

/* ---------- Modal umum: baris barang untuk PR / PO ---------- */
let docDraft=null;
function docRowHtml(it,i){
  const opts=store.inventory.map(x=>`<option value="${esc(String(x.id))}"${String(it.invId)===String(x.id)?' selected':''}>${esc(x.name)} (${esc(x.unit)} · sisa ${fmtQty(x.stock)})</option>`).join('');
  return `<div class="bom-row bom-row-v">
    <select class="input input-sm" data-doc-inv="${i}" aria-label="Bahan">${'<option value="">Pilih bahan…</option>'+opts}</select>
    <input class="input input-sm" data-doc-qty="${i}" inputmode="decimal" placeholder="jumlah" value="${esc(it.qty==null?'':it.qty)}" aria-label="Jumlah">
    <span class="bom-unit">${esc(invUnitOf(it.invId))}</span>
    <input class="input input-sm" data-doc-price="${i}" inputmode="numeric" placeholder="harga/beli" value="${esc(it.price==null?'':it.price)}" aria-label="Harga satuan">
    <span class="bom-cost">${money((Number(it.qty)||0)*(Number(it.price)||0))}</span>
    <button class="link-btn danger-link" data-action="doc-line-del:${i}">Hapus</button></div>`;
}
function docModalHtml(){
  const d=docDraft||{kind:'po',items:[]};
  const isPr=d.kind==='pr';
  const rows=d.items.length?d.items.map((it,i)=>docRowHtml(it,i)).join('')
    :'<div class="empty-state">Belum ada barang — klik "＋ Tambah baris" lalu pilih bahan.</div>';
  const supOpts=suppliers().map(s=>`<option value="${esc(String(s.id))}"${String(d.supplierId)===String(s.id)?' selected':''}>${esc(s.name)}</option>`).join('');
  const total=d.items.reduce((n,it)=>n+(Number(it.qty)||0)*(Number(it.price)||0),0);
  return `<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">⇄</span><div><b>${isPr?'Permintaan beli (PR)':'Purchase order baru'}</b>
    <small>${isPr?'Rencana pembelian — belum mengubah stok':'Stok bertambah hanya saat barang diterima'}</small></div>
    <button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
  ${isPr?'':`<label class="field"><span>Pemasok (opsional)</span><select class="input" id="docSupplier"><option value="">— pilih pemasok —</option>${supOpts}</select></label>`}
  <div class="bom-list">${rows}</div>
  <div class="btn-row"><button class="btn" data-action="doc-line-add">＋ Tambah baris</button></div>
  <label class="field"><span>Catatan</span><input class="input" id="docNote" maxlength="120" placeholder="Contoh: pengiriman mingguan" value="${esc(d.note||'')}"></label>
  <div class="bom-total"><span>Estimasi total</span><b>${money(total)}</b></div>
  <div class="hint">${isPr?'Setelah disetujui, PR diubah menjadi purchase order lewat tombol <b>Buat PO</b>.':'Nomor PO dibuat otomatis. Harga satuan mengikuti daftar harga pemasok bila tersedia.'}</div>
  <div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button>
  <button class="btn btn-primary" data-action="doc-save">${isPr?'Ajukan PR':'Simpan sebagai draft PO'}</button></div>`;
}
function readDocDraft(){
  const d=docDraft;if(!d||!modalEl)return;
  const sup=modalEl.querySelector('#docSupplier');
  if(sup)d.supplierId=sup.value;
  const note=modalEl.querySelector('#docNote');
  if(note)d.note=note.value;
  const invSel=modalEl.querySelectorAll('[data-doc-inv]');
  const qtyIn=modalEl.querySelectorAll('[data-doc-qty]');
  const priceIn=modalEl.querySelectorAll('[data-doc-price]');
  d.items.forEach((it,i)=>{
    if(invSel[i])it.invId=invSel[i].value;
    if(qtyIn[i])it.qty=qtyIn[i].value;
    if(priceIn[i])it.price=priceIn[i].value;
  });
}
function openDocNew(kind,prefill,supplierId){
  if(!window.canPerm('procurement','create')){toast('Role Anda tidak punya izin membuat '+(kind==='pr'?'permintaan beli':'purchase order')+'.');return}
  docDraft={kind:kind,supplierId:supplierId||'',note:'',
    items:(prefill&&prefill.length?prefill:[{invId:'',qty:'',price:''}]).map(x=>({invId:String(x.invId||''),qty:x.qty==null?'':x.qty,price:x.price==null?'':x.price}))};
  openModal(docModalHtml());
}
function docInvChanged(el){
  if(!docDraft||!modalEl)return;
  readDocDraft();
  const i=parseInt(el.getAttribute('data-doc-inv'),10);
  const it=docDraft.items[i];
  if(!it||!it.invId)return;
  const price=supplierPrice(it.invId,docDraft.supplierId);
  it.price=String(price);
  const pin=modalEl.querySelector('[data-doc-price="'+i+'"]');
  if(pin)pin.value=String(price);
  const u=modalEl.querySelectorAll('[data-doc-inv]')[i];
  const unitSpans=modalEl.querySelectorAll('.bom-row .bom-unit');
  if(unitSpans[i])unitSpans[i].textContent=invUnitOf(it.invId);
}
function docLineAdd(){
  if(!docDraft)return;
  readDocDraft();
  docDraft.items.push({invId:'',qty:'',price:''});
  const m=modalEl&&modalEl.querySelector('.modal');if(m)m.innerHTML=docModalHtml();
}
function docLineDel(i){
  if(!docDraft)return;
  readDocDraft();
  docDraft.items.splice(Number(i)||0,1);
  if(!docDraft.items.length)docDraft.items.push({invId:'',qty:'',price:''});
  const m=modalEl&&modalEl.querySelector('.modal');if(m)m.innerHTML=docModalHtml();
}
function docSave(){
  const d=docDraft;if(!d)return;
  if(!window.canPerm('procurement','create')){toast('Role Anda tidak punya izin membuat dokumen pembelian.');return}
  readDocDraft();
  const items=[];
  for(const it of d.items){
    if(!it.invId)continue;
    const qty=Number(String(it.qty||'').replace(/\./g,'').replace(',','.'));
    const price=Number(String(it.price||'').replace(/\./g,'').replace(',','.'));
    if(!isFinite(qty)||qty<=0){toast('Semua jumlah barang harus angka lebih dari 0.');return}
    if(!isFinite(price)||price<=0){toast('Harga satuan harus angka lebih dari 0 untuk bahan '+invName(it.invId)+'.');return}
    const x=invById(it.invId);
    if(!x){toast('Bahan tidak ditemukan.');return}
    items.push({invId:String(it.invId),name:String(x.name).slice(0,60),unit:String(x.unit||'').slice(0,10),
      qty:qty,price:Math.round(price),recv:0,rej:0});
  }
  if(!items.length){toast('Tambahkan minimal satu barang.');return}
  if(d.kind==='pr'){
    const pr={id:rid('pr'),no:nextDocNo('PR',purchaseRequests()),date:dayKey(),createdAt:Date.now(),
      status:'pending',items:items,note:String(d.note||'').slice(0,200),by:actorName()};
    store.purchaseRequests=store.purchaseRequests||[];
    store.purchaseRequests.push(pr);
    if(!saveStore()){store.purchaseRequests.pop();toast('Gagal menyimpan permintaan beli.');return}
    docDraft=null;closeModal();procTab='pr';render('procurement',true);
    toast('PR '+pr.no+' diajukan · menunggu persetujuan.');
  }else{
    const sup=d.supplierId?supplierById(d.supplierId):null;
    const po={id:rid('po'),no:nextDocNo('PO',purchaseOrders()),date:dayKey(),createdAt:Date.now(),
      status:'draft',supplierId:sup?String(sup.id):'',supplierName:sup?String(sup.name).slice(0,60):'',
      items:items,total:items.reduce((n,it)=>n+it.qty*it.price,0),
      payments:[],createdBy:actorName(),note:String(d.note||'').slice(0,120)};
    store.purchaseOrders=store.purchaseOrders||[];
    store.purchaseOrders.push(po);
    if(!saveStore()){store.purchaseOrders.pop();toast('Gagal menyimpan purchase order.');return}
    docDraft=null;closeModal();procTab='po';render('procurement',true);
    toast('PO '+po.no+' dibuat sebagai draft — stok belum berubah.');
  }
}
function openPoQuick(){
  if(!window.canPerm('procurement','create')){toast('Role Anda tidak punya izin membuat purchase order.');return}
  const low=invLow();
  if(!low.length){toast('Tidak ada bahan menipis.');return}
  openDocNew('po',low.map(x=>{
    const need=Math.max(0,(Number(x.min)||0)*2-(Number(x.stock)||0))||(Number(x.min)||1);
    return{invId:x.id,qty:Math.round(need*1000)/1000,price:supplierPrice(x.id,'')};
  }));
}
/* Angka dari input: koma = desimal, titik = pemisah ribuan bila polanya jelas */
function parseAmount(raw){
  let s=String(raw==null?'':raw).trim();
  if(!s)return 0;
  if(s.indexOf(',')>=0)s=s.replace(/\./g,'').replace(',','.');
  else if(/^\d{1,3}(\.\d{3})+$/.test(s))s=s.replace(/\./g,'');
  const n=Number(s);
  return isFinite(n)?n:NaN;
}
function parseQtyEl(el){
  const n=parseAmount(el&&el.value);
  if(isNaN(n))return null;
  if(n<0)return null;
  return Math.round(n*1000)/1000;
}
/* ---------- Detail PO: penerimaan (SATU-SATUNYA titik stok naik), invoice, bayar ---------- */
function poDetailHtml(po){
  const canRecv=window.canPerm('procurement','update');
  const canApprove=window.canPerm('procurement','approve');
  const st=poState(po);
  const rows=(po.items||[]).map((it,i)=>{
    const done=(Number(it.recv)||0)+(Number(it.rej)||0);
    const open=Math.max(0,(Number(it.qty)||0)-done);
    const rejList=(it.rejects||[]).length?`<span class="subcell">ditolak: ${(it.rejects||[]).map(r=>fmtQty(r.qty)+' — '+esc(r.reason||'')).join(' · ')}</span>`:'';
    return `<tr>
      <td><b>${esc(it.name||invName(it.invId))}</b><span class="subcell">${money(Number(it.price)||0)} / ${esc(it.unit||invUnitOf(it.invId))}</span>${rejList}</td>
      <td>${fmtQty(it.qty)}</td><td>${fmtQty(it.recv||0)}</td><td>${fmtQty(it.rej||0)}</td>
      <td><input class="input input-sm" data-recv="${i}" inputmode="decimal" placeholder="0" ${canRecv&&st!=='draft'&&open>0?'':'disabled'} aria-label="Jumlah diterima"></td>
      <td><input class="input input-sm" data-rej="${i}" inputmode="decimal" placeholder="0" ${canRecv&&st!=='draft'&&open>0?'':'disabled'} aria-label="Jumlah ditolak"></td>
      <td style="text-align:right">${money((Number(it.qty)||0)*(Number(it.price)||0))}</td></tr>`;
  }).join('');
  const pays=(po.payments||[]).length
    ?(po.payments||[]).map(p=>`<tr><td>${p.t?new Date(p.t).toLocaleString('id-ID',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'—'}</td>
        <td>${esc(p.method||'Tunai')}</td><td>${esc(p.by||'—')}</td><td style="text-align:right">${money(p.amount)}</td></tr>`).join('')
    :'<tr><td colspan="4" class="empty-state">Belum ada pembayaran.</td></tr>';
  const supOpts=suppliers().map(s=>`<option value="${esc(String(s.id))}"${String(po.supplierId)===String(s.id)?' selected':''}>${esc(s.name)}</option>`).join('');
  const inv=po.invoice||{};
  return `<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">⇄</span>
    <div><b>${esc(po.no||po.id)}</b><small>${fmtDate(po.date||dayKeyOf(po.createdAt||Date.now()))} · ${esc(po.supplierName||'Tanpa pemasok')}</small></div>
    <button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
  <div class="bom-total" style="margin-bottom:10px"><span>Status</span><b>${poBadge(po)} ${poPayBadge(po)}</b></div>
  <label class="field"><span>Pemasok</span><select class="input" id="poSupplier" ${st==='draft'&&canRecv?'':'disabled'}><option value="">— pilih pemasok —</option>${supOpts}</select></label>
  <div class="table-wrap"><table><thead><tr><th>Barang</th><th>Dipesan</th><th>Diterima</th><th>Ditolak</th><th>+ Terima</th><th>+ Tolak</th><th style="text-align:right">Subtotal</th></tr></thead><tbody>${rows}</tbody></table></div>
  <label class="field"><span>Alasan penolakan (untuk kolom "+ Tolak")</span><input class="input" id="poRejReason" maxlength="80" placeholder="Contoh: kemasan rusak / tidak sesuai spesifikasi"></label>
  <div class="btn-row">
    ${st==='draft'&&canApprove?`<button class="btn btn-primary" data-action="po-send:${esc(String(po.id))}">✔ Setujui &amp; kirim PO</button>`:''}
    ${st!=='draft'&&canRecv?`<button class="btn btn-primary" data-action="po-recv:${esc(String(po.id))}">↓ Simpan penerimaan</button>`:''}
  </div>
  <div class="hint">Barang yang diterima <b>langsung menambah stok</b> &amp; tercatat ke log stok dengan rujukan nomor PO; harga beli bahan ikut diperbarui. Barang ditolak <b>tidak menambah stok</b>.</div>
  <div class="field-row">
    <label class="field"><span>Nomor invoice</span><input class="input" id="poInvNo" maxlength="40" value="${esc(inv.no||'')}" placeholder="INV-0912"></label>
    <label class="field"><span>Tanggal invoice</span><input class="input" type="date" id="poInvDate" value="${esc(inv.date||'')}"></label>
    <label class="field"><span>Nilai invoice</span><input class="input" id="poInvAmount" inputmode="numeric" value="${inv.amount!=null?inv.amount:''}" placeholder="${Math.round(poTotal(po))}"></label>
  </div>
  <div class="btn-row"><button class="btn" data-action="po-invoice:${esc(String(po.id))}" ${canRecv?'':'disabled'}>Simpan invoice</button></div>
  <div class="bom-total"><span>Total PO · terbayar · sisa utang</span><b>${money(poTotal(po))} · ${money(poPaid(po))} · ${money(poDue(po))}</b></div>
  <div class="table-wrap"><table class="ledger"><thead><tr><th>Waktu</th><th>Metode</th><th>Pelaku</th><th style="text-align:right">Nilai</th></tr></thead><tbody>${pays}</tbody></table></div>
  <div class="field-row">
    <label class="field"><span>Bayar (Rp)</span><input class="input" id="poPayAmount" inputmode="numeric" placeholder="0" ${poDue(po)>0&&canRecv?'':'disabled'}></label>
    <label class="field"><span>Metode</span><select class="input" id="poPayMethod" ${poDue(po)>0&&canRecv?'':'disabled'}><option>Tunai</option><option>Transfer bank</option><option>QRIS</option><option>Lainnya</option></select></label>
  </div>
  <div class="btn-row"><button class="btn" data-action="po-pay:${esc(String(po.id))}" ${poDue(po)>0&&canRecv?'':'disabled'}>＋ Catat pembayaran</button></div>
  <div class="hint">Pembayaran mengurangi <b>utang usaha (2100)</b> dan <b>kas/bank</b> lewat jurnal otomatis — bukan beban baru, sehingga HPP tidak terhitung dua kali.</div>
  <div class="hint">Dibuat oleh <b>${esc(po.createdBy||'—')}</b> · disetujui <b>${esc(po.approvedBy||'—')}</b> · diterima <b>${esc(po.receivedBy||'—')}</b></div>
  <div class="modal-actions"><button class="btn" data-action="close-modal">Tutup</button></div>`;
}
function showPo(po){modalCtx=String(po.id);openModal(poDetailHtml(po))}
function openPo(id){
  const po=poById(id);
  if(!po){toast('Purchase order tidak ditemukan.');return}
  showPo(po);
}
function poSend(id){
  if(!window.canPerm('procurement','approve')){toast('Role Anda tidak punya izin menyetujui purchase order.');return}
  const po=poById(id);if(!po){toast('PO tidak ditemukan.');return}
  if(po.status==='sent'){toast('PO sudah terkirim ke pemasok.');return}
  const bak={status:po.status,approvedBy:po.approvedBy,approvedAt:po.approvedAt,createdBy:po.createdBy,date:po.date};
  po.status='sent';po.approvedBy=actorName();po.approvedAt=Date.now();
  if(!po.createdBy)po.createdBy=actorName();
  if(!po.date)po.date=dayKey();
  if(!saveStore()){Object.assign(po,bak);toast('Gagal menyimpan persetujuan.');return}
  showPo(po);
  toast('PO '+po.no+' disetujui & dikirim ke pemasok · stok belum berubah.');
}
function poRecvSave(id){
  const po=poById(id);if(!po){toast('PO tidak ditemukan.');return}
  if(!window.canPerm('procurement','update')){toast('Role Anda tidak punya izin menerima barang.');return}
  if(poState(po)==='draft'){toast('PO masih draft — setujui & kirim dulu sebelum menerima barang.');return}
  if(!modalEl)return;
  const reason=(fieldVal('poRejReason')||'Tidak sesuai / rusak').slice(0,80);
  const recvEls=modalEl.querySelectorAll('[data-recv]');
  const rejEls=modalEl.querySelectorAll('[data-rej]');
  const plan=[];let bad='';
  for(let i=0;i<recvEls.length;i++){
    const it=po.items[i];if(!it)continue;
    const r=parseQtyEl(recvEls[i]),j=parseQtyEl(rejEls[i]);
    if(r===null||j===null){bad=it.name||'barang';break}
    if(r+j<=0)continue;
    const already=(Number(it.recv)||0)+(Number(it.rej)||0);
    if(already+r+j>(Number(it.qty)||0)+1e-6){bad=(it.name||'barang')+' (melebihi jumlah dipesan)';break}
    plan.push({it:it,r:r,j:j});
  }
  if(bad){toast('Jumlah penerimaan tidak valid untuk '+bad+'.');return}
  if(!plan.length){toast('Isi jumlah diterima atau ditolak terlebih dahulu.');return}
  const invBak=store.inventory.map(x=>({x:x,stock:x.stock,cost:x.cost}));
  const logLen=(store.stockLog||[]).length;
  const poBak=po.items.map(it=>({it:it,recv:it.recv,rej:it.rej,rejects:Array.isArray(it.rejects)?it.rejects.slice():null}));
  const metaBak={status:po.status,receivedAt:po.receivedAt,receivedBy:po.receivedBy};
  let masuk=0,tolak=0;
  plan.forEach(p=>{
    p.it.recv=Math.round(((Number(p.it.recv)||0)+p.r)*1000)/1000;
    if(p.j>0){
      p.it.rej=Math.round(((Number(p.it.rej)||0)+p.j)*1000)/1000;
      if(!Array.isArray(p.it.rejects))p.it.rejects=[];
      p.it.rejects.push({qty:p.j,reason:reason,t:Date.now()});
      tolak+=p.j;
    }
    if(p.r>0){
      const x=invById(p.it.invId);
      if(x){
        x.stock=Math.round(((Number(x.stock)||0)+p.r)*1000)/1000;
        if(Number(p.it.price)>0)x.cost=Number(p.it.price);
        pushStockLog(x.id,p.r,'purchase',String(po.no||po.id),x.cost,{note:'Penerimaan PO',by:actorName()});
        masuk++;
      }
    }
  });
  if(!saveStore()){
    invBak.forEach(b=>{b.x.stock=b.stock;b.x.cost=b.cost});
    if(Array.isArray(store.stockLog))store.stockLog.length=Math.min(logLen,store.stockLog.length);
    poBak.forEach(b=>{b.it.recv=b.recv;b.it.rej=b.rej;if(b.rejects)b.it.rejects=b.rejects;else delete b.it.rejects});
    Object.assign(po,metaBak);
    toast('Gagal menyimpan penerimaan.');return;
  }
  if(!po.receivedAt)po.receivedAt=Date.now();
  po.receivedBy=actorName();
  saveStore();
  showPo(po);
  render(currentPage,true);
  toast('Penerimaan tersimpan · '+masuk+' bahan masuk stok'+(tolak?' · '+fmtQty(tolak)+' ditolak (stok tidak bertambah)':'')+'.');
}
function poInvoiceSave(id){
  const po=poById(id);if(!po){toast('PO tidak ditemukan.');return}
  if(!window.canPerm('procurement','update')){toast('Role Anda tidak punya izin mengubah invoice.');return}
  const no=fieldVal('poInvNo').slice(0,40);
  const date=fieldVal('poInvDate');
  const amt=parseAmount(fieldVal('poInvAmount'));
  if(date&&!/^\d{4}-\d{2}-\d{2}$/.test(date)){toast('Tanggal invoice tidak valid.');return}
  if(isNaN(amt)||amt<=0){toast('Nilai invoice harus angka lebih dari 0.');return}
  const bak=po.invoice?Object.assign({},po.invoice):null;
  po.invoice={no:no,date:date||dayKey(),amount:Math.round(amt)};
  if(!saveStore()){if(bak)po.invoice=bak;else delete po.invoice;toast('Gagal menyimpan invoice.');return}
  showPo(po);
  render(currentPage,true);
  toast('Invoice tersimpan · sisa utang '+money(poDue(po))+'.');
}
function poPaySave(id){
  const po=poById(id);if(!po){toast('PO tidak ditemukan.');return}
  if(!window.canPerm('procurement','update')){toast('Role Anda tidak punya izin mencatat pembayaran.');return}
  /* Dipanggil dari halaman Keuangan (tombol "Bayar →") tanpa modal detail PO:
     buka dulu detail PO-nya supaya field pembayaran tersedia — jangan gagal diam-diam. */
  if(!document.getElementById('poPayAmount')){
    showPo(po);
    const el=document.getElementById('poPayAmount');if(el)el.focus();
    toast('Isi nilai pembayaran pada detail PO '+String(po.no||po.id)+'.');
    return;
  }
  const amt=parseAmount(fieldVal('poPayAmount'));
  const method=fieldVal('poPayMethod')||'Tunai';
  if(isNaN(amt)||amt<=0){toast('Nilai pembayaran harus angka lebih dari 0.');return}
  const due=poDue(po);
  if(due<=0){toast('PO ini sudah lunas.');return}
  if(amt>due+1){toast('Melebihi sisa utang ('+money(due)+').');return}
  po.payments=po.payments||[];
  po.payments.push({amount:Math.round(amt),method:String(method).slice(0,24),by:actorName(),t:Date.now()});
  if(!saveStore()){po.payments.pop();toast('Gagal menyimpan pembayaran.');return}
  showPo(po);
  render(currentPage,true);
  toast('Pembayaran '+money(amt)+' tercatat · sisa utang '+money(poDue(po))+' (utang & kas ikut berkurang).');
}
/* ---------- Permintaan beli: pengajuan, persetujuan, jadi PO ---------- */
function prDecide(id,ok){
  if(!window.canPerm('procurement','approve')){toast('Role Anda tidak punya izin memutuskan permintaan beli.');return}
  const pr=prById(id);if(!pr){toast('Permintaan tidak ditemukan.');return}
  if(pr.status!=='pending'){toast('PR sudah pernah diputuskan.');return}
  const bak={status:pr.status,approver:pr.approver,decidedAt:pr.decidedAt};
  pr.status=ok?'approved':'rejected';pr.approver=actorName();pr.decidedAt=Date.now();
  if(!saveStore()){Object.assign(pr,bak);toast('Gagal menyimpan keputusan.');return}
  render('procurement',true);
  toast(ok?'PR '+pr.no+' disetujui — ubah menjadi PO lewat tombol "Buat PO".':'PR '+pr.no+' ditolak oleh '+pr.approver+'.');
}
function prToPo(id){
  if(!window.canPerm('procurement','create')){toast('Role Anda tidak punya izin membuat purchase order.');return}
  const pr=prById(id);if(!pr){toast('Permintaan tidak ditemukan.');return}
  if(pr.status!=='approved'){toast('Hanya PR yang sudah disetujui yang bisa diubah menjadi PO.');return}
  const items=pr.items.map(it=>{
    const x=invById(it.invId);
    return{invId:String(it.invId),name:x?String(x.name).slice(0,60):'Bahan',unit:x?String(x.unit||'').slice(0,10):'',
      qty:Number(it.qty)||0,price:Math.round(Number(it.price)||0),recv:0,rej:0};
  }).filter(it=>it.qty>0);
  if(!items.length){toast('PR tidak memiliki barang valid.');return}
  const po={id:rid('po'),no:nextDocNo('PO',purchaseOrders()),date:dayKey(),createdAt:Date.now(),
    status:'draft',supplierId:'',supplierName:'',prId:String(pr.id),items:items,
    total:items.reduce((n,it)=>n+it.qty*it.price,0),payments:[],createdBy:actorName(),
    approvedBy:'',note:'Dibuat dari PR '+String(pr.no||pr.id)};
  const bakPr={status:pr.status,poId:pr.poId};
  if(!Array.isArray(store.purchaseOrders))store.purchaseOrders=[];
  store.purchaseOrders.push(po);
  pr.status='converted';pr.poId=po.id;
  if(!saveStore()){
    store.purchaseOrders.pop();
    Object.assign(pr,bakPr);
    toast('Gagal membuat purchase order.');return;
  }
  procTab='po';closeModal();render('procurement',true);
  toast('PO '+po.no+' dibuat dari PR '+pr.no+' — masih draft, stok belum berubah.');
}
/* ---------- Pemasok & daftar harga ---------- */
let supDraft=null;
function supModalHtml(){
  const d=supDraft||{items:[]};
  const isNew=!d.id;
  const rows=d.items.length?d.items.map((it,i)=>{
    const opts=store.inventory.map(x=>`<option value="${esc(String(x.id))}"${String(it.invId)===String(x.id)?' selected':''}>${esc(x.name)} (${esc(x.unit)})</option>`).join('');
    return `<div class="bom-row bom-row-v">
      <select class="input input-sm" data-sup-inv="${i}" aria-label="Bahan">${'<option value="">Pilih bahan…</option>'+opts}</select>
      <input class="input input-sm" data-sup-price="${i}" inputmode="numeric" placeholder="harga" value="${esc(it.price==null?'':it.price)}" aria-label="Harga">
      <span class="bom-unit">${esc(invUnitOf(it.invId))}</span>
      <span class="bom-cost">${money(Number(it.price)||0)}</span>
      <span></span>
      <button class="link-btn danger-link" data-action="sup-line-del:${i}">Hapus</button></div>`;
  }).join(''):'<div class="empty-state">Belum ada daftar harga — tambahkan bahan yang biasa dibeli dari pemasok ini.</div>';
  return `<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">♙</span><div><b>${isNew?'Tambah pemasok':'Ubah pemasok'}</b><small>Daftar harga dipakai otomatis saat membuat PO</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
  <label class="field"><span>Nama pemasok</span><input class="input" id="supName" maxlength="60" placeholder="Contoh: PT Kopi Nusantara" value="${esc(d.name||'')}"></label>
  <div class="field-row">
    <label class="field"><span>Nama kontak</span><input class="input" id="supContact" maxlength="60" value="${esc(d.contact||'')}"></label>
    <label class="field"><span>Telepon</span><input class="input" id="supPhone" maxlength="24" value="${esc(d.phone||'')}"></label>
  </div>
  <label class="field"><span>Alamat</span><input class="input" id="supAddress" maxlength="90" value="${esc(d.address||'')}"></label>
  <div class="bom-list">${rows}</div>
  <div class="btn-row"><button class="btn" data-action="sup-line-add">＋ Tambah baris harga</button></div>
  <div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button>
  <button class="btn btn-primary" data-action="sup-save">${isNew?'Simpan pemasok':'Simpan perubahan'}</button></div>`;
}
function readSupDraft(){
  const d=supDraft;if(!d||!modalEl)return;
  const g=id=>{const el=modalEl.querySelector('#'+id);return el?el.value:''};
  d.name=g('supName');d.contact=g('supContact');d.phone=g('supPhone');d.address=g('supAddress');
  const inv=modalEl.querySelectorAll('[data-sup-inv]');
  const pr=modalEl.querySelectorAll('[data-sup-price]');
  d.items.forEach((it,i)=>{if(inv[i])it.invId=inv[i].value;if(pr[i])it.price=pr[i].value});
}
function openSupNew(){
  if(!window.canPerm('procurement','create')){toast('Role Anda tidak punya izin menambah pemasok.');return}
  supDraft={id:'',name:'',contact:'',phone:'',address:'',items:[]};
  openModal(supModalHtml());
}
function openSupEdit(id){
  if(!window.canPerm('procurement','update')){toast('Role Anda tidak punya izin mengubah pemasok.');return}
  const s=supplierById(id);if(!s){toast('Pemasok tidak ditemukan.');return}
  supDraft={id:String(s.id),name:s.name||'',contact:s.contact||'',phone:s.phone||'',address:s.address||'',
    items:(s.items||[]).map(p=>({invId:String(p.invId),price:p.price}))};
  openModal(supModalHtml());
}
function supLineAdd(){
  if(!supDraft)return;
  readSupDraft();
  supDraft.items.push({invId:'',price:''});
  const m=modalEl&&modalEl.querySelector('.modal');if(m)m.innerHTML=supModalHtml();
}
function supLineDel(i){
  if(!supDraft)return;
  readSupDraft();
  supDraft.items.splice(Number(i)||0,1);
  const m=modalEl&&modalEl.querySelector('.modal');if(m)m.innerHTML=supModalHtml();
}
function supSave(){
  if(!supDraft)return;
  if(!window.canPerm('procurement','create')&&!window.canPerm('procurement','update')){toast('Role Anda tidak punya izin menyimpan pemasok.');return}
  readSupDraft();
  const name=String(supDraft.name||'').trim();
  if(!name){toast('Nama pemasok wajib diisi.');return}
  if(name.length>60){toast('Nama pemasok maksimal 60 karakter.');return}
  const items=[];
  for(const it of supDraft.items){
    if(!it.invId)continue;
    const price=parseAmount(it.price);
    if(isNaN(price)||price<=0){toast('Harga untuk '+invName(it.invId)+' harus angka lebih dari 0.');return}
    items.push({invId:String(it.invId),price:Math.round(price)});
  }
  if(supDraft.id){
    const s=supplierById(supDraft.id);
    if(!s){toast('Pemasok tidak ditemukan.');return}
    const bak=Object.assign({},s,{items:(s.items||[]).slice()});
    Object.assign(s,{name:name,contact:String(supDraft.contact||'').slice(0,60),
      phone:String(supDraft.phone||'').slice(0,24),address:String(supDraft.address||'').slice(0,90),items:items});
    if(!saveStore()){Object.assign(s,bak);toast('Gagal menyimpan pemasok.');return}
    toast('Pemasok "'+name+'" diperbarui · '+items.length+' harga tercatat.');
  }else{
    const s={id:rid('sp'),name:name,contact:String(supDraft.contact||'').slice(0,60),
      phone:String(supDraft.phone||'').slice(0,24),address:String(supDraft.address||'').slice(0,90),items:items};
    if(!Array.isArray(store.suppliers))store.suppliers=[];
    store.suppliers.push(s);
    if(!saveStore()){store.suppliers.pop();toast('Gagal menyimpan pemasok.');return}
    toast('Pemasok "'+name+'" ditambahkan · '+items.length+' harga tercatat.');
  }
  supDraft=null;closeModal();procTab='supplier';render('procurement',true);
}
function askDeleteSup(id){
  if(!window.canPerm('procurement','delete')){toast('Role Anda tidak punya izin menghapus pemasok.');return}
  const s=supplierById(id);if(!s){toast('Pemasok tidak ditemukan.');return}
  const n=purchaseOrders().filter(po=>String(po.supplierId)===String(id)).length;
  openModal(`<div class="modal-head"><span class="provider-mark" style="--pm:#b0473a">✕</span><div><b>Hapus pemasok ${esc(s.name)}?</b><small>${n} PO pernah memakai pemasok ini</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
  <p class="modal-text">Pemasok dan daftar harganya dihapus. Riwayat purchase order dan penerimaan barang tetap tersimpan.</p>
  <div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button>
  <button class="btn btn-danger" data-action="sup-del-confirm:${esc(String(id))}">Hapus pemasok</button></div>`);
}
function deleteSup(id){
  if(!window.canPerm('procurement','delete')){toast('Role Anda tidak punya izin menghapus pemasok.');return}
  const i=suppliers().findIndex(s=>String(s.id)===String(id));
  if(i<0){toast('Pemasok tidak ditemukan.');return}
  const removed=store.suppliers.splice(i,1)[0];
  if(!saveStore()){store.suppliers.splice(i,0,removed);toast('Gagal menghapus pemasok.');return}
  closeModal();render('procurement',true);
  toast('Pemasok "'+removed.name+'" dihapus · riwayat PO tetap ada.');
}
function openSupOrder(id){
  const s=supplierById(id);if(!s){toast('Pemasok tidak ditemukan.');return}
  const low=invLow();
  const pre=low.length?low.map(x=>({invId:x.id,qty:Math.max(1,(Number(x.min)||1)*2-(Number(x.stock)||0)),price:supplierPrice(x.id,s.id)}))
    :[{invId:'',qty:'',price:''}];
  openDocNew('po',pre,String(s.id));
}
/* ============================================================
   BLOK E — Akuntansi double-entry: COA, jurnal otomatis + manual,
   neraca percobaan, ikhtisar laba rugi. Semua seimbang debit=kredit.
   ============================================================ */
const COA=[
  {code:'1100',name:'Kas',cat:'Aset'},
  {code:'1110',name:'Bank / QRIS / Gateway',cat:'Aset'},
  {code:'1200',name:'Persediaan bahan',cat:'Aset'},
  {code:'1300',name:'Piutang usaha',cat:'Aset'},
  {code:'2100',name:'Utang usaha',cat:'Liabilitas'},
  {code:'2200',name:'DP / titipan pelanggan',cat:'Liabilitas'},
  {code:'3100',name:'Modal pemilik',cat:'Ekuitas'},
  {code:'3200',name:'Ikhtisar laba rugi',cat:'Ekuitas'},
  {code:'4100',name:'Pendapatan penjualan',cat:'Pendapatan'},
  {code:'4900',name:'Diskon & pembatalan',cat:'Pendapatan'},
  {code:'5100',name:'Harga pokok penjualan',cat:'HPP'},
  {code:'6100',name:'Gaji karyawan',cat:'Beban'},
  {code:'6200',name:'Sewa tempat',cat:'Beban'},
  {code:'6300',name:'Listrik, air & gas',cat:'Beban'},
  {code:'6400',name:'Marketing & promosi',cat:'Beban'},
  {code:'6500',name:'Perlengkapan & lain-lain',cat:'Beban'}
];
const coaLabel=code=>{const a=COA.find(x=>x.code===code);return a?a.code+' · '+a.name:String(code)};
const manualJournal=()=>(store.accounting&&Array.isArray(store.accounting.journal))?store.accounting.journal:[];
const isCashMethod=o=>/QRIS|Kartu|E-wallet|Bank/i.test(String(o.method||''))||/QR/i.test(String(o.type||''));
function orderCogs(o){
  /* Snapshot COGS per pesanan: transaksi lama tidak pernah dihitung ulang
     walau harga beli / resep berubah. Pesanan lama (tanpa snapshot) tetap
     dihitung ulang sebagai fallback. */
  if(o&&typeof o.cogs==='number'&&isFinite(o.cogs))return o.cogs;
  return (o.detail||[]).reduce((n,d)=>{
    const q=Number(d.qty)||0;
    if(!q)return n;
    const p=d.pid?productById(d.pid):products.find(x=>x.name===d.name);
    const r=p?recipeOfVariant(p.id,d.variant||''):null;
    if(!r)return n;
    return bomUsage(r,portionsMult(r,q),d.variant||'').reduce((m,u)=>{
      const x=invById(u.invId);
      return m+u.qty*(x?Number(x.cost)||0:0);
    },n);
  },0);
}
function autoJournal(){
  const today=dayKey();
  const list=[];
  liveOrders().forEach(o=>{
    if(o.cls==='cancelled'||o.cls==='scheduled')return;
    const ref=String(o.id||'');
    const total=parseRp(o.total);
    const day=orderDay(o);
    if(total>0)list.push({id:'auto-s-'+ref,date:day,ref:ref,source:'auto',method:o.method||o.type||'',memo:'Penjualan '+ref+' · '+(o.type||'POS'),
      lines:[{acc:isCashMethod(o)?'1110':'1100',debit:total,credit:0},{acc:'4100',debit:0,credit:total}]});
    const cogs=Math.round(orderCogs(o));
    if(cogs>0)list.push({id:'auto-c-'+ref,date:day,ref:ref,source:'auto',memo:'HPP '+ref+' · potong persediaan (BOM)',
      lines:[{acc:'5100',debit:cogs,credit:0},{acc:'1200',debit:0,credit:cogs}]});
  });
  /* Pengadaan: barang diterima → persediaan naik & utang pemasok naik;
     pembayaran → utang & kas/bank turun (bukan beban baru). */
  purchaseOrders().forEach(po=>{
    const ref=String(po.no||po.id);
    const rv=Math.round(poRecvValue(po));
    if(rv>0){
      const d=po.receivedAt?dayKeyOf(po.receivedAt):String(po.date||today);
      list.push({id:'auto-pr-'+po.id,date:d,ref:ref,source:'auto',
        memo:'Penerimaan '+ref+(po.supplierName?' · '+po.supplierName:''),
        lines:[{acc:'1200',debit:rv,credit:0},{acc:'2100',debit:0,credit:rv}]});
    }
    (po.payments||[]).forEach((p,i)=>{
      const amt=Math.round(Number(p.amount)||0);
      if(amt<=0)return;
      const d=p.t?dayKeyOf(p.t):String(po.date||today);
      const cash=/tunai/i.test(String(p.method||''))?'1100':'1110';
      list.push({id:'auto-pp-'+po.id+'-'+i,date:d,ref:ref,source:'auto',method:String(p.method||'Tunai'),
        memo:'Bayar '+ref+(po.supplierName?' · '+po.supplierName:'')+' ('+(p.method||'Tunai')+')',
        lines:[{acc:'2100',debit:amt,credit:0},{acc:cash,debit:0,credit:amt}]});
    });
  });
  return list;
}
function allJournal(){
  return autoJournal().concat(manualJournal())
    .sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||String(b.id||'').localeCompare(String(a.id||'')));
}
function journalTotals(){
  let debit=0,credit=0;
  allJournal().forEach(e=>(e.lines||[]).forEach(l=>{debit+=Number(l.debit)||0;credit+=Number(l.credit)||0}));
  return {debit:Math.round(debit),credit:Math.round(credit)};
}
function accountBalance(code){
  if(code==='1200')return invValue();
  let bal=0;
  allJournal().forEach(e=>(e.lines||[]).forEach(l=>{if(l.acc===code)bal+=(Number(l.debit)||0)-(Number(l.credit)||0)}));
  if(/^[234]/.test(code))bal=-bal; /* saldo normal: liabilitas, ekuitas, pendapatan */
  return Math.round(bal);
}
function expenseTotal(){
  return COA.filter(a=>a.cat==='Beban').reduce((n,a)=>n+Math.max(0,accountBalance(a.code)),0);
}
/* Beban operasional yang dicatat manual lewat "＋ Catat beban".
   Nama beban ditulis sendiri oleh pengguna (bukan nama akun), disertai
   nominal, pengingat tanggal, dan keterangan per baris. */
function expenseEntries(){
  return manualJournal().map(e=>{
    const amt=(e&&e.lines||[]).reduce((n,l)=>{
      const a=COA.find(c=>c.code===l.acc);
      return a&&a.cat==='Beban'?n+(Number(l.debit)||0):n;
    },0);
    if(!(amt>0))return null;
    const x=(e&&e.expense)||{};
    const rem=String(x.remindAt||'');
    const remindAt=/^\d{4}-\d{2}-\d{2}$/.test(rem)?rem:'';
    const ack=String(x.remindAck||'');
    const remindAck=/^\d{4}-\d{2}-\d{2}$/.test(ack)?ack:'';
    return {id:String(e.id||''),date:String(e.date||''),
      name:String(x.name||e.memo||'Beban').slice(0,80),
      amount:Math.round(amt),
      remindAt,
      remindAck,
      remindDue:!!(remindAt&&remindAt<=dayKey()&&remindAck!==remindAt),
      note:String(x.note||'').slice(0,120)};
  }).filter(Boolean)
    .sort((a,b)=>String(b.date).localeCompare(String(a.date))||String(b.id).localeCompare(String(a.id)));
}
function expenseById(id){
  const target=String(id||'');
  return manualJournal().find(e=>{
    if(String(e&&e.id||'')!==target) return false;
    // match entries shown by expenseEntries(): manual journal with a Beban-account line
    return (e&&e.lines||[]).some(l=>{ const a=COA.find(c=>c.code===l.acc); return a&&a.cat==='Beban' && (Number(l.debit)||0)>0; });
  })||null;
}
function ackExpenseRemind(id){
  if(!window.canPerm('accounting','update')){toast('Role Anda tidak punya izin mengubah beban.');return}
  const e=expenseById(id);if(!e){toast('Beban tidak ditemukan.');return}
  if(!e.expense) e.expense={name:String(e.memo||'Beban')};
  const rem=String(e.expense.remindAt||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(rem)){toast('Pengingat tanggal belum diatur.');return}
  if(String(e.expense.remindAck||'')===rem){toast('Pengingat ini sudah dikonfirmasi.');return}
  const name=esc(String(e.expense.name||e.memo||'Beban'));
  openModal(`<div class="modal-head"><span class="provider-mark" style="--pm:#7a8f52">✓</span><div><b>Konfirmasi pengingat beban</b><small>${name} · jatuh tempo ${fmtDate(rem)}</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
  <p class="modal-text">Tandai pengingat ini sudah <b>dibaca / dibayar</b>? Pengingat akan disembunyikan.</p>
  <label class="field"><span>Pengingat jatuh tempo berikutnya <i class="opt-tag">opsional</i></span><input class="input" type="date" id="exNextRemind" value=""></label>
  <div class="hint">Isi tanggal berikutnya jika beban ini berulang — pengingat akan muncul lagi saat jatuh tempo berikutnya.</div>
  <div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button>
  <button class="btn btn-primary" data-action="expense-remind-confirm:${esc(String(id))}">Konfirmasi sudah dibayar/dibaca</button></div>`);
}
function confirmExpenseRemind(id){
  if(!window.canPerm('accounting','update')){toast('Role Anda tidak punya izin mengubah beban.');return}
  const e=expenseById(id);if(!e){toast('Beban tidak ditemukan.');closeModal();return}
  if(!e.expense) e.expense={name:String(e.memo||'Beban')};
  const rem=String(e.expense.remindAt||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(rem)){toast('Pengingat tanggal belum diatur.');return}
  const nextEl=modalEl&&modalEl.querySelector('#exNextRemind');
  const next=nextEl?String(nextEl.value||''):'';
  if(next && !/^\d{4}-\d{2}-\d{2}$/.test(next)){toast('Tanggal pengingat berikutnya tidak valid.');return}
  const prevAck=e.expense.remindAck;
  const prevRem=e.expense.remindAt;
  e.expense.remindAck=rem;
  if(next) e.expense.remindAt=next;
  if(!saveStore()){e.expense.remindAck=prevAck;e.expense.remindAt=prevRem;toast('Gagal menyimpan konfirmasi pengingat.');return}
  closeModal();render('finance',true);
  toast(next?('Pengingat dikonfirmasi. Pengingat berikutnya: '+fmtDate(next)+'.'):('Pengingat '+fmtDate(rem)+' ditandai sudah dibayar/dibaca.'));
}
function openExpenseRemove(){
  if(!window.canPerm('accounting','delete')){toast('Role Anda tidak punya izin menghapus beban.');return}
  const list=expenseEntries();
  if(!list.length){toast('Belum ada beban yang bisa dihilangkan.');return}
  openModal(`<div class="modal-head"><span class="provider-mark" style="--pm:#b0473a">－</span><div><b>Hilangkan beban</b><small>Pilih beban yang ingin dihapus dari pencatatan</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
  <div class="pick-list">${list.map(x=>`<button class="pick-row" type="button" data-action="expense-del-ask:${esc(x.id)}"><span class="pick-row-main"><b>${esc(x.name)}</b><small>${fmtDate(x.date)||'—'}${x.note?' · '+esc(x.note):''}</small></span><span class="pick-row-side">${money(x.amount)}</span></button>`).join('')}</div>
  <div class="hint">Menghilangkan beban akan menghapus entri jurnalnya, sehingga total beban &amp; laba bersih ikut diperbarui.</div>
  <div class="modal-actions"><button class="btn" data-action="close-modal">Tutup</button></div>`);
}
function askDeleteExpense(id){
  if(!window.canPerm('accounting','delete')){toast('Role Anda tidak punya izin menghapus beban.');return}
  const e=expenseById(id); if(!e){toast('Beban tidak ditemukan.');return}
  const name=esc(String((e.expense&&e.expense.name)||e.memo||'Beban'));
  const amt=(e.lines||[]).reduce((n,l)=>{const a=COA.find(c=>c.code===l.acc); return a&&a.cat==='Beban'?n+(Number(l.debit)||0):n;},0);
  openModal(`<div class="modal-head"><span class="provider-mark" style="--pm:#b0473a">⚠</span><div><b>Hilangkan beban ini?</b><small>${name}</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
  <p class="modal-text">Beban <b>${name}</b> sebesar <b>${money(Math.round(amt))}</b> akan dihapus dari pencatatan. Total beban &amp; laba bersih akan ikut diperbarui.</p>
  <div class="modal-actions"><button class="btn" data-action="expense-remove-open">Kembali</button>
  <button class="btn btn-danger" data-action="expense-del:${esc(String(id))}">Hilangkan beban</button></div>`);
}
function deleteExpense(id){
  if(!window.canPerm('accounting','delete')){toast('Role Anda tidak punya izin menghapus beban.');return}
  const j=store.accounting&&Array.isArray(store.accounting.journal)?store.accounting.journal:[];
  const idx=j.findIndex(e=>String(e&&e.id||'')===String(id||'')&&e&&e.kind==='expense');
  if(idx<0){toast('Beban tidak ditemukan.');closeModal();return}
  const [removed]=j.splice(idx,1);
  if(!saveStore()){j.splice(idx,0,removed);toast('Gagal menghapus beban.');return}
  closeModal();render('finance',true);
  toast('Beban dihilangkan.');
}
function financeStats(){
  const pendapatan=Math.max(0,accountBalance('4100'));
  const hpp=Math.max(0,accountBalance('5100'));
  const beban=expenseTotal();
  return {pendapatan,hpp,beban,laba:pendapatan-hpp-beban,t:journalTotals()};
}

/* ---------- Filter jurnal Keuangan (tanggal · kategori akun · metode) ---------- */
let finFilter={from:'',to:'',cat:'',method:''};
function methodBucket(m){
  const s=String(m||'');
  if(!s)return'';
  if(/tunai|cash/i.test(s))return'Tunai';
  if(/QRIS|kartu|e-wallet|bank|transfer|\bQR\b/i.test(s))return'Bank/QRIS';
  return s;
}
function journalFiltered(){
  const f=finFilter;
  return allJournal().filter(e=>{
    if(f.from&&String(e.date||'')<f.from)return false;
    if(f.to&&String(e.date||'')>f.to)return false;
    if(f.cat&&!(e.lines||[]).some(l=>{const a=COA.find(c=>c.code===l.acc);return a&&a.cat===f.cat}))return false;
    if(f.method){
      const b=methodBucket(e.method);
      if(!b||b!==f.method)return false;
    }
    return true;
  });
}
function finFilterActive(){return !!(finFilter.from||finFilter.to||finFilter.cat||finFilter.method)}
function financePage(){
  const s=financeStats();
  const canPost=window.canPerm('accounting','update');
  const canExport=window.canPerm('accounting','export')||window.canPerm('finance','export');
  const canPayPo=window.canPerm('procurement','update');
  const journal=journalFiltered();
  const allCount=allJournal().length;
  const coaRows=COA.map(a=>{
    const bal=accountBalance(a.code);
    if(!bal&&['1100','1110','1200','2100','4100','5100'].indexOf(a.code)<0)return '';
    return `<tr><td class="account">${coaLabel(a.code)}</td><td>${a.cat}</td><td class="amount" style="text-align:right">${money(Math.abs(bal))}${bal<0?' <small>(kredit)</small>':''}</td></tr>`;
  }).join('');
  const jRows=journal.length?journal.slice(0,40).map(e=>{
    const d=(e.lines||[]).reduce((n,l)=>n+(Number(l.debit)||0),0);
    return `<tr><td>${esc(e.date||'')}</td><td class="account">${esc(e.memo||'')}</td>
      <td>${(e.lines||[]).map(l=>esc(coaLabel(l.acc))+'<span class="subcell">D '+money(Number(l.debit)||0)+' · K '+money(Number(l.credit)||0)+'</span>').join('')}</td>
      <td class="amount" style="text-align:right">${money(d)}</td>
      <td>${esc(e.method||'—')}</td>
      <td><span class="status ${e.source==='auto'?'ready':'preparing'}">${e.source==='auto'?'Otomatis':'Manual'}</span></td></tr>`;
  }).join(''):'<tr><td colspan="6" class="empty-state">'+(finFilterActive()?'Tidak ada jurnal pada filter ini — longgarkan filter tanggal/kategori/metode.':'Belum ada jurnal — penjualan pertama akan tercatat otomatis.')+'</td></tr>';
  const balanced=s.t.debit===s.t.credit;
  const kas=accountBalance('1100'),bank=accountBalance('1110'),utang=accountBalance('2100');
  const debts=purchaseOrders().filter(po=>poDue(po)>0)
    .sort((a,b)=>poDue(b)-poDue(a)).slice(0,8);
  const debtRows=debts.length?debts.map(po=>`<tr>
    <td><b>${esc(po.no||po.id)}</b><span class="subcell">${fmtDate(po.date||'')}</span></td>
    <td>${esc(po.supplierName||'Tanpa pemasok')}</td>
    <td style="text-align:right">${money(poInvAmount(po))}</td>
    <td style="text-align:right">${money(poPaid(po))}</td>
    <td style="text-align:right"><b>${money(poDue(po))}</b></td>
    <td style="text-align:right">${canPayPo?`<button class="link-btn" data-action="po-pay:${esc(String(po.id))}">Bayar →</button>`:'<span class="hint-inline">hanya baca</span>'}</td></tr>`).join('')
    :'<tr><td colspan="6" class="empty-state">Tidak ada utang pemasok — semua PO sudah lunas atau belum ada PO.</td></tr>';
  const exList=expenseEntries();
  const dueCount=exList.filter(x=>x.remindDue).length;
  const bebanMax=Math.max(1,...exList.map(x=>x.amount));
  const canDelExpense=window.canPerm('accounting','delete');
  const bebanRows=exList.map(x=>{
    const pct=Math.round(x.amount/bebanMax*100);
    const due=!!x.remindDue;
    const foot=[];
    if(x.remindAt) foot.push((due?'⏱ Pengingat jatuh tempo ':'📅 Pengingat ')+fmtDate(x.remindAt)+(x.remindAck===x.remindAt&&!due?' · sudah dikonfirmasi':''));
    if(x.note) foot.push('Keterangan: '+x.note);
    const ackBtn=(due&&canPost)?`<button class="link-btn exp-ack-btn" data-action="expense-remind-ack:${esc(x.id)}">✓ Sudah dibayar/dibaca</button>`:'';
    return `<div class="ingredient"><div><div class="ingredient-name">${esc(x.name)}</div>
      <div class="ingredient-meta">${fmtDate(x.date)||'—'} · ${pct}% dari beban terbesar</div></div>
      <div class="ingredient-stock">${money(x.amount)}</div><div class="stockbar"><i style="width:${pct}%"></i></div>
      ${foot.length||ackBtn?`<div class="ingredient-note${due?' is-due':''}"><span>${esc(foot.join(' · '))}</span>${ackBtn}</div>`:''}</div>`;
  }).join('');
  const cats=['','Aset','Liabilitas','Pendapatan','HPP','Beban'].map(c=>`<option value="${c}"${finFilter.cat===c?' selected':''}>${c||'Semua kategori'}</option>`).join('');
  const methods=['','Tunai','Bank/QRIS'].map(m=>`<option value="${m}"${finFilter.method===m?' selected':''}>${m||'Semua metode'}</option>`).join('');
  return `${heading('Keuangan & akuntansi','Pembukuan double-entry — jurnal otomatis dari penjualan, HPP, dan pengadaan, plus jurnal manual untuk beban.',
    (canExport?'<button class="btn" data-action="export-journal">↓ Ekspor CSV</button>':''))}
  <div class="stats-grid">
    ${stat('Pendapatan',money(s.pendapatan),allCount+' entri jurnal tercatat','↗','')}
    ${stat('Harga pokok (HPP)',money(s.hpp),s.pendapatan?Math.round(s.hpp/Math.max(1,s.pendapatan)*100)+'% dari pendapatan':'menunggu penjualan','↘','')}
    ${stat('Beban operasional',money(s.beban),'gaji, sewa, listrik, dll','⌁',manualJournal().length+' entri manual')}
    ${stat('Laba bersih',money(s.laba),s.pendapatan?'margin '+Math.round(s.laba/Math.max(1,s.pendapatan)*100)+'%':'belum ada transaksi',s.laba>=0?'✓':'!',s.laba>=0?'laba':'rugi')}
    ${stat('Kas',money(kas),'akun 1100 · tunai','▣','')}
    ${stat('Bank / QRIS',money(bank),'akun 1110 · transfer & QRIS','▤','')}
    ${stat('Utang pemasok',money(utang),debts.length+' PO belum lunas','◈',utang?'segera dibayar':'tidak ada utang')}
    ${stat('Saldo persediaan',money(invValue()),'akun 1200 mengikuti stok riil','▧',store.inventory.length+' bahan')}
  </div>
  <div class="dashboard-grid">
    <div class="panel">
      <div class="panel-head"><div><div class="panel-title">Ikhtisar laba rugi</div><div class="panel-caption">Periode berjalan · diperbarui otomatis dari transaksi</div></div></div>
      <div class="money-card"><small>Laba bersih periode berjalan</small><strong>${money(s.laba)}</strong></div>
      <table class="ledger"><thead><tr><th>Akun</th><th>Kategori</th><th style="text-align:right">Saldo</th></tr></thead><tbody>
        <tr><td class="account">4100 · Pendapatan penjualan</td><td>Pendapatan</td><td class="amount" style="text-align:right">${money(s.pendapatan)}</td></tr>
        <tr><td class="account">5100 · Harga pokok penjualan</td><td>HPP</td><td class="amount" style="text-align:right">− ${money(s.hpp)}</td></tr>
        <tr><td class="account">6xxx · Beban operasional</td><td>Beban</td><td class="amount" style="text-align:right">− ${money(s.beban)}</td></tr>
        <tr><td class="account"><b>Laba bersih</b></td><td>Ikhtisar</td><td class="amount" style="text-align:right"><b>${money(s.laba)}</b></td></tr>
      </tbody></table>
      <div class="ledger-foot"><span>Neraca percobaan</span><b>${balanced?'✓ Debit = Kredit':'⚠ Selisih '+money(Math.abs(s.t.debit-s.t.credit))}</b></div>
    </div>
    <div class="panel">
      <div class="panel-head"><div><div class="panel-title">Buku besar (COA)</div><div class="panel-caption">${COA.length} akun · saldo dihitung dari seluruh jurnal</div></div></div>
      <div class="table-wrap"><table class="ledger"><thead><tr><th>Akun</th><th>Kategori</th><th style="text-align:right">Saldo</th></tr></thead><tbody>${coaRows}</tbody></table></div>
      <div class="hint">Akun <b>1200 Persediaan</b> mengikuti nilai stok riil di halaman Persediaan. Utang usaha (2100) naik saat barang diterima dan turun saat dibayar.</div>
    </div>
  </div>
  <div class="dashboard-grid">
    <div class="panel">
      <div class="panel-head"><div><div class="panel-title">Utang pemasok</div><div class="panel-caption">Berdasarkan penerimaan &amp; invoice purchase order</div></div>
      <button class="link-btn" data-page="procurement">Ke Pengadaan →</button></div>
      <div class="table-wrap"><table><thead><tr><th>PO</th><th>Pemasok</th><th style="text-align:right">Tagihan</th><th style="text-align:right">Terbayar</th><th style="text-align:right">Sisa</th><th style="text-align:right">Aksi</th></tr></thead>
      <tbody>${debtRows}</tbody></table></div>
      <div class="hint">Membayar utang mengurangi <b>kas/bank</b> dan <b>utang usaha</b> sekaligus — tidak dicatat sebagai beban kedua kali.</div>
    </div>
    <div class="panel">
      <div class="panel-head"><div><div class="panel-title">Beban Operasional</div>
      <div class="panel-caption">Nama beban Anda sendiri · nominal, pengingat tanggal &amp; keterangan${dueCount?` · <b>${dueCount} pengingat jatuh tempo</b>`:''}</div></div>
      <div class="panel-actions">
        ${canPost?'<button class="link-btn" data-action="expense-add">＋ Catat beban</button>':''}
        ${canDelExpense?'<button class="link-btn link-btn-danger" data-action="expense-remove-open">－ Hilangkan beban</button>':''}
      </div></div>
      <div class="inventory-list">${bebanRows||'<div class="empty-state">Belum ada beban tercatat — klik <b>＋ Catat beban</b> untuk mencatatnya.</div>'}</div>
    </div>
  </div>
  <div class="panel">
    <div class="panel-head"><div><div class="panel-title">Jurnal umum</div>
    <div class="panel-caption">Double-entry · penjualan, HPP &amp; pengadaan tercatat otomatis, beban dicatat manual</div></div>
    <div class="hint-inline">Total D ${money(s.t.debit)} · K ${money(s.t.credit)}</div></div>
    <div class="inv-log-tools">
      <label class="filter-inline">Dari <input class="input input-sm" type="date" id="finFrom" value="${esc(finFilter.from)}"></label>
      <label class="filter-inline">Sampai <input class="input input-sm" type="date" id="finTo" value="${esc(finFilter.to)}"></label>
      <select class="input input-sm" id="finCat" aria-label="Kategori akun">${cats}</select>
      <select class="input input-sm" id="finMethod" aria-label="Metode pembayaran">${methods}</select>
      <button class="link-btn" data-action="fin-clear">Reset filter</button>
      <span class="hint-inline">${journal.length} dari ${allCount} entri</span>
    </div>
    <div class="table-wrap"><table class="ledger"><thead><tr><th>Tanggal</th><th>Keterangan</th><th>Akun &amp; rincian</th><th style="text-align:right">Debit</th><th>Metode</th><th>Sumber</th></tr></thead><tbody>${jRows}</tbody></table></div>
    <div class="hint">Jurnal tidak dapat dihapus (immutable) — koreksi dilakukan dengan entri pembalik baru. Setiap perubahan tercatat di audit log server.</div>
  </div>`;
}

let jDraft=null;
function journalModalHtml(){
  const d=jDraft||{date:dayKey(),memo:'',lines:[]};
  const rows=d.lines.length?d.lines.map((l,i)=>
    `<div class="bom-row journal-row" data-jl="${i}">
      <select class="input input-sm" data-jl-acc="${i}">${COA.map(a=>`<option value="${a.code}"${a.code===l.acc?' selected':''}>${a.code} · ${a.name}</option>`).join('')}</select>
      <input class="input input-sm" data-jl-debit="${i}" inputmode="decimal" placeholder="Debit" value="${l.debit===''?'':esc(l.debit)}">
      <input class="input input-sm" data-jl-credit="${i}" inputmode="decimal" placeholder="Kredit" value="${l.credit===''?'':esc(l.credit)}">
      <button class="link-btn danger-link" data-action="journal-line-remove:${i}">Hapus</button></div>`).join('')
    :'<div class="empty-state">Belum ada baris — minimal dua baris (debit &amp; kredit).</div>';
  return `<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">⌁</span><div><b>Entri jurnal manual</b><small>Untuk beban, modal, atau koreksi — wajib seimbang</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
  <div class="field-row">
    <label class="field"><span>Tanggal</span><input class="input" type="date" id="jDate" value="${esc(d.date)}"></label>
    <label class="field"><span>Keterangan</span><input class="input" id="jMemo" maxlength="80" placeholder="Contoh: Bayar listrik September" value="${esc(d.memo)}"></label>
  </div>
  <div class="bom-list">${rows}</div>
  <div class="btn-row"><button class="btn" data-action="journal-line-add">＋ Tambah baris</button></div>
  <div class="bom-total"><span>Total debit / kredit</span><b id="jTotal">0 / 0</b></div>
  <div class="hint">Contoh beban: baris 1 akun <b>6300 Listrik</b> debit, baris 2 akun <b>1100 Kas</b> kredit.</div>
  <div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button>
  <button class="btn btn-primary" data-action="journal-save">Simpan jurnal</button></div>`;
}
function openJournalEntry(){
  if(!window.canPerm('accounting','update')){toast('Role Anda tidak punya izin mencatat jurnal.');return}
  jDraft={date:dayKey(),memo:'',lines:[{acc:'6300',debit:'',credit:''},{acc:'1100',debit:'',credit:''}]};
  openModal(journalModalHtml());
}
function readJournalDraft(){
  if(!jDraft||!modalEl)return;
  const memoEl=modalEl.querySelector('#jMemo'),dateEl=modalEl.querySelector('#jDate');
  if(memoEl)jDraft.memo=memoEl.value;
  if(dateEl)jDraft.date=dateEl.value;
  jDraft.lines.forEach((l,i)=>{
    const a=modalEl.querySelector('[data-jl-acc="'+i+'"]');
    const dd=modalEl.querySelector('[data-jl-debit="'+i+'"]');
    const cc=modalEl.querySelector('[data-jl-credit="'+i+'"]');
    if(a)l.acc=a.value;
    if(dd)l.debit=String(dd.value||'').trim();
    if(cc)l.credit=String(cc.value||'').trim();
  });
}
function journalLineAdd(){
  if(!jDraft)return;
  readJournalDraft();
  jDraft.lines.push({acc:'1100',debit:'',credit:''});
  const m=modalEl&&modalEl.querySelector('.modal');if(m)m.innerHTML=journalModalHtml();
}
function journalLineRemove(i){
  if(!jDraft)return;
  readJournalDraft();
  jDraft.lines.splice(Number(i)||0,1);
  const m=modalEl&&modalEl.querySelector('.modal');if(m)m.innerHTML=journalModalHtml();
}
function saveJournal(){
  if(!jDraft)return;
  if(!window.canPerm('accounting','update')){toast('Role Anda tidak punya izin mencatat jurnal.');return}
  readJournalDraft();
  const memo=String(jDraft.memo||'').trim();
  const date=String(jDraft.date||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){toast('Tanggal jurnal belum diisi dengan benar.');return}
  if(!memo){toast('Keterangan jurnal wajib diisi.');return}
  if(memo.length>80){toast('Keterangan maksimal 80 karakter.');return}
  const lines=[];
  let debit=0,credit=0;
  for(const l of jDraft.lines){
    const dRaw=String(l.debit||'').replace(/\./g,'').replace(',','.');
    const cRaw=String(l.credit||'').replace(/\./g,'').replace(',','.');
    if(!dRaw&&!cRaw)continue;
    const dn=dRaw?Number(dRaw):0,cn=cRaw?Number(cRaw):0;
    if(!isFinite(dn)||dn<0||!isFinite(cn)||cn<0){toast('Nilai debit/kredit harus angka 0 ke atas.');return}
    if(dn&&cn){toast('Satu baris tidak boleh debit dan kredit sekaligus.');return}
    if(!dn&&!cn)continue;
    if(!COA.some(a=>a.code===l.acc)){toast('Akun tidak dikenal.');return}
    lines.push({acc:l.acc,debit:Math.round(dn),credit:Math.round(cn)});
    debit+=Math.round(dn);credit+=Math.round(cn);
  }
  if(lines.length<2){toast('Minimal dua baris jurnal (debit & kredit).');return}
  if(debit!==credit){toast('Jurnal tidak seimbang — selisih '+money(Math.abs(debit-credit))+'.');return}
  if(!store.accounting||!Array.isArray(store.accounting.journal))store.accounting={journal:[]};
  store.accounting.journal.push({id:'j'+Date.now().toString(36),date:date,memo:memo,source:'manual',lines:lines});
  if(!saveStore()){store.accounting.journal.pop();toast('Gagal menyimpan jurnal.');return}
  jDraft=null;closeModal();render('finance',true);
  toast('Jurnal tersimpan · debit = kredit '+money(debit)+'.');
}
/* ============================================================
   CATAT BEBAN — formulir beban operasional TANPA debit / kredit.
   Pengguna menulis sendiri nama beban + nominal, lalu opsional
   pengingat tanggal & keterangan (tampil di bawah tiap baris).
   Pembukuan tetap seimbang: debit 6500 Beban, kredit 1100 Kas.
   ============================================================ */
let exDraft=null;
function expenseModalHtml(){
  const d=exDraft||{date:dayKey(),name:'',amount:'',remindAt:'',note:''};
  const raw=parseAmount(d.amount);
  const total=isFinite(raw)&&raw>0?Math.round(raw):0;
  return `<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">⌁</span><div><b>Catat beban</b><small>Tulis nama beban &amp; nominalnya — tanpa kolom debit / kredit</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
  <div class="field-row">
    <label class="field"><span>Tanggal</span><input class="input" type="date" id="exDate" value="${esc(d.date)}"></label>
    <label class="field"><span>Pengingat tanggal <i class="opt-tag">opsional</i></span><input class="input" type="date" id="exRemind" value="${esc(d.remindAt)}"></label>
  </div>
  <label class="field"><span>Nama beban</span><input class="input" id="exName" maxlength="80" placeholder="Contoh: Bayar listrik Desember" value="${esc(d.name)}"></label>
  <label class="field"><span>Nominal</span><input class="input" id="exAmount" inputmode="decimal" placeholder="150000" value="${esc(d.amount)}"></label>
  <label class="field"><span>Keterangan <i class="opt-tag">opsional</i></span><input class="input" id="exNote" maxlength="120" placeholder="Contoh: tagihan PLN periode Desember" value="${esc(d.note)}"></label>
  <div class="bom-total"><span>Total Jumlah Beban</span><b id="exTotal">${money(total)}</b></div>
  <div class="hint">Beban tercatat otomatis sebagai debit akun <b>6500 Perlengkapan &amp; lain-lain</b> dan kredit <b>1100 Kas</b> — kolom debit &amp; kredit tidak perlu Anda isi.</div>
  <div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button>
  <button class="btn btn-primary" data-action="expense-save">Simpan beban</button></div>`;
}
function openExpenseEntry(){
  if(!window.canPerm('accounting','update')){toast('Role Anda tidak punya izin mencatat beban.');return}
  exDraft={date:dayKey(),name:'',amount:'',remindAt:'',note:''};
  openModal(expenseModalHtml());
  const n=modalEl&&modalEl.querySelector('#exName');if(n)n.focus();
}
function readExpenseDraft(){
  if(!exDraft||!modalEl)return;
  const g=id=>{const el=modalEl.querySelector('#'+id);return el?String(el.value||''):''};
  exDraft.date=g('exDate');
  exDraft.name=g('exName');
  exDraft.amount=g('exAmount');
  exDraft.remindAt=g('exRemind');
  exDraft.note=g('exNote');
}
function updateExpenseTotal(){
  if(!exDraft||!modalEl)return;
  readExpenseDraft();
  const n=parseAmount(exDraft.amount);
  const el=modalEl.querySelector('#exTotal');
  if(el)el.textContent=money(isFinite(n)&&n>0?Math.round(n):0);
}
function saveExpense(){
  if(!exDraft)return;
  if(!window.canPerm('accounting','update')){toast('Role Anda tidak punya izin mencatat beban.');return}
  readExpenseDraft();
  const date=String(exDraft.date||'');
  const name=String(exDraft.name||'').trim();
  const note=String(exDraft.note||'').trim();
  const remindAt=String(exDraft.remindAt||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){toast('Tanggal beban belum diisi dengan benar.');return}
  if(!name){toast('Nama beban wajib diisi.');return}
  if(name.length>80){toast('Nama beban maksimal 80 karakter.');return}
  if(note.length>120){toast('Keterangan maksimal 120 karakter.');return}
  if(remindAt&&!/^\d{4}-\d{2}-\d{2}$/.test(remindAt)){toast('Pengingat tanggal belum diisi dengan benar.');return}
  const n=parseAmount(exDraft.amount);
  if(!isFinite(n)||n<=0){toast('Nominal beban harus angka lebih dari 0.');return}
  const amount=Math.round(n);
  if(!store.accounting||!Array.isArray(store.accounting.journal))store.accounting={journal:[]};
  const entry={id:'j'+Date.now().toString(36),date:date,memo:name,source:'manual',kind:'expense',
    expense:{name:name,amount:amount,remindAt:remindAt,note:note},
    lines:[{acc:'6500',debit:amount,credit:0},{acc:'1100',debit:0,credit:amount}]};
  store.accounting.journal.push(entry);
  if(!saveStore()){store.accounting.journal.pop();toast('Gagal menyimpan beban.');return}
  exDraft=null;closeModal();render('finance',true);
  toast('Beban tercatat · '+name+' '+money(amount)+(remindAt?' · pengingat '+fmtDate(remindAt):'')+'.');
}
function exportJournal(){
  if(!window.canPerm('accounting','export')&&!window.canPerm('finance','export')){toast('Role Anda tidak punya izin ekspor.');return}
  const rows=[['tanggal','keterangan','akun','nama_akun','debit','kredit','metode','sumber']];
  journalFiltered().forEach(e=>(e.lines||[]).forEach(l=>rows.push([e.date,e.memo,l.acc,(COA.find(a=>a.code===l.acc)||{}).name||'',Number(l.debit)||0,Number(l.credit)||0,e.method||'',e.source])));
  const csv=rows.map(r=>r.map(c=>'"'+String(c==null?'':c).replace(/"/g,'""')+'"').join(',')).join('\r\n');
  try{
    const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url;a.download='jurnal-'+dayKey()+'.csv';
    document.body.appendChild(a);a.click();document.body.removeChild(a);
    setTimeout(()=>{try{URL.revokeObjectURL(url)}catch(e){}},2000);
    toast('Jurnal diekspor ('+(rows.length-1)+' baris).');
  }catch(e){toast('Ekspor tidak didukung di peramban ini.')}
}
/* ============================================================
   BLOK H — LAPORAN: semua angka dihitung dari transaksi nyata
   (pesanan, log stok, resep, purchase order, jurnal) — bukan angka tetap.
   Filter periode harian/mingguan/bulanan/tahunan + rentang kustom,
   drill-down ke transaksi sumber, dan ekspor CSV.
   ============================================================ */
let repState={type:'sales',period:'month',from:'',to:''};
const REP_TYPES=[
  {k:'sales',label:'Penjualan',icon:'↗'},
  {k:'inventory',label:'Persediaan',icon:'▧'},
  {k:'hpp',label:'HPP / Resep',icon:'✽'},
  {k:'procurement',label:'Pengadaan',icon:'⇄'},
  {k:'finance',label:'Keuangan',icon:'⌁'}
];
const REP_PERIODS=[['day','Harian'],['week','Mingguan'],['month','Bulanan'],['year','Tahunan'],['all','Semua']];
function repRange(){
  if(repState.from||repState.to)return{from:repState.from||'0000-01-01',to:repState.to||'9999-12-31',label:'Rentang kustom'};
  return periodRange(repState.period);
}
function repOrders(range){
  return historyOrders().filter(o=>o.cls!=='cancelled'&&o.cls!=='scheduled'&&inPeriod(orderDay(o),range.from,range.to));
}
function repJournal(range){return allJournal().filter(e=>inPeriod(String(e.date||''),range.from,range.to))}
function repBars(pts){
  if(!pts.length)return'<div class="empty-state">Tidak ada data pada periode ini.</div>';
  const max=Math.max(1,...pts.map(p=>p.v));
  return '<div class="rep-chart">'+pts.map(p=>
    `<div class="rep-bar" title="${esc(p.l)}: ${money(p.v)}"><i style="height:${Math.max(2,Math.round((p.v/max)*100))}%"></i><span>${esc(p.s||'')}</span></div>`).join('')+'</div>';
}
const repStat=(l,v,f,i,t)=>stat(l,v,f,i,t||'');
const repCsv=rows=>rows.map(r=>r.map(c=>'"'+String(c==null?'':c).replace(/"/g,'""')+'"').join(',')).join('\r\n');
function repDownload(name,rows){
  try{
    const blob=new Blob(['﻿'+repCsv(rows)],{type:'text/csv;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url;a.download=name;
    document.body.appendChild(a);a.click();document.body.removeChild(a);
    setTimeout(()=>{try{URL.revokeObjectURL(url)}catch(e){}},2000);
    toast('Laporan diekspor ('+(rows.length-1)+' baris).');
  }catch(e){toast('Ekspor tidak didukung di peramban ini.')}
}
/* ---------- 1. Laporan penjualan ---------- */
function reportSales(range){
  const list=repOrders(range);
  const revenue=list.reduce((n,o)=>n+parseRp(o.total),0);
  const cogs=Math.round(list.reduce((n,o)=>n+orderCogs(o),0));
  const days={};
  list.forEach(o=>{const d=orderDay(o);(days[d]=days[d]||[]).push(o)});
  const dayKeys=Object.keys(days).sort();
  const series=dayKeys.slice(-14).map(d=>({l:fmtDate(d),s:d.slice(8,10),
    v:days[d].reduce((n,o)=>n+parseRp(o.total),0),key:d}));
  const dayRows=dayKeys.length?dayKeys.slice().reverse().map(d=>{
    const arr=days[d];
    const rev=arr.reduce((n,o)=>n+parseRp(o.total),0);
    const cg=Math.round(arr.reduce((n,o)=>n+orderCogs(o),0));
    return `<tr><td>${fmtDate(d)}</td><td>${arr.length}</td><td style="text-align:right">${money(rev)}</td>
      <td style="text-align:right">${money(cg)}</td><td style="text-align:right"><b>${money(rev-cg)}</b></td>
      <td style="text-align:right"><button class="link-btn" data-action="rep-drill:order|${d}">Lihat transaksi</button></td></tr>`;
  }).join(''):'<tr><td colspan="6" class="empty-state">Belum ada penjualan pada periode ini.</td></tr>';
  const prod={};
  list.forEach(o=>(o.detail||[]).forEach(d=>{
    const k=String(d.pid||d.name||'');if(!k)return;
    const p=prod[k]||(prod[k]={name:String(d.name||''),qty:0,rev:0,pid:String(d.pid||'')});
    p.qty+=Number(d.qty)||0;p.rev+=(Number(d.price)||0)*(Number(d.qty)||0);
  }));
  const top=Object.keys(prod).map(k=>prod[k]).sort((a,b)=>b.qty-a.qty).slice(0,10);
  const topRows=top.length?top.map(p=>`<tr><td><b>${esc(p.name)}</b></td><td>${fmtQty(p.qty)}</td>
      <td style="text-align:right">${money(p.rev)}</td>
      <td style="text-align:right">${p.pid?`<button class="link-btn" data-action="rep-drill:prod|${esc(p.pid)}">Transaksi</button>`:'—'}</td></tr>`).join('')
    :'<tr><td colspan="4" class="empty-state">Belum ada item terjual pada periode ini.</td></tr>';
  const ch=channelStats(list);
  const csv=[['laporan','penjualan'],['periode',range.label+' ('+range.from+' s/d '+range.to+')'],[],
    ['tanggal','jumlah_transaksi','pendapatan','hpp','laba_kotor']];
  dayKeys.forEach(d=>{
    const arr=days[d],rev=arr.reduce((n,o)=>n+parseRp(o.total),0),cg=Math.round(arr.reduce((n,o)=>n+orderCogs(o),0));
    csv.push([d,arr.length,rev,cg,rev-cg]);
  });
  csv.push([],['produk','terjual','pendapatan']);
  top.forEach(p=>csv.push([p.name,p.qty,p.rev]));
  return{
    stats:[
      repStat('Pendapatan',money(revenue),range.label,'↗',list.length+' transaksi'),
      repStat('HPP terjual',money(cogs),revenue?Math.round(cogs/Math.max(1,revenue)*100)+'% dari pendapatan':'—','↘',''),
      repStat('Laba kotor',money(revenue-cogs),revenue?'margin '+Math.round((revenue-cogs)/Math.max(1,revenue)*100)+'%':'—','⌁',revenue-cogs>=0?'positif':'rugi'),
      repStat('Rata-rata transaksi',money(list.length?Math.round(revenue/list.length):0),'per pesanan','▤','')
    ],
    panels:[
      `<div class="panel"><div class="panel-head"><div><div class="panel-title">Pendapatan per hari</div>
        <div class="panel-caption">${range.label} · maksimal 14 hari terakhir</div></div>
        <div class="hint-inline">${money(revenue)}</div></div>${repBars(series)}</div>`,
      `<div class="panel"><div class="panel-head"><div><div class="panel-title">Rincian harian</div>
        <div class="panel-caption">Klik "Lihat transaksi" untuk membuka pesanan sumbernya</div></div></div>
        <div class="table-wrap"><table><thead><tr><th>Tanggal</th><th>Transaksi</th><th style="text-align:right">Pendapatan</th><th style="text-align:right">HPP</th><th style="text-align:right">Laba kotor</th><th style="text-align:right">Drill-down</th></tr></thead>
        <tbody>${dayRows}</tbody></table></div></div>`,
      `<div class="panel"><div class="panel-head"><div><div class="panel-title">Produk terlaris</div>
        <div class="panel-caption">Dihitung dari detail item setiap pesanan</div></div>
        <button class="link-btn" data-page="reports">↻</button></div>
        <div class="table-wrap"><table><thead><tr><th>Produk</th><th>Terjual</th><th style="text-align:right">Pendapatan</th><th style="text-align:right">Drill-down</th></tr></thead>
        <tbody>${topRows}</tbody></table></div></div>`,
      `<div class="panel"><div class="panel-head"><div><div class="panel-title">Penjualan per channel</div>
        <div class="panel-caption">QR self-service · POS walk-in · reservasi</div></div></div>
        <div class="table-wrap"><table><thead><tr><th>Channel</th><th>Pesanan</th><th style="text-align:right">Nilai</th><th style="text-align:right">Porsi</th></tr></thead><tbody>
        ${ch.map(c=>`<tr><td>${esc(c.name)}</td><td>${c.count}</td><td style="text-align:right">${money(c.value)}</td><td style="text-align:right">${c.share}%</td></tr>`).join('')}
        </tbody></table></div></div>`
    ],
    csv:csv
  };
}
/* ---------- 2. Laporan persediaan ---------- */
function reportInventory(range){
  const logs=(store.stockLog||[]).filter(e=>inPeriod(String(e.day||dayKeyOf(e.t)),range.from,range.to));
  const byInv={};
  logs.forEach(e=>{
    const k=String(e.invId);
    const b=byInv[k]||(byInv[k]={invId:k,masuk:0,keluar:0,nilaiKeluar:0,n:0});
    const q=Number(e.qty)||0;
    if(q>0)b.masuk+=q;else b.keluar+=Math.abs(q);
    if(q<0)b.nilaiKeluar+=Math.abs(q)*(Number(e.cost)||0);
    b.n++;
  });
  const rows=Object.keys(byInv).map(k=>byInv[k]).sort((a,b)=>b.nilaiKeluar-a.nilaiKeluar).map(b=>{
    const x=invById(b.invId);
    const st=x?invStatus(x):{label:'—',cls:'preparing'};
    return `<tr><td><b>${esc(x?x.name:'Bahan terhapus')}</b><span class="subcell">${esc(x?x.unit:'')}</span></td>
      <td>${x?fmtQty(x.stock)+' '+esc(x.unit):'—'}</td>
      <td style="text-align:right">${fmtQty(b.masuk)}</td>
      <td style="text-align:right">${fmtQty(b.keluar)}</td>
      <td style="text-align:right">${money(b.nilaiKeluar)}</td>
      <td>${b.n} mutasi</td>
      <td>${x?`<span class="status ${st.cls}">${st.label}</span>`:'—'}</td>
      <td style="text-align:right"><button class="link-btn" data-action="rep-drill:inv|${esc(b.invId)}">Mutasi</button></td></tr>`;
  }).join('');
  const low=invLow();
  const exp=store.inventory.filter(x=>x.expiry&&String(x.expiry)<dayKey());
  const masukVal=logs.filter(e=>(Number(e.qty)||0)>0).reduce((n,e)=>n+(Number(e.qty)||0)*(Number(e.cost)||0),0);
  const keluarVal=logs.filter(e=>(Number(e.qty)||0)<0).reduce((n,e)=>n+Math.abs(Number(e.qty)||0)*(Number(e.cost)||0),0);
  const csv=[['laporan','persediaan'],['periode',range.label+' ('+range.from+' s/d '+range.to+')'],[],
    ['bahan','stok_sekarang','satuan','masuk','keluar','nilai_pemakaian','status']];
  Object.keys(byInv).forEach(k=>{
    const b=byInv[k],x=invById(b.invId);
    csv.push([x?x.name:b.invId,x?x.stock:'',x?x.unit:'',b.masuk,b.keluar,Math.round(b.nilaiKeluar),x?invStatus(x).label:'']);
  });
  return{
    stats:[
      repStat('Nilai persediaan',money(invValue()),store.inventory.length+' jenis bahan','▧',''),
      repStat('Barang masuk',money(masukVal),logs.filter(e=>(Number(e.qty)||0)>0).length+' mutasi masuk','↓',range.label),
      repStat('Barang keluar',money(keluarVal),logs.filter(e=>(Number(e.qty)||0)<0).length+' mutasi keluar','↑',''),
      repStat('Perlu perhatian',low.length+' menipis',exp.length+' kedaluwarsa','⚠',(low.length+exp.length)?'segera tindaklanjuti':'semua aman')
    ],
    panels:[
      `<div class="panel"><div class="panel-head"><div><div class="panel-title">Mutasi per bahan</div>
        <div class="panel-caption">${logs.length} perubahan stok pada ${range.label} · sumber transaksi tercatat</div></div>
        <button class="link-btn" data-page="inventory">Buka Persediaan →</button></div>
        <div class="table-wrap"><table><thead><tr><th>Bahan</th><th>Stok kini</th><th style="text-align:right">Masuk</th><th style="text-align:right">Keluar</th><th style="text-align:right">Nilai pemakaian</th><th>Riwayat</th><th>Status</th><th style="text-align:right">Drill-down</th></tr></thead>
        <tbody>${rows||'<tr><td colspan="8" class="empty-state">Belum ada mutasi stok pada periode ini.</td></tr>'}</tbody></table></div></div>`,
      `<div class="panel"><div class="panel-head"><div><div class="panel-title">Bahan menipis &amp; kedaluwarsa</div>
        <div class="panel-caption">Peringatan otomatis dari stok minimum dan tanggal kedaluwarsa</div></div>
        <button class="link-btn" data-page="inventory">Kelola →</button></div>
        <div class="table-wrap"><table><thead><tr><th>Bahan</th><th>Stok</th><th>Minimum</th><th>Kedaluwarsa</th><th>Status</th></tr></thead><tbody>
        ${(low.concat(exp.filter(x=>low.indexOf(x)<0))).slice(0,12).map(x=>`<tr><td><b>${esc(x.name)}</b></td>
          <td>${fmtQty(x.stock)} ${esc(x.unit)}</td><td>${fmtQty(x.min)} ${esc(x.unit)}</td>
          <td>${x.expiry?fmtDate(x.expiry):'—'}</td><td><span class="status ${invStatus(x).cls}">${invStatus(x).label}</span></td></tr>`).join('')
          ||'<tr><td colspan="5" class="empty-state">Semua bahan aman.</td></tr>'}</tbody></table></div></div>`
    ],
    csv:csv
  };
}
/* ---------- 3. Laporan HPP / resep ---------- */
function reportHpp(range){
  const list=repOrders(range);
  const sold={};
  list.forEach(o=>(o.detail||[]).forEach(d=>{
    const k=String(d.pid||d.name||'');if(!k)return;
    const s=sold[k]||(sold[k]={qty:0,rev:0,cogs:0,miss:0});
    const q=Number(d.qty)||0;
    s.qty+=q;s.rev+=(Number(d.price)||0)*q;
    /* HPP terjual memakai snapshot COGS per baris pesanan; pesanan lama tanpa
       snapshot dihitung dari resep aktif (sama seperti orderCogs). */
    if(typeof d.cogs==='number'&&isFinite(d.cogs))s.cogs+=d.cogs;else s.miss+=q;
  }));
  const rows=products.length?products.map(p=>{
    const r=recipeOf(p.id);
    const y=recipeYield(r);
    const total=r?bomCost(r):0;
    const per=total/y;
    const price=Number(p.price)||0;
    const s=sold[p.id]||{qty:0,rev:0,cogs:0,miss:0};
    const cogs=Math.round(s.cogs+per*s.miss);
    return `<tr><td><b>${esc(p.name)}</b><span class="subcell">${r?(r.items.length+' baris resep'+(y>1?' · '+y+' porsi':'')):'<span class="status cancelled">tanpa resep</span>'}</span></td>
      <td style="text-align:right">${money(per)}</td>
      <td style="text-align:right">${money(price)}</td>
      <td style="text-align:right">${price?money(price-per):'—'}</td>
      <td>${price?`<span class="status ${per/price>0.5?'cancelled':per/price>0.3?'pending':'ready'}">${Math.round(per/price*100)}%</span>`:'—'}</td>
      <td style="text-align:right">${fmtQty(s.qty)}</td>
      <td style="text-align:right">${money(cogs)}</td>
      <td style="text-align:right">${money(s.rev-cogs)}</td>
      <td style="text-align:right">${s.qty?`<button class="link-btn" data-action="rep-drill:prod|${esc(p.id)}">Transaksi</button>`:'—'}</td></tr>`;
  }).join(''):'<tr><td colspan="9" class="empty-state">Belum ada produk. Tambahkan menu dulu di halaman <b>Menu &amp; produk</b>.</td></tr>';
  const withRecipe=products.filter(p=>recipeOf(p.id)).length;
  const avgFc=withRecipe?Math.round(products.filter(p=>recipeOf(p.id)&&Number(p.price)>0)
    .reduce((n,p)=>n+((bomCost(recipeOf(p.id))/recipeYield(recipeOf(p.id)))/(Number(p.price)||1))*100,0)/Math.max(1,products.filter(p=>recipeOf(p.id)&&Number(p.price)>0).length)):0;
  const csv=[['laporan','hpp_resep'],['periode',range.label+' ('+range.from+' s/d '+range.to+')'],[],
    ['produk','hpp_per_porsi','harga_jual','laba_kotor','food_cost_pct','terjual','hpp_terjual','laba_perioda']];
  products.forEach(p=>{
    const r=recipeOf(p.id);const per=r?bomCost(r)/recipeYield(r):0;
    const s=sold[p.id]||{qty:0,rev:0,cogs:0,miss:0};
    const hc=Math.round(s.cogs+per*s.miss);
    csv.push([p.name,Math.round(per),p.price,Math.round((Number(p.price)||0)-per),
      p.price?Math.round(per/(Number(p.price)||1)*100):'',s.qty,hc,Math.round(s.rev-hc)]);
  });
  const hppSold=Math.round(products.reduce((n,p)=>{
    const s=sold[p.id];if(!s)return n;
    const r=recipeOf(p.id);
    return n+s.cogs+(r?bomCost(r)/recipeYield(r):0)*s.miss;
  },0));
  return{
    stats:[
      repStat('Produk ber-resep',withRecipe+' / '+products.length,'terhubung ke persediaan','✓',products.length-withRecipe+' belum'),
      repStat('Rata-rata food cost',avgFc+'%',avgFc>50?'⚠ di atas 50%':'ideal < 30%','⌁',''),
      repStat('HPP terjual periode ini',money(hppSold),'snapshot per transaksi','↘',range.label),
      repStat('Bahan tersedia',store.inventory.length+' jenis',money(invValue())+' nilai','▧','')
    ],
    panels:[
      `<div class="panel"><div class="panel-head"><div><div class="panel-title">HPP per produk</div>
        <div class="panel-caption">Harga beli terbaru dari Persediaan · transaksi lama memakai snapshot COGS</div></div>
        <button class="link-btn" data-page="recipes">Kelola resep →</button></div>
        <div class="table-wrap"><table><thead><tr><th>Produk</th><th style="text-align:right">HPP/ps</th><th style="text-align:right">Harga jual</th><th style="text-align:right">Laba kotor</th><th>Food cost</th><th style="text-align:right">Terjual</th><th style="text-align:right">HPP terjual</th><th style="text-align:right">Laba periode</th><th style="text-align:right">Drill-down</th></tr></thead>
        <tbody>${rows}</tbody></table></div>
        <div class="hint">Food cost % = HPP per porsi ÷ harga jual. Kolom <b>HPP terjual</b> &amp; <b>Laba periode</b> memakai snapshot COGS tiap transaksi — harga beli/resep berubah tidak mengubah angka transaksi lama. Ubah komposisi resep di halaman <b>Resep / BOM</b> — perubahan tercatat di riwayat resep.</div></div>`
    ],
    csv:csv
  };
}
/* ---------- 4. Laporan pengadaan ---------- */
function reportProc(range){
  const pos=purchaseOrders().filter(po=>inPeriod(String(po.receivedAt?dayKeyOf(po.receivedAt):po.date||''),range.from,range.to)
    ||inPeriod(String(po.date||''),range.from,range.to));
  const ordered=pos.reduce((n,po)=>n+poTotal(po),0);
  const received=pos.reduce((n,po)=>n+poRecvValue(po),0);
  const paid=pos.reduce((n,po)=>n+poPaid(po),0);
  const due=pos.reduce((n,po)=>n+poDue(po),0);
  const rows=pos.length?pos.slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))).map(po=>`<tr>
      <td><b>${esc(po.no||po.id)}</b><span class="subcell">${(po.items||[]).length} barang</span></td>
      <td>${esc(po.supplierName||'Tanpa pemasok')}</td><td>${fmtDate(po.date||'')}</td>
      <td style="text-align:right">${money(poTotal(po))}</td>
      <td style="text-align:right">${money(poRecvValue(po))}</td>
      <td style="text-align:right">${money(poPaid(po))}</td>
      <td style="text-align:right">${money(poDue(po))}</td>
      <td>${poBadge(po)}</td>
      <td style="text-align:right"><button class="link-btn" data-action="rep-drill:po|${esc(String(po.id))}">Detail</button></td></tr>`).join('')
    :'<tr><td colspan="9" class="empty-state">Belum ada purchase order pada periode ini.</td></tr>';
  const bySup={};
  pos.forEach(po=>{
    const k=String(po.supplierId||po.supplierName||'tanpa');
    const b=bySup[k]||(bySup[k]={name:po.supplierName||'Tanpa pemasok',n:0,recv:0,paid:0});
    b.n++;b.recv+=poRecvValue(po);b.paid+=poPaid(po);
  });
  const supRows=Object.keys(bySup).map(k=>bySup[k]).sort((a,b)=>b.recv-a.recv).map(b=>
    `<tr><td><b>${esc(b.name)}</b></td><td>${b.n} PO</td><td style="text-align:right">${money(b.recv)}</td><td style="text-align:right">${money(b.paid)}</td></tr>`).join('')
    ||'<tr><td colspan="4" class="empty-state">Belum ada pengadaan pada periode ini.</td></tr>';
  const prs=purchaseRequests().filter(p=>inPeriod(String(p.date||''),range.from,range.to));
  const csv=[['laporan','pengadaan'],['periode',range.label+' ('+range.from+' s/d '+range.to+')'],[],
    ['no_po','pemasok','tanggal','dipesan','diterima_nilai','terbayar','sisa_utang','status']];
  pos.forEach(po=>csv.push([po.no||po.id,po.supplierName||'',po.date||'',Math.round(poTotal(po)),
    Math.round(poRecvValue(po)),Math.round(poPaid(po)),poDue(po),poState(po)]));
  return{
    stats:[
      repStat('Purchase order',pos.length+' PO',range.label,'⇄',pos.filter(p=>poState(p)==='draft').length+' masih draft'),
      repStat('Nilai dipesan',money(ordered),pos.reduce((n,p)=>n+(p.items||[]).length,0)+' baris barang','◈',''),
      repStat('Sudah diterima',money(received),ordered?Math.round(received/Math.max(1,ordered)*100)+'% dari pesanan':'—','✓','stok sudah bertambah'),
      repStat('Sisa utang',money(due),paid+' terbayar','⌁',due?'belum lunas':'lunas semua')
    ],
    panels:[
      `<div class="panel"><div class="panel-head"><div><div class="panel-title">Purchase order pada ${range.label}</div>
        <div class="panel-caption">Klik Detail untuk membuka penerimaan &amp; pembayaran</div></div>
        <button class="link-btn" data-page="procurement">Buka Pengadaan →</button></div>
        <div class="table-wrap"><table><thead><tr><th>No. PO</th><th>Pemasok</th><th>Tanggal</th><th style="text-align:right">Dipesan</th><th style="text-align:right">Diterima</th><th style="text-align:right">Terbayar</th><th style="text-align:right">Sisa</th><th>Status</th><th style="text-align:right">Drill-down</th></tr></thead>
        <tbody>${rows}</tbody></table></div></div>`,
      `<div class="dashboard-grid">
        <div class="panel"><div class="panel-head"><div><div class="panel-title">Per pemasok</div><div class="panel-caption">Nilai penerimaan &amp; pembayaran</div></div></div>
          <div class="table-wrap"><table><thead><tr><th>Pemasok</th><th>PO</th><th style="text-align:right">Diterima</th><th style="text-align:right">Terbayar</th></tr></thead><tbody>${supRows}</tbody></table></div></div>
        <div class="panel"><div class="panel-head"><div><div class="panel-title">Permintaan beli (PR)</div><div class="panel-caption">Rencana pembelian pada periode ini</div></div></div>
          <div class="table-wrap"><table><thead><tr><th>No. PR</th><th>Tanggal</th><th style="text-align:right">Estimasi</th><th>Status</th></tr></thead><tbody>
          ${prs.length?prs.map(p=>`<tr><td><b>${esc(p.no||p.id)}</b></td><td>${fmtDate(p.date||'')}</td><td style="text-align:right">${money(prTotal(p))}</td><td>${prBadge(p)}</td></tr>`).join('')
            :'<tr><td colspan="4" class="empty-state">Tidak ada PR pada periode ini.</td></tr>'}</tbody></table></div></div>
      </div>`
    ],
    csv:csv
  };
}
/* ---------- 5. Laporan keuangan ---------- */
function reportFinance(range){
  const j=repJournal(range);
  let debit=0,credit=0;
  j.forEach(e=>(e.lines||[]).forEach(l=>{debit+=Number(l.debit)||0;credit+=Number(l.credit)||0}));
  const pendapatan=j.filter(e=>String(e.date)>=range.from).reduce((n,e)=>n+(e.lines||[]).filter(l=>l.acc==='4100').reduce((m,l)=>m-(Number(l.credit)||0)+(Number(l.debit)||0),0),0);
  const hpp=j.reduce((n,e)=>n+(e.lines||[]).filter(l=>l.acc==='5100').reduce((m,l)=>m+(Number(l.debit)||0)-(Number(l.credit)||0),0),0);
  const beban=j.reduce((n,e)=>n+(e.lines||[]).filter(l=>{const a=COA.find(c=>c.code===l.acc);return a&&a.cat==='Beban'}).reduce((m,l)=>m+(Number(l.debit)||0)-(Number(l.credit)||0),0),0);
  const revenue=Math.max(0,pendapatan);
  const accRows=COA.map(a=>{
    let d=0,c=0;
    j.forEach(e=>(e.lines||[]).forEach(l=>{if(l.acc===a.code){d+=Number(l.debit)||0;c+=Number(l.credit)||0}}));
    if(!d&&!c)return '';
    const bal=/^[234]/.test(a.code)?c-d:d-c;
    return `<tr><td class="account">${coaLabel(a.code)}</td><td>${a.cat}</td>
      <td class="amount" style="text-align:right">${money(d)}</td>
      <td class="amount" style="text-align:right">${money(c)}</td>
      <td class="amount" style="text-align:right"><b>${money(Math.abs(bal))}</b>${bal<0?' <small>(kredit)</small>':''}</td>
      <td style="text-align:right"><button class="link-btn" data-action="rep-drill:acc|${a.code}">Entri</button></td></tr>`;
  }).join('')||'<tr><td colspan="6" class="empty-state">Tidak ada jurnal pada periode ini.</td></tr>';
  const csv=[['laporan','keuangan'],['periode',range.label+' ('+range.from+' s/d '+range.to+')'],[],
    ['pendapatan','hpp','beban','laba_bersih','debit','kredit'],
    [Math.round(revenue),Math.round(hpp),Math.round(beban),Math.round(revenue-hpp-beban),Math.round(debit),Math.round(credit)],[],
    ['akun','nama','debit','kredit','saldo']];
  COA.forEach(a=>{
    let d=0,c=0;
    j.forEach(e=>(e.lines||[]).forEach(l=>{if(l.acc===a.code){d+=Number(l.debit)||0;c+=Number(l.credit)||0}}));
    if(d||c)csv.push([a.code,a.name,d,c,/^[234]/.test(a.code)?c-d:d-c]);
  });
  const series=(()=>{const g={};j.forEach(e=>{const k=String(e.date||'');g[k]=(g[k]||0)+0});
    const days=[...new Set(j.map(e=>String(e.date||'')))].sort().slice(-14);
    return days.map(d=>({l:fmtDate(d),s:d.slice(8,10),v:j.filter(e=>String(e.date)===d).reduce((n,e)=>n+(e.lines||[]).reduce((m,l)=>m+(Number(l.debit)||0),0),0)}));})();
  return{
    stats:[
      repStat('Pendapatan',money(revenue),range.label,'↗',j.length+' entri jurnal'),
      repStat('HPP',money(hpp),revenue?Math.round(hpp/Math.max(1,revenue)*100)+'% dari pendapatan':'—','↘',''),
      repStat('Beban operasional',money(beban),j.filter(e=>(e.lines||[]).some(l=>{const a=COA.find(c=>c.code===l.acc);return a&&a.cat==='Beban'})).length+' entri beban','⌁',''),
      repStat('Laba bersih',money(revenue-hpp-beban),revenue?'margin '+Math.round((revenue-hpp-beban)/Math.max(1,revenue)*100)+'%':'—',revenue-hpp-beban>=0?'✓':'!',revenue-hpp-beban>=0?'laba':'rugi')
    ],
    panels:[
      `<div class="panel"><div class="panel-head"><div><div class="panel-title">Pergerakan jurnal per hari</div>
        <div class="panel-caption">Total debit per tanggal pada ${range.label}</div></div>
        <div class="hint-inline">D ${money(debit)} · K ${money(credit)}</div></div>${repBars(series)}</div>`,
      `<div class="panel"><div class="panel-head"><div><div class="panel-title">Buku besar periode</div>
        <div class="panel-caption">Klik "Entri" untuk melihat jurnal sumber setiap akun</div></div>
        <button class="link-btn" data-page="finance">Buka Keuangan →</button></div>
        <div class="table-wrap"><table class="ledger"><thead><tr><th>Akun</th><th>Kategori</th><th style="text-align:right">Debit</th><th style="text-align:right">Kredit</th><th style="text-align:right">Saldo</th><th style="text-align:right">Drill-down</th></tr></thead>
        <tbody>${accRows}</tbody></table></div>
        <div class="ledger-foot"><span>Neraca percobaan periode</span><b>${Math.round(debit)===Math.round(credit)?'✓ Debit = Kredit':'⚠ Selisih '+money(Math.abs(debit-credit))}</b></div></div>`
    ],
    csv:csv
  };
}
function buildReport(){
  const range=repRange();
  if(repState.type==='inventory')return reportInventory(range);
  if(repState.type==='hpp')return reportHpp(range);
  if(repState.type==='procurement')return reportProc(range);
  if(repState.type==='finance')return reportFinance(range);
  return reportSales(range);
}
function reportsPage(){
  const canExport=window.canPerm('reports','export')||window.canPerm('accounting','export');
  const rep=buildReport();
  const range=repRange();
  const typeChips=REP_TYPES.map(t=>`<button class="filter-chip${repState.type===t.k?' selected':''}" data-action="rep-type:${t.k}">${t.icon} ${t.label}</button>`).join('');
  const perChips=REP_PERIODS.map(p=>`<button class="filter-chip${(!repState.from&&!repState.to&&repState.period===p[0])?' selected':''}" data-action="rep-period:${p[0]}">${p[1]}</button>`).join('');
  return `${heading('Laporan','Semua angka dihitung dari transaksi nyata — filter periode, drill-down ke data sumber, dan ekspor CSV.',
    (canExport?'<button class="btn" data-action="rep-export">↓ Ekspor CSV</button>':'')+'<button class="btn" data-action="rep-reset">↻ Reset</button>')}
  <div class="panel" style="margin-bottom:14px">
    <div class="inv-log-tools" style="padding-top:14px">
      <span class="hint-inline">Jenis laporan:</span>${typeChips}
      <span class="hint-inline" style="margin-left:8px">Periode:</span>${perChips}
      <label class="filter-inline">Dari <input class="input input-sm" type="date" id="repFrom" value="${esc(repState.from)}"></label>
      <label class="filter-inline">Sampai <input class="input input-sm" type="date" id="repTo" value="${esc(repState.to)}"></label>
      <span class="hint-inline">${esc(range.label)} · ${range.from} → ${range.to}</span>
    </div>
  </div>
  <div class="stats-grid">${rep.stats.join('')}</div>
  ${rep.panels.join('')}`;
}
/* ---------- Drill-down: buka transaksi sumber di balik angka laporan ---------- */
function openRepDrill(type,key){
  if(type==='order'){
    const list=historyOrders().filter(o=>o.cls!=='cancelled'&&o.cls!=='scheduled'&&orderDay(o)===String(key));
    const rows=list.map(o=>`<tr><td>${esc(String(o.id))}<span class="subcell">${esc(o.guest||'')}</span></td>
      <td>${esc(o.items||'')}</td><td>${esc(o.method||o.type||'')}</td>
      <td class="amount" style="text-align:right">${money(parseRp(o.total))}</td>
      <td class="amount" style="text-align:right">${money(orderCogs(o))}</td>
      <td><span class="status ${o.cls}">${esc(o.status||'')}</span></td></tr>`).join('');
    openModal(`<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">▤</span><div><b>Transaksi ${fmtDate(key)}</b><small>${list.length} pesanan · pendapatan ${money(list.reduce((n,o)=>n+parseRp(o.total),0))}</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
      <div class="table-wrap"><table><thead><tr><th>Pesanan</th><th>Item</th><th>Metode</th><th style="text-align:right">Pendapatan</th><th style="text-align:right">HPP</th><th>Status</th></tr></thead><tbody>${rows||'<tr><td colspan="6" class="empty-state">Tidak ada transaksi.</td></tr>'}</tbody></table></div>
      <div class="modal-actions"><button class="btn" data-action="close-modal">Tutup</button></div>`);
    return;
  }
  if(type==='prod'||type==='hpp'){
    const p=productById(key);
    const list=repOrders(repRange()).filter(o=>(o.detail||[]).some(d=>String(d.pid)===String(key)));
    const qty=list.reduce((n,o)=>n+(o.detail||[]).filter(d=>String(d.pid)===String(key)).reduce((m,d)=>m+(Number(d.qty)||0),0),0);
    /* HPP baris: snapshot d.cogs bila ada; pesanan lama memakai resep aktif */
    const rr=recipeOf(p?p.id:key);
    const per=rr?bomCost(rr)/recipeYield(rr):0;
    const lineCogs=d=>{
      if(typeof d.cogs==='number'&&isFinite(d.cogs))return d.cogs;
      /* pesanan lama: pakai resep varian baris itu bila ada (per-varian) */
      const rv=recipeOfVariant(key,d.variant||'')||rr;
      return (rv?bomCost(rv)/recipeYield(rv):0)*(Number(d.qty)||0);
    };
    const rows=list.map(o=>{
      const lines=(o.detail||[]).filter(d=>String(d.pid)===String(key));
      const q=lines.reduce((m,d)=>m+(Number(d.qty)||0),0);
      return `<tr><td>${esc(String(o.id))}</td><td>${fmtDate(orderDay(o))}</td><td>${esc(o.guest||'')}</td>
        <td style="text-align:right">${fmtQty(q)}</td>
        <td class="amount" style="text-align:right">${money(lines.reduce((m,d)=>m+(Number(d.price)||0)*(Number(d.qty)||0),0))}</td>
        <td class="amount" style="text-align:right">${money(Math.round(lines.reduce((m,d)=>m+lineCogs(d),0)))}</td></tr>`;
    }).join('');
    openModal(`<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">✽</span><div><b>Penjualan — ${esc(p?p.name:key)}</b><small>${list.length} pesanan · ${fmtQty(qty)} terjual pada ${repRange().label}</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
      <div class="table-wrap"><table><thead><tr><th>Pesanan</th><th>Tanggal</th><th>Pelanggan</th><th style="text-align:right">Qty</th><th style="text-align:right">Nilai</th><th style="text-align:right">HPP (snapshot)</th></tr></thead><tbody>${rows||'<tr><td colspan="6" class="empty-state">Belum ada penjualan produk ini pada periode tersebut.</td></tr>'}</tbody></table></div>
      <div class="modal-actions"><button class="btn" data-action="close-modal">Tutup</button></div>`);
    return;
  }
  if(type==='inv'){
    const x=invById(key);
    const range=repRange();
    const logs=(store.stockLog||[]).filter(e=>String(e.invId)===String(key)&&inPeriod(String(e.day||dayKeyOf(e.t)),range.from,range.to))
      .sort((a,b)=>(Number(b.t)||0)-(Number(a.t)||0));
    const rows=logs.map(e=>`<tr><td>${fmtDate(e.day||dayKeyOf(e.t))}</td>
      <td>${esc(INV_LOG_LABEL[e.kind]||e.kind||'—')}</td>
      <td style="text-align:right">${(Number(e.qty)||0)<0?'−':'+'}${fmtQty(Math.abs(Number(e.qty)||0))}</td>
      <td style="text-align:right">${fmtQty(e.before==null?0:e.before)} → ${fmtQty(e.after==null?0:e.after)}</td>
      <td>${esc(e.ref||'—')}</td><td>${esc(e.by||'—')}</td></tr>`).join('');
    openModal(`<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">▧</span><div><b>Mutasi — ${esc(x?x.name:'Bahan')}</b><small>${logs.length} perubahan · ${range.label}</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
      <div class="table-wrap"><table><thead><tr><th>Tanggal</th><th>Jenis</th><th style="text-align:right">Jumlah</th><th style="text-align:right">Stok</th><th>Sumber</th><th>Pelaku</th></tr></thead><tbody>${rows||'<tr><td colspan="6" class="empty-state">Tidak ada mutasi pada periode ini.</td></tr>'}</tbody></table></div>
      <div class="modal-actions"><button class="btn" data-action="close-modal">Tutup</button></div>`);
    return;
  }
  if(type==='po'){openPo(key);return}
  if(type==='acc'){
    const a=COA.find(c=>c.code===String(key));
    const list=repJournal(repRange()).filter(e=>(e.lines||[]).some(l=>l.acc===String(key)));
    const rows=list.map(e=>{
      const line=(e.lines||[]).find(l=>l.acc===String(key))||{};
      return `<tr><td>${esc(e.date||'')}</td><td class="account">${esc(e.memo||'')}</td>
        <td class="amount" style="text-align:right">${money(Number(line.debit)||0)}</td>
        <td class="amount" style="text-align:right">${money(Number(line.credit)||0)}</td>
        <td><span class="status ${e.source==='auto'?'ready':'preparing'}">${e.source==='auto'?'Otomatis':'Manual'}</span></td></tr>`;
    }).join('');
    openModal(`<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">⌁</span><div><b>${esc(coaLabel(key))}</b><small>${list.length} entri pada ${repRange().label}</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>
      <div class="table-wrap"><table class="ledger"><thead><tr><th>Tanggal</th><th>Keterangan</th><th style="text-align:right">Debit</th><th style="text-align:right">Kredit</th><th>Sumber</th></tr></thead><tbody>${rows||'<tr><td colspan="5" class="empty-state">Tidak ada entri pada periode ini.</td></tr>'}</tbody></table></div>
      <div class="modal-actions"><button class="btn" data-action="close-modal">Tutup</button></div>`);
    return;
  }
  toast('Drill-down tidak tersedia.');
}
function repExport(){
  if(!window.canPerm('reports','export')&&!window.canPerm('accounting','export')){toast('Role Anda tidak punya izin ekspor laporan.');return}
  const rep=buildReport();
  repDownload('laporan-'+repState.type+'-'+dayKey()+'.csv',rep.csv);
}
/* =========================================================
   Pengaturan · foto profil · tautan akun · nama restoran
   Semua data disimpan lokal (localStorage) lalu disinkronkan ke server
   mengikuti email yang login (lihat core/sync.js).
   ========================================================= */
const STORE_KEY='restaurant-os:v1';
const DATE_LABEL=(function(){
  const d=new Date();
  const hari=['MINGGU','SENIN','SELASA','RABU','KAMIS','JUMAT','SABTU'][d.getDay()];
  const bulan=['JANUARI','FEBRUARI','MARET','APRIL','MEI','JUNI','JULI','AGUSTUS','SEPTEMBER','OKTOBER','NOVEMBER','DESEMBER'][d.getMonth()];
  return hari+', '+d.getDate()+' '+bulan+' '+d.getFullYear();
})();
const DEFAULTS={restaurantName:'Rasa & Rona',restaurantLocation:'Jakarta Selatan',brandName:'',ownerName:'Raka Adinata',ownerRole:'Owner',avatar:'',lat:'',lng:'',accounts:{},theme:'espresso',isOpen:true,
  tables:DEFAULT_TABLES.map(t=>Object.assign({},t)),
  orders:SEED_ORDERS.map(o=>Object.assign({},o)),
  archive:[],
  products:DEFAULT_PRODUCTS.map(p=>Object.assign({},p,{variants:(p.variants||[]).slice()})),
  reservations:[
    {id:'r1',name:'Nadia Putri',date:'2026-09-24',time:'12:30',table:12,guests:4,status:'ready'},
    {id:'r2',name:'Aditya Prakoso',date:'2026-09-24',time:'13:00',table:4,guests:2,status:'ready'},
    {id:'r3',name:'Citra Maheswari',date:'2026-09-24',time:'13:30',table:8,guests:6,status:'preparing'},
    {id:'r4',name:'Rizky Ramadhan',date:'2026-09-24',time:'14:00',table:2,guests:3,status:'ready'},
    {id:'r5',name:'Salsabila Putri',date:'2026-09-24',time:'15:00',table:15,guests:5,status:'preparing'},
    {id:'r6',name:'Kevin Wijaya',date:'2026-09-25',time:'18:30',table:6,guests:2,status:'ready'}
  ],
  inventory:[
    {id:'i1',name:'Biji kopi Arabika',cat:'Kopi',unit:'kg',stock:1.2,min:2,cost:160000},
    {id:'i2',name:'Susu segar',cat:'Dairy',unit:'liter',stock:5,min:8,cost:17000},
    {id:'i3',name:'Sirup gula aren',cat:'Sirup',unit:'liter',stock:2.4,min:3,cost:45000},
    {id:'i4',name:'Beras pandan wangi',cat:'Bahan utama',unit:'kg',stock:18,min:5,cost:18000},
    {id:'i5',name:'Ayam fillet',cat:'Protein',unit:'kg',stock:12,min:5,cost:48000},
    {id:'i6',name:'Matcha powder',cat:'Teh',unit:'kg',stock:3.5,min:1,cost:300000},
    {id:'i7',name:'Gula pasir',cat:'Bahan dasar',unit:'kg',stock:7,min:2,cost:15000},
    {id:'i8',name:'Cup plastik 16oz',cat:'Kemasan',unit:'pcs',stock:240,min:100,cost:1200}
  ],
  recipes:[
    {id:'rc1',productId:'p1',items:[{invId:'i1',qty:0.02},{invId:'i2',qty:0.2},{invId:'i3',qty:0.03},{invId:'i7',qty:0.02}]},
    {id:'rc2',productId:'p2',items:[{invId:'i6',qty:0.03},{invId:'i2',qty:0.25},{invId:'i7',qty:0.02}]},
    {id:'rc3',productId:'p4',items:[{invId:'i4',qty:0.25},{invId:'i5',qty:0.15}]}
  ], 
  accounting:{journal:[]},
  suppliers:[],
  purchaseRequests:[],
  purchaseOrders:[],
  recipeLog:[],
  stockLog:[]};
const cloneRecords=(list,fallback)=>Array.isArray(list)?list.filter(r=>r&&r.id).map(r=>Object.assign({},r)):(fallback||[]).map(r=>Object.assign({},r));
/* Kondisi "baru": semua data masih kosong (pesanan, arsip, menu, reservasi,
   identitas restoran). Dipakai saat pengunjung pertama kali membuka website
   dan saat Reset Data — jadi tidak perlu repot mereset secara manual. */
function freshStore(){
  return Object.assign({},DEFAULTS,{
    restaurantName:'',restaurantLocation:'',brandName:'',
    ownerName:'',ownerRole:'',avatar:'',lat:'',lng:'',accounts:{},
    orders:[],archive:[],products:[],reservations:[],cart:{},
    tables:DEFAULT_TABLES.map(t=>Object.assign({},t)),
    inventory:[],recipes:[],stockLog:[],accounting:{journal:[]},
    suppliers:[],purchaseRequests:[],purchaseOrders:[],recipeLog:[],
    isOpen:true
  });
}
function loadStore(){try{const raw=localStorage.getItem(STORE_KEY);if(!raw)return freshStore();const data=JSON.parse(raw);const s=Object.assign({},DEFAULTS,data,{accounts:Object.assign({},(data&&data.accounts)||{})});s.reservations=cloneRecords(data.reservations);s.orders=cloneRecords(data.orders);s.archive=cloneRecords(data.archive);s.products=cloneRecords(data.products).map(p=>{p.variants=(p.variants||[]).map(v=>{if(v&&typeof v==='object')return v;const def=DEFAULT_PRODUCTS.find(d=>d.name===p.name);const dv=def?(def.variants||[]).find(x=>variantName(x)===v):null;return dv&&typeof dv==='object'?Object.assign({},dv):{name:String(v||''),price:0}}).filter(v=>v&&v.name);applyCategory(p);return p});
  const prods=s.products;
  const rawCart=(data&&data.cart)||{};
  const cartSaved={};
  Object.keys(rawCart).forEach(k=>{
    const it=rawCart[k];if(!it||!it.pid)return;
    const p=prods.find(x=>x.id===it.pid);if(!p)return;
    let q=parseInt(it.qty,10)||0;
    q=Math.max(0,Math.min(q,p.stock||0));   /* loadStore berjalan sebelum `store` siap — pakai angka mentah */
    if(!q)return;
    cartSaved[k]={pid:it.pid,variant:String(it.variant||''),qty:q,price:Number(it.price)>0?Number(it.price):p.price};
  });
  s.cart=cartSaved;
  /* master meja: data lama tanpa `tables` tetap mendapat default 18 meja.
     Fasilitas (VIP/VVIP/…) & catatannya ikut dipertahankan saat dimuat ulang. */
  s.tables=(Array.isArray(data.tables)&&data.tables.length)
    ?data.tables.filter(t=>t&&Number(t.no)>0).map(t=>{
        const o={no:Number(t.no),capacity:Number(t.capacity)>0?Number(t.capacity):4};
        if(t.facility)o.facility=String(t.facility).slice(0,30);
        if(t.note)o.note=String(t.note).slice(0,120);
        const fee=Number(t.fee);
        if(fee>0)o.fee=Math.min(1e9,Math.round(fee));
        return o;
      })
    :DEFAULT_TABLES.map(t=>Object.assign({},t));
  s.inventory=cloneRecords(data.inventory,DEFAULTS.inventory);
  s.recipes=cloneRecords(data.recipes,DEFAULTS.recipes);
  s.suppliers=cloneRecords(data.suppliers);
  s.purchaseRequests=cloneRecords(data.purchaseRequests);
  s.purchaseOrders=cloneRecords(data.purchaseOrders);
  s.recipeLog=Array.isArray(data.recipeLog)?data.recipeLog.filter(e=>e&&e.id&&e.productId).slice(-500):[];
  s.stockLog=Array.isArray(data.stockLog)?data.stockLog.filter(e=>e&&e.t&&e.invId).slice(-500):[];
  const acc=data&&data.accounting;
  s.accounting={journal:Array.isArray(acc&&acc.journal)?acc.journal.filter(e=>e&&e.id&&Array.isArray(e.lines)).slice(-500):[]};
  return s}catch(e){return freshStore()}}
let store=loadStore();
let orders=store.orders;
products=store.products;
cart=store.cart||{};
let currentPage='overview';
applyTheme();
function saveStore(){try{store.cart=cart;localStorage.setItem(STORE_KEY,JSON.stringify(store));if(window.RasaSync){window.RasaSync.markOwner();window.RasaSync.schedulePush()}return true}catch(e){toast('Penyimpanan browser penuh.');return false}}
/* Simpan otomatis saat tab ditutup / diberalih agar tidak ada data hilang */
if(typeof window!=='undefined'&&window.addEventListener){
  window.addEventListener('beforeunload',()=>{try{store.cart=cart;localStorage.setItem(STORE_KEY,JSON.stringify(store))}catch(e){}});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'){try{store.cart=cart;localStorage.setItem(STORE_KEY,JSON.stringify(store))}catch(e){}}});
}
const initialsOf=name=>{const parts=(name||'').trim().split(/\s+/).filter(Boolean);if(!parts.length)return 'RA';return parts.slice(0,2).map(w=>w[0].toUpperCase()).join('')};
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const firstNameOf=(fallback)=>{const parts=(store.ownerName||'').trim().split(/\s+/).filter(Boolean);if(parts.length)return parts[0];const r=(store.restaurantName||'').trim().split(/\s+/).filter(Boolean);return r.length?r[0]:(fallback||'Anda')};
function brandLabel(){const b=(store.brandName||'').trim();return (store.restaurantName||'').trim()||b||'rasa'}
function greeting(){const h=new Date().getHours();const part=h<11?'pagi':(h<15?'siang':(h<18?'sore':'malam'));return 'Selamat '+part+', '+firstNameOf()+' 👋'}

const RASA_MARK_SVG='<svg class="rasa-mark-svg" viewBox="0 0 256 256" width="22" height="22" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M47 32 H139 A56 56 0 0 1 149 143.1 L195.7 224 H147.7 L101 143.1 H79 V224 H35 V44 A12 12 0 0 1 47 32 Z M79 72 V108 H135 A18 18 0 0 0 135 72 Z"/><circle cx="199" cy="54" r="22" fill="currentColor" opacity="0.72"/></svg>';
function applyBrand(){
  const label=brandLabel();
  const markEl=document.querySelector('.brand-mark');
  const markSrc=(store.avatar||'');
  if(markEl){
    if(markSrc){markEl.innerHTML='<img src="'+markSrc+'" alt="Logo">';markEl.title='Logo '+label}
    else{markEl.innerHTML=RASA_MARK_SVG;markEl.title='Logo '+label}
  }
  const brandEl=document.querySelector('.brand-name');
  if(brandEl){brandEl.innerHTML=esc(label)+'<span class="brand-sub">RESTAURANT OS</span>';brandEl.title=label}
  document.title=label+' — Restaurant OS';
  const pv=document.getElementById('brandPreviewText');if(pv)pv.textContent=label;
  const bpm=document.getElementById('brandPreviewMark');
  if(bpm){if(markSrc){bpm.innerHTML='<img src="'+markSrc+'" alt="Logo">'}else{bpm.innerHTML=RASA_MARK_SVG}}}

function applyIdentity(){
  applyTheme();
  const name=(store.restaurantName||'').trim()||'Tanpa nama';
  const loc=(store.restaurantLocation||'').trim()||'Lokasi belum diatur';
  const owner=(store.ownerName||'').trim()||'Pemilik';
  const role=(store.ownerRole||'').trim()||'Owner';
  /* identitas PRIBADI pengguna yang sedang login: sidebar & bilah atas memakai
     nama tampilan, role, dan foto milik akun tersebut — bukan identitas restoran */
  const u=sessionUser();
  const meName=u?String(u.name||u.email||''):owner;
  const meRole=u?roleName(u.role):role;
  const mePhoto=u?String(u.avatar||''):String(store.avatar||'');
  const ini=initialsOf(meName);
  const branchName=document.querySelector('.branch b');if(branchName)branchName.textContent=name;
  const branchLoc=document.querySelector('.branch small');if(branchLoc)branchLoc.textContent=loc;
  const profName=document.querySelector('.profile b');if(profName)profName.textContent=meName;
  const profRole=document.querySelector('.profile small');if(profRole)profRole.textContent=meRole;
  /* .settings-avatar = LOGO restoran (panel identitas) — tidak pernah foto pribadi */
  document.querySelectorAll('.settings-avatar').forEach(el=>{
    if(store.avatar){el.innerHTML='<img src="'+store.avatar+'" alt="Logo restoran">'}
    else{el.textContent=initialsOf(owner)}
  });
  /* pratinjau foto profil pribadi pada panel Profil Pribadi */
  const pf=document.getElementById('pfAvatarPreview');
  if(pf){
    if(mePhoto){pf.innerHTML='<img src="'+mePhoto+'" alt="Foto profil pribadi">'}
    else{pf.textContent=ini}
  }
  /* .avatar (sidebar) & .top-avatar = identitas pribadi pengguna */
  document.querySelectorAll('.avatar,.top-avatar').forEach(el=>{
    if(mePhoto){el.innerHTML='<img src="'+mePhoto+'" alt="Foto profil">'}
    else{el.textContent=ini}
  });
  const eye=document.querySelector('.eyebrow');if(eye)eye.textContent=name.toUpperCase()+' · '+DATE_LABEL;
  applyBrand();
  applyLocationUI(name,loc);
  const pv=document.getElementById('namePreviewText');if(pv)pv.textContent=name;
  const pvLoc=document.getElementById('namePreviewLoc');if(pvLoc)pvLoc.textContent=loc;
  const greet=document.querySelector('#pageContent h1');if(greet&&currentPage==='overview')greet.textContent=greeting();
  applyStatusUI();
}

/* ---------- Lokasi cabang & Google Maps ---------- */
function validLatLng(){
  const lat=parseFloat(store.lat),lng=parseFloat(store.lng);
  if(!isFinite(lat)||!isFinite(lng))return null;
  if(Math.abs(lat)>90||Math.abs(lng)>180)return null;
  return {lat:lat,lng:lng};
}
function mapsUrl(){const c=validLatLng();return c?'https://www.google.com/maps?q='+c.lat+','+c.lng:''}
function openMaps(){
  const c=validLatLng();
  if(!c){toast('Koordinat belum diatur. Silakan isi di menu Pengaturan → Lokasi.');return}
  window.open(mapsUrl(),'_blank','noopener');
}
/* ---------- Status restoran: BUKA / TUTUP ----------
   Status disimpan pemilik di perangkat ini (localStorage). Karena website ini
   statis, status "dikirim" ke pelanggan lewat parameter link:
   https://…/?status=buka  atau  https://…/?status=tutup
   Pelanggan yang membuka link langsung melihat keterangan BUKA / TUTUP. */
let publicStatus=null;
(function readPublicStatus(){
  try{
    const v=String(new URLSearchParams(location.search).get('status')||'').toLowerCase();
    if(v)publicStatus=(v==='tutup'||v==='closed'||v==='0')?'tutup':'buka';
  }catch(e){}
})();
function isOpen(){return publicStatus?publicStatus==='buka':store.isOpen!==false}
function statusWord(){return isOpen()?'BUKA':'TUTUP'}
function statusShareUrl(){
  const base=(location.origin&&location.origin!=='null')?location.origin+location.pathname
    :'https://rasa-restaurant-os.rasa-os.workers.dev/';
  return base+'?status='+(isOpen()?'buka':'tutup');
}
function applyStatusUI(){
  const open=isOpen();
  const name=(store.restaurantName||'').trim()||'Restoran';
  const set=(id,txt)=>{const el=document.getElementById(id);if(el)el.textContent=txt};
  set('osName',name);
  set('osState',statusWord());
  set('branchStatus',statusWord());
  set('statusWord',statusWord());
  set('statusPreviewName',name);
  const btn=document.getElementById('openStatus');
  if(btn){btn.classList.toggle('is-closed',!open);btn.setAttribute('aria-pressed',String(open));
    btn.title=open?'Restoran sedang BUKA — klik untuk menutup':'Restoran sedang TUTUP — klik untuk membuka'}
  const chip=document.getElementById('branchStatus');
  if(chip)chip.classList.toggle('is-closed',!open);
  const card=document.getElementById('statusCard');
  if(card)card.classList.toggle('is-closed',!open);
  const link=document.getElementById('statusLink');
  if(link)link.value=statusShareUrl();
  const tog=document.getElementById('statusToggle');
  if(tog){tog.className='status-toggle'+(open?' is-on':' is-off');tog.setAttribute('aria-pressed',String(open))}
}
function toggleOpenStatus(){
  const next=!(store.isOpen!==false);
  store.isOpen=next;
  if(publicStatus){publicStatus=null;try{history.replaceState({},'',location.pathname+location.hash)}catch(e){}}
  saveStore();
  render(currentPage,true);
  const nama=(store.restaurantName||'Restoran').trim();
  toast(next?'Status diperbarui: '+nama+' BUKA — pelanggan melihat "BUKA" lewat link.'
            :'Status diperbarui: '+nama+' TUTUP — pelanggan melihat "TUTUP" lewat link.');
}
function fallbackCopy(text,done){
  try{
    const ta=document.createElement('textarea');
    ta.value=text;ta.setAttribute('readonly','');
    ta.style.position='fixed';ta.style.top='-1000px';ta.style.opacity='0';
    document.body.appendChild(ta);ta.select();
    const ok=document.execCommand('copy');
    document.body.removeChild(ta);
    ok?done():toast('Salin manual: '+text);
  }catch(e){toast('Salin manual: '+text)}
}
function copyStatusLink(){
  const url=statusShareUrl(),done=()=>toast('Link status disalin — kirimkan ke pelanggan.');
  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(url).then(done).catch(()=>fallbackCopy(url,done));
  }else fallbackCopy(url,done);
}
function shareStatusLink(){
  const url=statusShareUrl();
  const text=(store.restaurantName||'Restoran').trim()+' sedang '+statusWord();
  if(navigator.share){navigator.share({title:document.title,text:text,url:url}).catch(()=>{})}
  else copyStatusLink();
}
function statusBanner(){
  if(!publicStatus)return '';
  const name=(store.restaurantName||'').trim()||'Restoran';
  return `<div class="status-banner${isOpen()?' is-open':' is-closed'}"><i></i><span><b>${esc(name)}</b> sedang <b>${statusWord()}</b> — status dari pemilik, dilihat lewat link bersama.</span><button class="banner-maps" data-action="open-maps">Buka di Google Maps ↗</button></div>`;
}
function statusPanel(){
  const open=isOpen();
  return `<div class="panel span-2">
    <div class="panel-head"><div><div class="panel-title">Status restoran · Buka / Tutup</div><div class="panel-caption">Nama restoran Anda akan tertulis BUKA atau TUTUP untuk pelanggan</div></div><button class="link-btn" data-action="open-maps">Buka di Google Maps ↗</button></div>
    <div class="status-grid">
      <div class="status-card${open?'':' is-closed'}" id="statusCard">
        <span class="status-card-mark">⌖</span>
        <b id="statusPreviewName">${esc(store.restaurantName||'Restoran')}</b>
        <span class="status-pill" id="statusWord">${statusWord()}</span>
        <small>Begini tampilan untuk pelanggan</small>
      </div>
      <div class="status-controls">
        <button class="status-toggle${open?' is-on':' is-off'}" id="statusToggle" data-action="toggle-open" aria-pressed="${open}">
          <span class="status-toggle-dot"></span>
          <span class="status-toggle-text">${open?'Sedang BUKA':'Sedang TUTUP'}</span>
          <em>klik untuk mengubah</em>
        </button>
        <div class="field"><span>Link status untuk pelanggan</span>
          <span class="link-row"><input class="input" id="statusLink" readonly value="${esc(statusShareUrl())}"><button class="btn" type="button" data-action="copy-status">Salin</button></span>
        </div>
        <div class="btn-row">
          <button class="btn btn-primary" data-action="share-status">⌁ Bagikan status</button>
          <button class="btn" data-action="open-maps">Lihat di Google Maps</button>
        </div>
      </div>
    </div>
    <div class="hint">Status disimpan otomatis di perangkat ini. Karena website berjalan statis, status dikirim ke pelanggan lewat link <b>?status=buka</b> / <b>?status=tutup</b> — pelanggan yang membuka link langsung melihat keterangan <b>BUKA</b> atau <b>TUTUP</b> beserta lokasi Anda di Google Maps. Google Maps tidak menyimpan status ini, jadi tempelkan link status tersebut pada kolom website/deskripsi di Google Business Profile Anda.</div>
  </div>`;
}
function applyLocationUI(name,loc){
  const c=validLatLng();
  const branch=document.querySelector('.branch');
  if(branch)branch.title=c?('Buka lokasi '+(name||'cabang')+' di Google Maps · '+c.lat+', '+c.lng):'Koordinat belum diatur';
  const coord=document.getElementById('coordPreviewText');
  if(coord)coord.textContent=c?(String(store.lat)+', '+String(store.lng)):'Koordinat belum diatur';
  const mn=document.getElementById('mapPreviewName');if(mn)mn.textContent=name||'Tanpa nama';
  const ma=document.getElementById('mapPreviewAddr');if(ma)ma.textContent=loc||'Alamat belum diatur';
  const link=document.getElementById('mapLink');
  if(link)link.classList.toggle('is-disabled',!c);
  document.querySelectorAll('[data-action="open-maps"]:not(.branch)').forEach(b=>b.classList.toggle('is-disabled',!c));
}
function setCoords(c){
  store.lat=c.lat;store.lng=c.lng;
  if(!saveStore())return;
  const li=document.getElementById('latInput');if(li)li.value=c.lat;
  const gi=document.getElementById('lngInput');if(gi)gi.value=c.lng;
  applyIdentity();
}
function parseMapsUrl(url){
  if(!url)return null;
  let m=url.match(/[?&#](?:q|ll|center)=(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/);
  if(!m)m=url.match(/@(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/);
  if(!m)m=url.match(/(-?\d{1,3}\.\d+),\s*(-?\d{1,3}\.\d+)/);
  if(!m)return null;
  const lat=parseFloat(m[1]),lng=parseFloat(m[2]);
  if(Math.abs(lat)>90||Math.abs(lng)>180)return null;
  return {lat:String(lat),lng:String(lng)};
}
function pasteMapsLink(){
  const el=document.getElementById('mapsPaste');
  const c=parseMapsUrl(el?String(el.value||'').trim():'');
  if(!c){toast('Tautan Google Maps tidak dikenali. Salin link lengkap /place /maps/?q atau yang berisi @lat,lng.');return}
  setCoords(c);
  if(el)el.value='';
  toast('Koordinat diambil dari tautan Google Maps.');
}
function useMyLocation(){
  if(typeof navigator==='undefined'||!navigator.geolocation){toast('Browser ini tidak mendukung pembacaan lokasi perangkat.');return}
  toast('Membaca lokasi perangkat…');
  navigator.geolocation.getCurrentPosition(pos=>{
    setCoords({lat:pos.coords.latitude.toFixed(6),lng:pos.coords.longitude.toFixed(6)});
    toast('Koordinat perangkat berhasil disimpan.');
  },()=>toast('Izin lokasi ditolak atau gagal dibaca. Anda bisa isi manual atau tempel tautan Maps.'),{enableHighAccuracy:true,timeout:10000});
}

/* ---------- Reservasi: master data, hitung mundur, pemilihan meja & menu ---------- */
const MONTHS=['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
function fmtDate(iso){
  const p=String(iso||'').split('-');
  if(p.length!==3)return String(iso||'');
  const d=new Date(Number(p[0]),Number(p[1])-1,Number(p[2]));
  if(isNaN(d.getTime()))return String(iso||'');
  return d.getDate()+' '+MONTHS[d.getMonth()]+' '+d.getFullYear();
}
function sortedReservations(){return (store.reservations||[]).slice().sort((a,b)=>String((a.date||'')+(a.time||'')).localeCompare(String((b.date||'')+(b.time||''))))}
function statusOf(r){
  if(r&&r.status==='cancelled')return {cls:'cancelled',label:'Dibatalkan'};
  return r&&r.status==='ready'?{cls:'ready',label:'DP diterima'}:{cls:'preparing',label:'Menunggu DP'};
}
function resStart(r){return resMoment(r)}
function fmtHm(ms){const d=new Date(ms);return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')}
function todayIso(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function resMoment(r){
  const p=String((r&&r.date)||'').split('-');
  const t=String((r&&r.time)||'00:00').split(':');
  if(p.length!==3)return null;
  const d=new Date(Number(p[0])||2020,(Number(p[1])||1)-1,Number(p[2])||1,Number(t[0])||0,Number(t[1])||0,0,0);
  return isNaN(d.getTime())?null:d;
}
function untilText(dt){
  const diff=dt.getTime()-Date.now();
  const past=diff<0,ms=Math.abs(diff);
  const DAY=864e5,HOUR=36e5,MIN=6e4;
  let txt;
  if(ms<MIN)txt=past?'kurang dari 1 menit':'segera tiba';
  else if(ms<DAY){const h=Math.floor(ms/HOUR),m=Math.floor((ms%HOUR)/MIN);txt=(h?h+' jam ':'')+m+' menit'}
  else{const d=Math.floor(ms/DAY),h=Math.floor((ms%DAY)/HOUR);txt=d+' hari'+(h?' '+h+' jam':'')}
  let short;
  if(ms<MIN)short=past?'lewat':'segera';
  else if(ms<DAY){const h=Math.floor(ms/HOUR),m=Math.floor((ms%HOUR)/MIN);short=h?(h+'j '+(m?m+'m':'')):(m+' menit')}
  else short='H-'+Math.floor(ms/DAY);
  return {
    past:past,ms:ms,
    level:past?'past':(ms<=2*HOUR?'urgent':(ms<=DAY?'soon':'far')),
    label:past?('telah lewat '+txt):(txt+' lagi'),
    short:short
  };
}
/* Format hitung mundur detail: "02 Jam 15 Menit 30 Detik" (>= 1 hari: "2 Hari 05 Jam") */
function cdFull(ms){
  const s=Math.max(0,Math.floor((Number(ms)||0)/1000));
  const d=Math.floor(s/86400),h=Math.floor((s%86400)/3600),m=Math.floor((s%3600)/60),ss=s%60;
  if(d>0)return d+' Hari '+String(h).padStart(2,'0')+' Jam';
  return String(h).padStart(2,'0')+' Jam '+String(m).padStart(2,'0')+' Menit '+String(ss).padStart(2,'0')+' Detik';
}
function countdownOf(r){
  const dt=resStart(r);
  if(!dt)return null;
  return untilText(dt);
}
/* Hitung mundur live: diperbarui tiap detik tanpa refresh halaman.
   Lewat tenggat → merah "Telah melewati tenggat waktu". */
let liveCdTimer=null,liveCdBound=false;
function tickLiveCountdown(){
  if(typeof document==='undefined'||document.hidden)return;
  document.querySelectorAll('[data-cd-time]').forEach(el=>{
    const target=Number(el.getAttribute('data-cd-time'))||0;
    const diff=target-Date.now();
    if(diff<=0){
      if(el.textContent!=='Telah melewati tenggat waktu')el.textContent='Telah melewati tenggat waktu';
      el.classList.add('is-past','past');
      el.classList.remove('far','soon','urgent');
    }else{
      const txt=cdFull(diff);
      if(el.textContent!==txt)el.textContent=txt;
      el.classList.remove('is-past','past');
      el.classList.toggle('far',diff>864e5);
      el.classList.toggle('soon',diff<=864e5&&diff>2*36e5);
      el.classList.toggle('urgent',diff<=2*36e5);
    }
  });
}
function startLiveCountdown(){
  if(liveCdTimer)return;
  liveCdTimer=setInterval(tickLiveCountdown,1000);
  if(!liveCdBound){
    liveCdBound=true;
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden)return;
      if(!liveCdTimer)liveCdTimer=setInterval(tickLiveCountdown,1000);
      tickLiveCountdown();
    });
  }
}
/* ---------- Status penyajian pesanan reservasi ----------
   Pesanan yang terhubung ke jadwal (order.resId) menentukan apa yang
   tampil di kartu jadwal: bukan sekadar hitung mundur / "Telah melewati
   tenggat waktu", tapi kabar sebenarnya dari dapur & pelayan. */
const RES_FLOW={
  served:{rank:5,cls:'served',icon:'☑',label:'Pesanan sudah disajikan ke pelanggan',sub:'Tamu sudah menerima pesanannya — jadwal ini selesai dilayani.'},
  delivering:{rank:4,cls:'delivering',icon:'➤',label:'Pesanan sedang diantar ke meja',sub:'Pelayan sedang membawa pesanan ke meja tamu.'},
  ready:{rank:3,cls:'ready',icon:'✓',label:'Pesanan siap disajikan',sub:'Menunggu pelayan mengantar ke meja.'},
  preparing:{rank:2,cls:'preparing',icon:'♨',label:'Pesanan sedang disiapkan di dapur',sub:'Kitchen Display sedang memasak pesanan jadwal ini.'},
  paid:{rank:1,cls:'paid',icon:'⌗',label:'Pesanan sudah masuk ke dapur',sub:'Antrean baru — menunggu dapur mulai menyiapkan.'}
};
function resLinkedOrders(r){
  if(!r||!Array.isArray(orders))return [];
  return orders.filter(o=>o&&RES_FLOW[o.cls]&&String(o.resId)===String(r.id));
}
function resFlowOf(r){
  const list=resLinkedOrders(r);
  if(!list.length)return null;
  let best=null;
  list.forEach(o=>{const f=RES_FLOW[o.cls];if(f&&(!best||f.rank>best.rank))best=f});
  if(!best)return null;
  const ids=list.map(o=>String(o.id)).join(', ');
  return {cls:best.cls,rank:best.rank,icon:best.icon,label:best.label,sub:best.sub,ids:ids,count:list.length};
}
/* Badge status penyajian untuk kartu jadwal (menggantikan hitung mundur) */
function resFlowHtml(r){
  const f=resFlowOf(r);
  if(!f)return '';
  return '<span class="res-serve is-'+f.cls+'" title="Pesanan '+esc(f.ids)+' · '+esc(f.sub)+'">'+
    '<i class="res-serve-icon">'+f.icon+'</i>'+
    '<b class="res-serve-label">'+esc(f.label)+'</b>'+
    '<small class="res-serve-sub">'+esc(f.sub)+' · Pesanan '+esc(f.ids)+'</small></span>';
}
function inProgressReservation(list){
  for(let i=0;i<list.length;i++){if(resFlowOf(list[i]))return list[i]}
  return null;
}
function bookingCountdown(r){
  if(!r||r.status==='cancelled')return '';
  /* pesanan jadwal ini sedang disiapkan / disajikan → tampilkan status
     nyata dari dapur, bukan "Telah melewati tenggat waktu" */
  const flow=resFlowHtml(r);
  if(flow)return flow;
  const dt=resStart(r);
  if(!dt)return '';
  if(dt.getTime()<=Date.now()){
    return '<span class="res-count is-past" data-cd-time="'+dt.getTime()+'" title="Jadwal sudah lewat">Telah melewati tenggat waktu</span>';
  }
  return '<span class="res-cd"><span class="res-cd-label">⏱ Dimulai dalam</span> <span class="res-count" data-cd-time="'+dt.getTime()+'">'+cdFull(dt.getTime()-Date.now())+'</span></span>';
}
function nearestReservation(list){
  for(let i=0;i<list.length;i++){
    const cd=countdownOf(list[i]);
    if(cd&&!cd.past)return {res:list[i],cd:cd};
  }
  return null;
}
/* Rincian keuangan reservasi: subtotal menu, service charge, DP, sisa */
function resTotals(r){
  const items=(r&&Array.isArray(r.order))?r.order.filter(i=>i&&i.qty>0):[];
  const sub=items.reduce((n,i)=>n+(Number(i.price)||0)*Number(i.qty||0),0);
  const pct=Number(r&&r.servicePct)>0?Number(r.servicePct):0;
  const svc=Math.round(sub*pct/100);
  const dep=Number(r&&r.deposit)>0?Number(r.deposit):0;
  /* Biaya tambahan fasilitas meja (VIP/VVIP/…) ikut menambah tagihan */
  const fac=tableFeeOf(r&&r.table);
  return {sub:sub,svc:svc,dep:dep,fac:fac,total:sub+svc+fac,rest:Math.max(0,sub+svc+fac-dep)};
}
function endTimeOf(r){
  const e=resEndMs(r);
  return e?fmtHm(e):'';
}
function bookingCard(r){
  const st=statusOf(r);
  const rid=esc(String(r.id));
  const cancelled=r.status==='cancelled';
  const cap=tableCapacity(r.table);
  const t=resTotals(r);
  /* Aksi ubah/acc/batal hanya untuk yang berhak mengubah reservasi —
     role yang hanya membaca tidak melihat tombol yang pasti ditolak. */
  const canEdit=window.canPerm('reservations','update');
  const acc=canEdit&&(!cancelled&&r.status!=='ready')?'<button class="btn btn-add" data-action="toggle-dp:'+rid+'" title="Acc pembayaran DP tamu" aria-label="Acc DP '+esc(r.name)+'">✓ Acc DP</button>':'';
  const hasMenu=!!(r.order&&r.order.length);
  const facName=tableFacility(r.table);
  const menu=(hasMenu||t.fac)?'<ul class="booking-menu">'+
    (hasMenu?r.order.map(i=>'<li>'+i.qty+'× '+esc(i.name)+'<span>'+money(i.price*i.qty)+'</span></li>').join(''):'')+
    (t.fac?'<li class="booking-fee"><b>Biaya fasilitas meja'+(facName?' · '+esc(facName):'')+'</b><span>'+money(t.fac)+'</span></li>':'')+
    '<li class="booking-total"><b>Total estimasi</b><span>'+money(t.total)+'</span></li>'+
    (t.dep?'<li class="booking-total dim"><b>Uang muka (DP)</b><span>− '+money(t.dep)+'</span></li>':'')+'</ul>':'';
  const hist=(r.history&&r.history.length)?'<small class="booking-hist">↻ Diubah '+r.history.length+' kali · terakhir: '+esc(r.history[r.history.length-1].note||'diperbarui')+'</small>':'';
  const range=esc(String(r.time||''))+(r.endTime?' – '+esc(String(r.endTime)):(r.duration?' – '+fmtHm((resStart(r)?resStart(r).getTime():0)+Number(r.duration||0)*60000):''));
  const actions=cancelled
    ?'<span class="status cancelled">Dibatalkan</span>'
    :r.status==='ready'
      /* DP sudah diterima → reservasi terkonfirmasi, jadwal tidak bisa diubah
         atau dibatalkan lagi (permintaan pemilik: tombol Ubah & Batalkan hilang) */
      ?'<span class="booking-locked" title="DP sudah diterima — reservasi terkonfirmasi, jadwal tidak dapat diubah atau dibatalkan">🔒 Terkonfirmasi</span>'
      :canEdit
        ?'<button class="btn btn-mini" data-action="edit-res:'+rid+'" title="Ubah reservasi — data lama tetap tersimpan di riwayat" aria-label="Ubah reservasi '+esc(r.name)+'">✎ Ubah</button>'+
         '<button class="btn btn-mini btn-mini-danger" data-action="cancel-res:'+rid+'" title="Batalkan reservasi (tidak dihapus)" aria-label="Batalkan reservasi '+esc(r.name)+'">Batalkan</button>'
        :'';
  return '<div class="booking-card'+(cancelled?' is-cancelled':'')+'"><div><b>'+esc(r.time)+' · '+esc(r.name)+'</b><small>'+esc(String(r.guests))+' orang · Meja '+esc(String(r.table))+' (kap. '+cap+' orang)<br>'+fmtDate(r.date)+' · '+range+'</small>'+bookingCountdown(r)+menu+hist+'</div><div class="booking-side">'+
    '<span class="status '+st.cls+'">'+st.label+'</span>'+acc+actions+'</div></div>';
}

/* ---------- Draf formulir reservasi (pilih meja + pilih menu) ---------- */
let resDraft=null;
function blankResDraft(){
  return {editingId:null,name:'',date:todayIso(),time:'18:30',durMin:RES_DURATION_DEFAULT,guests:2,table:null,order:{},deposit:0,servicePct:10};
}
function resDraftFrom(r){
  const order={};
  (r.order||[]).forEach(i=>{if(i&&i.pid&&Number(i.qty)>0)order[String(i.pid)]=Number(i.qty)});
  const st=resStart(r),en=resEndMs(r);
  let dur=parseInt(r.duration,10);
  if(!(dur>=15)&&st&&en)dur=Math.max(15,Math.round((en-st.getTime())/60000));
  return {editingId:String(r.id),name:String(r.name||''),date:String(r.date||todayIso()),time:String(r.time||'18:30'),
    durMin:dur>=15?dur:RES_DURATION_DEFAULT,guests:Number(r.guests)||1,table:Number(r.table)||null,
    order:order,deposit:Number(r.deposit)>0?Number(r.deposit):0,servicePct:Number(r.servicePct)>0?Number(r.servicePct):10};
}
function draftStartMs(d){
  if(!d)return null;
  const p=String(d.date||'').split('-');
  if(p.length!==3||!/^\d{1,2}:\d{2}$/.test(String(d.time||'')))return null;
  const t=String(d.time).split(':');
  const ms=new Date(Number(p[0])||2020,(Number(p[1])||1)-1,Number(p[2])||1,Number(t[0])||0,Number(t[1])||0,0,0).getTime();
  return isNaN(ms)?null:ms;
}
function draftEndMs(d){
  const s=draftStartMs(d);
  if(!s)return null;
  let mins=parseInt(d&&d.durMin,10);
  if(!(mins>=15))mins=RES_DURATION_DEFAULT;
  return s+mins*60000;
}
function resMenuQty(pid){return Math.max(0,Number(resDraft&&resDraft.order[String(pid)])||0)}
function resDraftLines(){
  if(!resDraft)return [];
  return products.filter(p=>resMenuQty(p.id)>0).map(p=>({pid:p.id,name:p.name,qty:resMenuQty(p.id),price:Number(p.price)||0}));
}
/* ---------- Grid kartu menu (foto, nama, harga, kategori, stepper) ---------- */
function resMenuGridHtml(){
  const list=products.filter(p=>!isSoldOut(p));
  if(!list.length){
    return '<div class="empty-block"><span class="empty-icon">🍽</span><b>Belum ada menu tersedia</b><small>Tambahkan menu lewat halaman <b>Menu &amp; produk</b>. Reservasi tetap bisa dibuat tanpa pesanan menu.</small></div>';
  }
  return '<div class="rm-card-grid">'+list.map(p=>{
    const pid=String(p.id);
    const qty=resMenuQty(p.id);
    const max=Math.max(1,productStock(p)||1);
    return '<div class="rm-card'+(qty>0?' has':'')+'" id="rmCard_'+esc(pid)+'">'+
      '<div class="rm-photo">'+productThumb(p)+(qty>0?'<span class="rm-badge" id="rmBadge_'+esc(pid)+'">'+qty+'</span>':'')+'</div>'+
      '<div class="rm-info"><span class="rm-cat">'+esc(p.cat||'Menu')+'</span><b>'+esc(p.name)+'</b><span class="rm-price">'+money(p.price)+'</span></div>'+
      '<div class="rm-stepper">'+
        '<button type="button" class="rm-step" data-action="res-menu-dec:'+esc(pid)+'" aria-label="Kurangi '+esc(p.name)+'"'+(qty<1?' disabled':'')+'>−</button>'+
        '<span class="rm-qty-num" id="rmQty_'+esc(pid)+'">'+qty+'</span>'+
        '<button type="button" class="rm-step" data-action="res-menu-inc:'+esc(pid)+'" aria-label="Tambah '+esc(p.name)+'"'+(qty>=max?' disabled':'')+'>＋</button>'+
      '</div></div>';
  }).join('')+'</div>';
}
function resMenuCardUpdate(pid){
  pid=String(pid);
  const card=document.getElementById('rmCard_'+pid);
  if(!card||!resDraft)return;
  const qty=resMenuQty(pid);
  const p=productById(pid);
  card.classList.toggle('has',qty>0);
  const q=document.getElementById('rmQty_'+pid);
  if(q)q.textContent=String(qty);
  const badge=document.getElementById('rmBadge_'+pid);
  if(qty>0){
    if(badge)badge.textContent=String(qty);
    else{const ph=card.querySelector('.rm-photo');if(ph){const b=document.createElement('span');b.className='rm-badge';b.id='rmBadge_'+pid;b.textContent=String(qty);ph.appendChild(b)}}
  }else if(badge){badge.remove()}
  const dec=card.querySelector('[data-action^="res-menu-dec:"]');if(dec)dec.disabled=qty<1;
  const inc=card.querySelector('[data-action^="res-menu-inc:"]');if(inc)inc.disabled=!!(p&&qty>=Math.max(1,productStock(p)||1));
}
function resMenuInc(pid){
  if(!resDraft)return;
  const p=productById(pid);if(!p)return;
  if(isSoldOut(p)){toast(p.name+' sedang habis.');return}
  const max=Math.max(1,productStock(p)||1);
  const cur=resMenuQty(pid);
  if(cur>=max){toast('Stok '+p.name+' tinggal '+max+'.');return}
  resDraft.order[String(pid)]=cur+1;
  resMenuCardUpdate(pid);
  resSumRefresh();
}
function resMenuDec(pid){
  if(!resDraft)return;
  const cur=resMenuQty(pid);
  if(cur<1)return;
  if(cur-1<1)delete resDraft.order[String(pid)];else resDraft.order[String(pid)]=cur-1;
  resMenuCardUpdate(pid);
  resSumRefresh();
}
/* ---------- Grid kartu meja (hijau = tersedia, merah = sudah dipesan) ---------- */
function resTblLegend(){
  return '<div class="meja-legend"><span><i class="dot free"></i> Hijau = Tersedia</span><span><i class="dot busy"></i> Merah = Tidak tersedia / sudah dipesan</span></div>';
}
function resTblGridHtml(){
  if(!resDraft)return '';
  const guests=Math.max(1,Number(resDraft.guests)||1);
  const start=draftStartMs(resDraft),end=draftEndMs(resDraft);
  const list=tablesMaster();
  if(!list.length){
    return '<div class="empty-block"><span class="empty-icon">▦</span><b>Belum ada meja</b><small>Master meja masih kosong — tambahkan meja dulu lewat tombol <b>Kelola Meja</b>.</small>'+(window.canPerm('tables','update')?'<button type="button" class="btn btn-primary" data-action="tables-manage">＋ Tambah Meja</button>':'')+'</div>';
  }
  const cards=list.map(t=>{
    const no=Number(t.no),cap=Number(t.capacity)||4;
    const capShort=cap<guests;
    const st=(start&&end)?tableStatusAt(no,resDraft.date,start,end,resDraft.editingId):{busy:false,conflict:null};
    let cls='tbl-card',badge,badgeCls;
    if(capShort){cls+=' too-small';badge='Kapasitas kurang';badgeCls='busy'}
    else if(st.busy){cls+=' busy';badge='Sudah dipesan';badgeCls='busy'}
    else{cls+=' free';badge='Tersedia';badgeCls='free'}
    const selected=Number(resDraft.table)===no;
    if(selected)cls+=' selected';
    const when=st.conflict?('<i class="tbl-when">'+esc(String(st.conflict.time||''))+(st.conflict.endTime?' – '+esc(String(st.conflict.endTime)):'')+' · '+esc(String(st.conflict.name||'Tamu'))+'</i>'):'';
    const fac=t.facility?('<span class="tbl-fac" title="'+esc(String(t.note||('Fasilitas Meja '+no)))+'">'+esc(String(t.facility))+'</span>'):'';
    const facNote=(t.facility&&t.note)?('<i class="tbl-fac-note" title="'+esc(String(t.note))+'">'+esc(String(t.note))+'</i>'):'';
    return '<button type="button" class="'+cls+'" data-action="res-pick-table:'+no+'" aria-pressed="'+(selected?'true':'false')+'"'+((capShort||st.busy)?' disabled':'')+'>'+
      '<span class="tbl-no">'+fac+tableFeeBadge(no)+'Meja '+String(no).padStart(2,'0')+'</span>'+
      '<span class="tbl-meta">Kapasitas '+cap+' orang</span>'+
      '<span class="tbl-badge '+badgeCls+'">'+badge+'</span>'+when+facNote+
      '</button>';
  }).join('');
  return '<div class="tbl-grid">'+cards+'</div>'+resTblLegend();
}
function resShowWarn(msg){
  const w=document.getElementById('resWarn');
  if(w)w.innerHTML='<div class="res-warn">⚠ '+esc(msg)+'</div>';
  toast(msg);
}
/* ---------- Ringkasan pesanan & rincian biaya ---------- */
function resSumHtml(){
  const lines=resDraftLines();
  const sub=lines.reduce((n,l)=>n+l.price*l.qty,0);
  const pct=Number(resDraft&&resDraft.servicePct)>0?Number(resDraft.servicePct):0;
  const svc=Math.round(sub*pct/100);
  const dep=Math.max(0,Number(resDraft&&resDraft.deposit)||0);
  /* Biaya tambahan fasilitas meja (VIP/VVIP/…) — mengikuti meja yang dipilih */
  const facTable=resDraft?resDraft.table:null;
  const fac=tableFeeOf(facTable);
  const facName=tableFacility(facTable);
  const total=sub+svc+fac;
  if(!lines.length&&!fac){
    return '<div class="res-sum is-empty"><span>Belum ada menu dipilih — pilih makanan atau minuman di bagian Pilih Menu.</span></div>';
  }
  return '<div class="res-sum">'+
    (lines.length?'<div class="res-form-title" style="margin-bottom:6px">Menu Pesanan</div>'+
      lines.map(l=>'<div class="res-sum-line item"><span>'+esc(l.name)+' <i class="res-sum-qty">×'+l.qty+'</i></span><b>'+money(l.price*l.qty)+'</b></div>').join('')+
      '<div class="res-sum-line"><span>Subtotal menu</span><b>'+money(sub)+'</b></div>':'')+
    (svc?'<div class="res-sum-line fee"><span>Service charge ('+pct+'%)</span><b>'+money(svc)+'</b></div>':'')+
    (fac?'<div class="res-sum-line fee"><span>Biaya fasilitas meja'+(facName?' · '+esc(facName):'')+'</span><b>'+money(fac)+'</b></div>':'')+
    '<div class="res-sum-line grand"><span>Total Estimasi</span><b>'+money(total)+'</b></div>'+
    (dep?'<div class="res-sum-line fee"><span>Uang muka (DP)</span><b>− '+money(dep)+'</b></div><div class="res-sum-line"><span>Sisa tagihan saat datang</span><b>'+money(Math.max(0,total-dep))+'</b></div>':'')+
    '</div>';
}
function resSumRefresh(){
  const sg=document.getElementById('resSumBox');
  if(sg)sg.innerHTML=resSumHtml();
}
/* ---------- Hitung mundur di dalam formulir ---------- */
function resCdBoxHtml(){
  const s=resDraft?draftStartMs(resDraft):null;
  const e=resDraft?draftEndMs(resDraft):null;
  if(!s||!e){
    return '<div class="res-cd-box idle"><b>Hitung mundur</b><small>Muncul otomatis setelah tanggal &amp; jam reservasi diisi — diperbarui tiap detik tanpa refresh.</small></div>';
  }
  const range=esc(String(resDraft.time))+' – '+fmtHm(e);
  /* jadwal yang sedang disiapkan / disajikan: tampilkan status pesanan */
  const rec=resDraft.editingId?store.reservations.find(x=>String(x.id)===String(resDraft.editingId)):null;
  const flow=rec?resFlowOf(rec):null;
  if(flow){
    return '<div class="res-cd-box flow"><b>Status pesanan jadwal ini</b>'+
      '<span class="res-serve is-'+flow.cls+'"><i class="res-serve-icon">'+flow.icon+'</i><b class="res-serve-label">'+esc(flow.label)+'</b></span>'+
      '<small>'+range+' · '+esc(flow.sub)+' · Pesanan '+esc(flow.ids)+'</small></div>';
  }
  if(s<=Date.now()){
    return '<div class="res-cd-box past"><b>Tenggat waktu</b><span class="res-count is-past" data-cd-time="'+s+'">Telah melewati tenggat waktu</span><small>'+range+' · jadwal sudah lewat dari waktu sekarang</small></div>';
  }
  return '<div class="res-cd-box"><b>Dimulai dalam</b><span class="res-count" data-cd-time="'+s+'">'+cdFull(s-Date.now())+'</span><small>'+range+'</small></div>';
}
function resFormRefresh(){
  if(!resDraft||!modalEl)return;
  const cd=document.getElementById('resCdBox');if(cd)cd.innerHTML=resCdBoxHtml();
  const tg=document.getElementById('resTblGrid');if(tg)tg.innerHTML=resTblGridHtml();
  resSumRefresh();
}
function resPickTable(no){
  if(!resDraft)return;
  no=Number(no);
  const guests=Math.max(1,Number(resDraft.guests)||1);
  const cap=tableCapacity(no);
  if(cap<guests){resShowWarn('Meja '+no+' hanya berkapasitas '+cap+' orang untuk '+guests+' tamu — silakan pilih meja lain.');return}
  const start=draftStartMs(resDraft),end=draftEndMs(resDraft);
  if(start&&end){
    const conflict=findResConflict(no,resDraft.date,start,end,resDraft.editingId);
    if(conflict){
      resShowWarn('Meja '+no+' tidak tersedia pada waktu tersebut karena sudah memiliki reservasi '+(conflict.time||'')+(conflict.endTime?' – '+conflict.endTime:'')+' atas nama '+(conflict.name||'tamu')+'.');
      return;
    }
  }
  resDraft.table=no;
  document.querySelectorAll('#resTblGrid .tbl-card').forEach(el=>{
    const parts=String(el.getAttribute('data-action')||'').split(':');
    const on=Number(parts[1])===no;
    el.classList.toggle('selected',on);
    el.setAttribute('aria-pressed',on?'true':'false');
  });
  const w=document.getElementById('resWarn');if(w)w.innerHTML='';
  /* ringkasan biaya ikut diperbarui: meja baru bisa membawa biaya fasilitas */
  resSumRefresh();
}
/* ---------- Formulir reservasi (modal lebar: meja + menu + biaya) ---------- */
function resFormHtml(editingRec){
  const d=resDraft||blankResDraft();
  const durOpts=[60,90,120,180].map(m=>'<option value="'+m+'"'+(Number(d.durMin)===m?' selected':'')+'>'+(m>=60?(m/60)+' jam':'')+(m%60?' '+(m%60)+' menit':'')+'</option>').join('');
  return '<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">▦</span><div><b>'+(editingRec?'Ubah reservasi':'Reservasi baru')+'</b><small>'+(editingRec?'Perbarui jadwal — data lama tetap tersimpan di riwayat':'Pilih meja, tentukan jam, dan pesan menu sejak awal')+'</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>'+
  '<div class="res-form">'+
  '<div class="res-form-sec"><div class="res-form-title">1 · Data tamu</div>'+
    '<label class="field"><span>Nama tamu</span><input class="input" id="resName" placeholder="Contoh: Nadia Putri" maxlength="40" autocomplete="off" value="'+esc(d.name)+'"></label>'+
    '<div class="field-row"><label class="field"><span>Tanggal</span><input class="input" type="date" id="resDate" value="'+esc(d.date)+'"></label>'+
    '<label class="field"><span>Jam mulai</span><input class="input" type="time" id="resTime" value="'+esc(d.time)+'"></label></div>'+
    '<div class="field-row"><label class="field"><span>Durasi meja</span><select class="input" id="resDur">'+durOpts+'</select></label>'+
    '<label class="field"><span>Jumlah tamu</span><input class="input" type="number" id="resGuests" min="1" max="60" value="'+Number(d.guests||1)+'"></label></div>'+
    '<div id="resCdBox">'+resCdBoxHtml()+'</div></div>'+
  '<div class="res-form-sec"><div class="res-form-title">2 · Pilih nomor meja <span class="res-sec-note">otomatis memeriksa ketersediaan berdasarkan tanggal, jam, &amp; jumlah tamu</span></div><div id="resTblGrid">'+resTblGridHtml()+'</div></div>'+
  '<div class="res-form-sec"><div class="res-form-title">3 · Pilih menu <span class="res-sec-note">opsional — untuk disiapkan saat tamu datang</span></div><div id="resMenuGrid">'+resMenuGridHtml()+'</div></div>'+
  '<div class="res-form-sec"><div class="res-form-title">4 · Rincian biaya</div>'+
    '<label class="field"><span>Uang muka / deposit (Rp) · opsional</span><input class="input" type="number" id="resDeposit" min="0" step="1000" value="'+Number(d.deposit||0)+'" placeholder="0"></label>'+
    '<div id="resSumBox">'+resSumHtml()+'</div></div>'+
  '<div id="resWarn"></div>'+
  '</div>'+
  '<div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button><button class="btn btn-primary" data-action="res-confirm">Periksa &amp; Konfirmasi →</button></div>'+
  '<p class="modal-note">Ketersediaan meja dihitung dari reservasi tersimpan — sistem tidak mengizinkan dua reservasi aktif pada meja &amp; jam yang bertabrakan.</p>';
}
function openResForm(editId,keepDraft){
  if(!(keepDraft&&resDraft)){
    const r=(editId!=null&&editId!=='')?store.reservations.find(x=>String(x.id)===String(editId)):null;
    resDraft=r?resDraftFrom(r):blankResDraft();
  }
  const editing=resDraft&&resDraft.editingId?store.reservations.find(x=>String(x.id)===resDraft.editingId):null;
  openModal(resFormHtml(editing),{wide:true});
  const n=document.getElementById('resName');if(n)n.focus();
  startLiveCountdown();
  tickLiveCountdown();
}
function resBackToForm(){openResForm(null,true)}
function resCollectDraft(){
  if(!resDraft)return null;
  resDraft.name=fieldVal('resName');
  resDraft.date=fieldVal('resDate');
  resDraft.time=fieldVal('resTime');
  const guests=parseInt(fieldVal('resGuests'),10);
  if(guests>=1)resDraft.guests=Math.min(60,guests);
  resDraft.deposit=Math.max(0,parseRp(fieldVal('resDeposit')));
  const durEl=document.getElementById('resDur');
  if(durEl){const m=parseInt(durEl.value,10);if(m>=15)resDraft.durMin=m}
  return resDraft;
}
function fieldVal(id){const el=document.getElementById(id);return el?String(el.value||'').trim():''}
/* Langkah 1 validasi → tampilkan modal konfirmasi (poin 9) */
function openResConfirm(){
  const d=resCollectDraft();
  if(!d)return;
  if(!d.name.trim()){resShowWarn('Nama tamu wajib diisi.');return}
  if(!/^\d{4}-\d{2}-\d{2}$/.test(d.date)){resShowWarn('Tanggal reservasi belum dipilih.');return}
  if(!/^\d{2}:\d{2}$/.test(d.time)){resShowWarn('Jam reservasi belum diisi.');return}
  const start=draftStartMs(d);
  if(!start){resShowWarn('Tanggal atau jam reservasi tidak valid.');return}
  const end=draftEndMs(d);
  if(!d.table){resShowWarn('Pilih nomor meja terlebih dahulu.');return}
  const cap=tableCapacity(d.table);
  if(cap<d.guests){resShowWarn('Meja '+d.table+' hanya berkapasitas '+cap+' orang — silakan pilih meja lain.');return}
  const conflict=findResConflict(d.table,d.date,start,end,d.editingId);
  if(conflict){
    resShowWarn('Meja '+d.table+' tidak tersedia pada waktu tersebut karena sudah memiliki reservasi '+(conflict.time||'')+(conflict.endTime?' – '+conflict.endTime:'')+' atas nama '+(conflict.name||'tamu')+'. Silakan pilih meja lain atau ubah waktu reservasi.');
    return;
  }
  openModal(resConfirmHtml(d,cap,start,end));
  startLiveCountdown();
  tickLiveCountdown();
}
function resConfirmHtml(d,cap,start,end){
  const lines=resDraftLines();
  const sub=lines.reduce((n,l)=>n+l.price*l.qty,0);
  const svc=Math.round(sub*(Number(d.servicePct)>0?Number(d.servicePct):0)/100);
  const fac=tableFeeOf(d&&d.table);
  const facName=tableFacility(d&&d.table);
  const total=sub+svc+fac;
  const dep=Math.max(0,Number(d.deposit)||0);
  const menuHtml=lines.length
    ?'<ul class="res-confirm-menu">'+lines.map(l=>'<li><span>'+esc(l.name)+' <i>×'+l.qty+'</i></span><b>'+money(l.price*l.qty)+'</b></li>').join('')+'</ul>'
    :'<p class="modal-note" style="text-align:left">Tidak ada menu dipesan — tamu akan memesan di tempat.</p>';
  const pastStart=(start&&start<=Date.now());
  const editingRec=(d&&d.editingId)?store.reservations.find(x=>String(x.id)===String(d.editingId)):null;
  const editingFlow=editingRec?resFlowOf(editingRec):null;
  const pastWarn=pastStart?'<div class="res-warn">'+(editingFlow
    ? '⚠ Jadwal ini sudah lewat, tetapi pesanannya sedang <b>'+esc(editingFlow.label.toLowerCase())+'</b> (Pesanan '+esc(editingFlow.ids)+') — kartu jadwal akan menampilkan status tersebut, bukan hitung mundur.'
    : '⚠ Jadwal ini sudah lewat dari waktu sekarang — hitung mundur akan menampilkan <b>"Telah melewati tenggat waktu"</b>.')+'</div>':'';
  return '<div class="modal-head"><span class="provider-mark" style="--pm:#3f7a4a">✓</span><div><b>Konfirmasi Reservasi</b><small>Periksa kembali data sebelum disimpan</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>'+
  '<div class="res-confirm">'+pastWarn+
  '<dl class="res-confirm-grid">'+
    '<div><dt>Nama</dt><dd>'+esc(d.name)+'</dd></div>'+
    '<div><dt>Tanggal</dt><dd>'+fmtDate(d.date)+'</dd></div>'+
    '<div><dt>Waktu</dt><dd>'+esc(d.time)+' – '+fmtHm(end)+'</dd></div>'+
    '<div><dt>Jumlah tamu</dt><dd>'+Number(d.guests||1)+' Orang</dd></div>'+
    '<div><dt>Meja</dt><dd>Meja '+String(d.table).padStart(2,'0')+'<small class="dd-sub">kapasitas '+cap+' orang</small></dd></div>'+
  '</dl>'+
  '<div class="res-form-title" style="margin-top:12px">Menu</div>'+menuHtml+
  '<div class="res-sum confirm">'+
    '<div class="res-sum-line"><span>Subtotal menu</span><b>'+money(sub)+'</b></div>'+
    (svc?'<div class="res-sum-line fee"><span>Service charge ('+(Number(d.servicePct)||0)+'%)</span><b>'+money(svc)+'</b></div>':'')+
    (fac?'<div class="res-sum-line fee"><span>Biaya fasilitas meja'+(facName?' · '+esc(facName):'')+'</span><b>'+money(fac)+'</b></div>':'')+
    '<div class="res-sum-line grand"><span>Estimasi Total</span><b>'+money(total)+'</b></div>'+
    (dep?'<div class="res-sum-line fee"><span>Uang muka (DP)</span><b>− '+money(dep)+'</b></div><div class="res-sum-line"><span>Sisa tagihan saat datang</span><b>'+money(Math.max(0,total-dep))+'</b></div>':'')+
  '</div></div>'+
  '<div class="modal-actions"><button class="btn" data-action="res-back">← Kembali</button><button class="btn btn-primary" data-action="res-commit">Konfirmasi Reservasi</button></div>'+
  '<p class="modal-note">Setelah dikonfirmasi, reservasi tersimpan dan status meja ikut diperbarui otomatis dari data ini.</p>';
}
/* Langkah 2 simpan — data lama tidak pernah dihapus.
   Draft sudah dikumpulkan saat membuka modal konfirmasi (form sudah tertutup),
   jadi commit membaca resDraft apa adanya, bukan membaca input DOM lagi. */
function commitRes(){
  const d=resDraft;
  if(!d)return;
  if(!d.name.trim()||!/^\d{4}-\d{2}-\d{2}$/.test(d.date)||!/^\d{2}:\d{2}$/.test(d.time)||!d.table){
    closeModal();toast('Data reservasi tidak lengkap — silakan periksa kembali.');return;
  }
  const start=draftStartMs(d),end=draftEndMs(d);
  if(!start||!end){closeModal();toast('Tanggal atau jam reservasi tidak valid.');return}
  const conflict=findResConflict(d.table,d.date,start,end,d.editingId);
  if(conflict){
    openResForm(null,true);
    resShowWarn('Meja '+d.table+' tidak tersedia pada waktu tersebut karena sudah memiliki reservasi '+(conflict.time||'')+(conflict.endTime?' – '+conflict.endTime:'')+' atas nama '+(conflict.name||'tamu')+'. Silakan pilih meja lain atau ubah waktu reservasi.');
    return;
  }
  const lines=resDraftLines();
  const endTime=fmtHm(end);
  const now=Date.now();
  if(d.editingId){
    const r=store.reservations.find(x=>String(x.id)===String(d.editingId));
    if(!r){closeModal();toast('Reservasi tidak ditemukan.');return}
    const backup=Object.assign({},r);
    const hist=Array.isArray(r.history)?r.history.slice():[];
    hist.push({at:now,note:'Diperbarui · meja '+r.table+' '+r.time+(r.endTime?'–'+r.endTime:'')+' → meja '+d.table+' '+d.time+'–'+endTime});
    r.name=d.name.trim();r.date=d.date;r.time=d.time;r.table=d.table;r.guests=d.guests;
    r.duration=d.durMin;r.endTime=endTime;r.deposit=d.deposit;r.servicePct=d.servicePct;
    r.order=lines.map(l=>({pid:l.pid,name:l.name,qty:l.qty,price:l.price}));
    r.history=hist.slice(-20);r.updatedAt=now;
    if(!saveStore()){Object.assign(r,backup);toast('Gagal menyimpan perubahan — data lama dipulihkan.');return}
    closeModal();resDraft=null;render('reservations');
    toast('Reservasi '+r.name+' diperbarui · '+fmtDate(r.date)+' '+r.time+'–'+endTime+' · Meja '+r.table+'. Data lama tercatat di riwayat.');
    return;
  }
  const rec={id:'r'+Date.now()+Math.floor(Math.random()*1000),name:d.name.trim(),date:d.date,time:d.time,table:d.table,guests:d.guests,
    status:'preparing',
    order:lines.map(l=>({pid:l.pid,name:l.name,qty:l.qty,price:l.price})),
    duration:d.durMin,endTime:endTime,deposit:d.deposit,servicePct:d.servicePct,
    history:[],createdAt:now,updatedAt:now};
  store.reservations.push(rec);
  if(!saveStore()){store.reservations.pop();toast('Gagal menyimpan reservasi.');return}
  closeModal();resDraft=null;render('reservations');
  toast('Reservasi '+rec.name+' · '+fmtDate(rec.date)+' pukul '+rec.time+'–'+endTime+' · Meja '+rec.table+' tersimpan.');
}
function resToOrder(r){
  const items=(r.order||[]).filter(i=>i&&i.qty>0);
  if(!items.length)return null;
  const total=items.reduce((n,i)=>n+Number(i.price||0)*i.qty,0);
  const count=items.reduce((n,i)=>n+i.qty,0);
  /* Biaya fasilitas meja (VIP/VVIP…) ikut tercatat di pesanan dapur supaya
     modul Pesanan & struk konsisten dengan tagihan reservasi. */
  const tfee=tableFeeFor(r.table);
  const tmeta=tableMetaFromInput(r.table);
  const order={
    id:nextOrderId(),guest:r.name,items:count+' item',type:'Reservasi · Meja '+r.table,
    total:money(total+tfee),status:'Terjadwal',cls:'scheduled',time:r.time,at:Date.now(),day:dayKey(),
    detail:items.map(i=>({name:i.name,qty:i.qty,price:Number(i.price)||0,pid:i.pid||''})),
    tableFee:tfee,tableFacility:(tmeta&&tmeta.facility)?String(tmeta.facility):'',
    method:'DP reservasi',resId:r.id,resDate:r.date,resTime:r.time
  };
  orders.unshift(order);
  store.orders=orders;
  if(!saveStore()){orders.shift();return null}
  return order;
}
function toggleDp(id){
  const r=store.reservations.find(x=>String(x.id)===String(id));
  if(!r){toast('Reservasi tidak ditemukan.');return}
  if(r.status==='cancelled'){toast('Reservasi '+r.name+' sudah dibatalkan — DP tidak bisa diacc.');return}
  if(r.status==='ready'){toast('DP '+r.name+' sudah pernah diacc.');return}
  r.status='ready';
  if(!saveStore()){r.status='preparing';toast('Gagal menyimpan perubahan.');return}
  render('reservations');
  if(r.order&&r.order.length){
    const already=orders.find(o=>String(o.resId)===String(r.id)&&o.cls!=='cancelled');
    if(already){toast('DP diacc · menu sudah di kitchen display (jadwal '+already.time+').');return}
    const ord=resToOrder(r);
    toast(ord?('DP diacc · '+r.order.length+' menu masuk Kitchen Display, jadwal '+r.time+'.'):'DP diacc, tetapi menu gagal dikirim ke dapur.');
    return;
  }
  toast('Pembayaran DP '+r.name+' diacc. Reservasi terkonfirmasi.');
}
/* Pembatalan: status menjadi "Dibatalkan", data TIDAK dihapus (riwayat owner) */
function askCancelRes(id){
  const r=store.reservations.find(x=>String(x.id)===String(id));
  if(!r){toast('Reservasi tidak ditemukan.');return}
  const linked=orders.find(o=>String(o.resId)===String(r.id)&&o.cls!=='cancelled'&&o.cls!=='served');
  openModal('<div class="modal-head"><span class="provider-mark" style="--pm:#8a3324">✕</span><div><b>Batalkan reservasi '+esc(r.name)+'?</b><small>'+fmtDate(r.date)+' · '+esc(String(r.time))+' · Meja '+esc(String(r.table))+'</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>'+
    '<p class="modal-text">Reservasi akan ditandai <b>Dibatalkan</b> — <b>tidak dihapus</b>, sehingga Anda tetap dapat melihat riwayatnya di halaman Reservasi.'+(linked?' Pesanan dapur <b>'+esc(String(linked.id))+'</b> yang masih aktif juga akan dibatalkan agar dapur tidak menyiapkan meja batal.':'')+'</p>'+
    '<div class="modal-actions"><button class="btn" data-action="close-modal">Kembali</button><button class="btn btn-danger" data-action="confirm-cancel-res:'+esc(String(id))+'">Ya, batalkan reservasi</button></div>');
}
function cancelRes(id){
  const r=store.reservations.find(x=>String(x.id)===String(id));
  closeModal();   /* tutup dialog konfirmasi SEBELUM memproses — inilah perbaikan
                     konfirmasi dobel: dahulu modal tidak pernah ditutup, sehingga
                     setelah dikonfirmasi dialog yang sama terlihat muncul lagi. */
  if(!r){toast('Reservasi tidak ditemukan.');return}
  if(r.status==='cancelled'){toast('Reservasi '+r.name+' sudah pernah dibatalkan.');return}
  const backup=Object.assign({},r);
  const now=Date.now();
  const hist=Array.isArray(r.history)?r.history.slice():[];
  hist.push({at:now,note:'Dibatalkan'});
  r.status='cancelled';r.cancelledAt=now;r.history=hist.slice(-20);r.updatedAt=now;
  const linkedOrders=orders.filter(o=>String(o.resId)===String(r.id)&&o.cls!=='cancelled'&&o.cls!=='served');
  const orderBackups=linkedOrders.map(o=>({o:o,cls:o.cls,status:o.status,restocked:!!o.restocked}));
  /* Pesanan dapur yang sempat memotong stok (BOM) harus mengembalikannya —
     sama seperti pembatalan pesanan biasa, dan dijaga `restocked` agar tidak
     mengembalikan dua kali. Pesanan terjadwal (belum dibayar) tidak memotong
     apa pun, jadi restockOrder otomatis no-op untuk mereka. */
  const invBak=store.inventory.map(x=>({x:x,stock:x.stock}));
  const prodBak=products.map(p=>({p:p,stock:p.stock,sold:p.sold}));
  const logLen=Array.isArray(store.stockLog)?store.stockLog.length:0;
  orderBackups.forEach(b=>{restockOrder(b.o);b.o.cls='cancelled';b.o.status='Dibatalkan'});
  store.orders=orders;
  if(!saveStore()){
    Object.assign(r,backup);
    orderBackups.forEach(b=>{b.o.cls=b.cls;b.o.status=b.status;b.o.restocked=b.restocked});
    invBak.forEach(b=>{b.x.stock=b.stock});
    prodBak.forEach(b=>{b.p.stock=b.stock;b.p.sold=b.sold});
    if(Array.isArray(store.stockLog))store.stockLog.length=Math.min(logLen,store.stockLog.length);
    toast('Gagal menyimpan — reservasi tidak dibatalkan.');return;
  }
  render('reservations');
  toast('Reservasi '+r.name+' ('+fmtDate(r.date)+') dibatalkan — data tetap tersimpan di riwayat.'+(orderBackups.length?' '+orderBackups.length+' pesanan dapur ikut dibatalkan.':''));
}

/* ---------- Hapus Riwayat Reservasi (permintaan pemilik) ----------
   Menghapus permanen SEMUA reservasi ber-status "Dibatalkan" dari penyimpanan,
   agar riwayat tidak menumpuk dan memberatkan sistem. Reservasi aktif
   (menunggu DP / DP diterima) TIDAK ikut tersentuh. */
function askClearResHistory(){
  const cancelled=store.reservations.filter(r=>r&&r.status==='cancelled');
  if(!cancelled.length){toast('Belum ada riwayat reservasi untuk dihapus.');return}
  openModal('<div class="modal-head"><span class="provider-mark" style="--pm:#8a3324">🗑</span><div><b>Hapus '+cancelled.length+' riwayat reservasi?</b><small>Riwayat yang dibatalkan akan dihapus permanen</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>'+
    '<p class="modal-text">Sebanyak <b>'+cancelled.length+' reservasi</b> ber-status <b>Dibatalkan</b> akan dihapus permanen dari daftar riwayat agar tidak menumpuk. Reservasi aktif (menunggu DP / DP diterima) <b>tidak ikut terhapus</b>. Tindakan ini tidak bisa dibatalkan.</p>'+
    '<div class="modal-actions"><button class="btn" data-action="close-modal">Kembali</button><button class="btn btn-danger" data-action="confirm-clear-res-history">Ya, hapus riwayat</button></div>');
}
function clearResHistory(){
  closeModal();
  const before=store.reservations.slice();
  const removed=before.filter(r=>r&&r.status==='cancelled');
  if(!removed.length){toast('Tidak ada riwayat reservasi untuk dihapus.');return}
  store.reservations=before.filter(r=>!(r&&r.status==='cancelled'));
  if(!saveStore()){store.reservations=before;toast('Gagal menghapus riwayat — data dipulihkan.');return}
  render('reservations');
  toast(removed.length+' riwayat reservasi dihapus permanen.');
}

/* ---------- Acc meja kosong lebih awal (sub-workspace Pelayan) ----------
   Menyetel r.clearedAt = waktu sekarang. Karena resEndMs() memakai clearedAt
   bila lebih awal, status meja ikut berubah: panel "Status meja" (di halaman
   Reservasi) langsung menampilkan meja sebagai Tersedia, dan meja bisa dipakai
   reservasi baru tanpa bentrok. */
function accClearTable(id){
  const r=store.reservations.find(x=>String(x.id)===String(id));
  if(!r){toast('Reservasi tidak ditemukan.');return}
  if(r.status==='cancelled'){toast('Reservasi '+r.name+' sudah dibatalkan.');return}
  if(!resTableBusyNow(r)){toast('Meja '+r.table+' tidak sedang terisi saat ini.');return}
  if(Number(r.clearedAt)>0){toast('Meja '+r.table+' sudah pernah di-Acc kosong.');return}
  const backup=r.clearedAt;
  const now=Date.now();
  r.clearedAt=now;
  const hist=Array.isArray(r.history)?r.history.slice():[];
  hist.push({at:now,note:'Meja '+r.table+' di-Acc kosong lebih awal oleh pelayan'});
  r.history=hist.slice(-20);r.updatedAt=now;
  if(!saveStore()){r.clearedAt=backup;r.history=hist.slice(0,-1);toast('Gagal menyimpan — Acc meja dibatalkan.');return}
  render('pelayan-meja');
  toast('Meja '+r.table+' ('+r.name+') di-Acc kosong — meja kembali Tersedia dan bisa dipesan lagi.');
}

/* ---------- Tautan akun (simulasi OAuth) ---------- */
const providers=[
  {id:'google',name:'Google',desc:'Masuk satu klik dengan akun Google',hue:'#d93025',mark:'G',handle:'raditya@gmail.com',field:'Email',share:'nama, foto profil, dan email'},
  {id:'gmail',name:'Gmail',desc:'Notifikasi laporan dikirim ke inbox',hue:'#c5221f',mark:'✉',handle:'raditya@gmail.com',field:'Alamat email',share:'alamat email dan notifikasi'},
  {id:'facebook',name:'Facebook',desc:'Bagikan promo ke halaman restoran',hue:'#1877f2',mark:'f',handle:'Raka Adinata',field:'Email atau nomor HP',share:'nama publik dan halaman yang dikelola'},
  {id:'tiktok',name:'TikTok',desc:'Publikasi menu & reels harian',hue:'#111827',mark:'♪',handle:'@rasarona',field:'Username',share:'username dan akun kreator'}
];
const providerById=id=>providers.find(p=>p.id===id);

let modalEl=null,modalCtx='';
function closeModal(){if(modalEl){modalEl.remove();modalEl=null;modalCtx=''}}
function openModal(html,opts){
  closeModal();
  modalEl=document.createElement('div');
  modalEl.className='modal-overlay';
  modalEl.innerHTML='<div class="modal'+(opts&&opts.wide?' modal-wide':'')+(opts&&opts.className?' '+opts.className:'')+'">'+html+'</div>';
  document.body.appendChild(modalEl);
  wrapTables(modalEl);
  modalEl.addEventListener('click',ev=>{if(ev.target===modalEl)closeModal()});
  if(opts&&opts.wide){startLiveCountdown();tickLiveCountdown()}
}
function modalHead(p){
  return '<div class="modal-head"><span class="provider-mark" style="--pm:'+p.hue+'">'+p.mark+'</span><div><b>Tautkan '+p.name+'</b><small>'+p.desc+'</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>';
}
function openConnect(id){
  const p=providerById(id);if(!p)return;
  const acc=store.accounts[id];
  const value=acc&&acc.handle?acc.handle:p.handle;
  openModal(modalHead(p)+
    '<p class="modal-text">Anda akan masuk memakai <b>'+p.name+'</b>. Data yang dibagikan: '+p.share+'. Kata sandi tidak pernah disimpan.</p>'+
    '<label class="field"><span>'+p.field+'</span><input class="input" id="authInput" value="'+esc(value)+'" autocomplete="off"></label>'+
    '<div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button><button class="btn btn-primary" data-action="do-auth:'+id+'">Lanjutkan dengan '+p.name+'</button></div>'+
    '<small class="modal-note">Prototipe demonstrasi — tidak terhubung ke server OAuth sungguhan.</small>');
  const input=document.getElementById('authInput');if(input){input.focus();input.select()}
}
function doAuth(id){
  const p=providerById(id);if(!p||!modalEl)return;
  const input=document.getElementById('authInput');
  const handle=(input&&input.value.trim())||p.handle;
  modalEl.querySelector('.modal').innerHTML='<div class="center-text"><div class="spinner"></div><b>Menyambungkan ke '+p.name+'…</b><small>Memverifikasi izin dan mengambil profil Anda.</small></div>';
  setTimeout(()=>{
    store.accounts[id]={handle:handle,at:Date.now()};
    saveStore();
    if(modalEl){
      modalEl.querySelector('.modal').innerHTML='<div class="modal-success"><div class="ok">✓</div><div class="center-text"><b>'+p.name+' tersambung</b><small>'+esc(handle)+' kini dapat digunakan untuk masuk dan sinkronisasi data restoran.</small></div><div class="modal-actions" style="justify-content:center"><button class="btn btn-primary" data-action="finish-auth">Selesai</button></div></div>';
    }
    render(currentPage);
    toast(p.name+' berhasil ditautkan.');
  },1200);
}
function askDisconnect(id){
  const p=providerById(id);if(!p)return;
  const acc=store.accounts[id]||{};
  openModal(modalHead(p)+
    '<p class="modal-text">Putuskan <b>'+p.name+'</b> ('+esc(acc.handle||'')+')? Anda tidak akan bisa masuk atau sinkronisasi lewat '+p.name+' sampai ditautkan ulang.</p>'+
    '<div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button><button class="btn btn-danger" data-action="confirm-disconnect:'+id+'">Ya, putuskan</button></div>');
}
function disconnect(id){
  const p=providerById(id);
  if(store.accounts[id]){delete store.accounts[id];saveStore()}
  closeModal();render(currentPage);
  if(p)toast(p.name+' telah diputuskan.');
}

/* ---------- Foto profil ---------- */
function cropSquare(dataUrl,size,cb){
  const img=new Image();
  img.onload=()=>{
    const s=Math.min(img.width,img.height);
    const c=document.createElement('canvas');c.width=c.height=size;
    const ctx=c.getContext('2d');
    ctx.drawImage(img,(img.width-s)/2,(img.height-s)/2,s,s,0,0,size,size);
    try{cb(c.toDataURL('image/jpeg',.85))}catch(e){toast('Gambar gagal diproses.')}
  };
  img.onerror=()=>toast('File gambar tidak dapat dibaca.');
  img.src=dataUrl;
}
function handleAvatarFile(file){
  if(!ownerEdit()){toast('Identitas restoran hanya dapat diubah oleh Owner.');return}
  if(!file)return;
  if(!/^image\//.test(file.type)){toast('Pilih file gambar (JPG atau PNG).');return}
  if(file.size>8*1024*1024){toast('Ukuran gambar maksimal 8 MB.');return}
  const reader=new FileReader();
  reader.onload=e=>cropSquare(e.target.result,320,url=>{
    store.avatar=url;
    if(saveStore()){applyIdentity();toast('Logo restoran diperbarui — tampil di seluruh akun staf.')}
  });
  reader.onerror=()=>toast('File gagal dibaca.');
  reader.readAsDataURL(file);
}
function removeAvatar(){
  if(!ownerEdit()){toast('Identitas restoran hanya dapat diubah oleh Owner.');return}
  if(!store.avatar){toast('Belum ada foto profil yang dipasang.');return}
  store.avatar='';
  saveStore();applyIdentity();
  toast('Logo restoran dihapus. Logo kembali ke huruf inisial.');
}

/* ---------- Identitas restoran (Owner) vs profil pribadi (per akun) ----------
   Mode lokal (tanpa login) dianggap pemilik data perangkat sehingga semua
   pengaturan tetap bisa dicoba; pada sesi login, HANYA role owner yang boleh
   mengubah identitas restoran — role lain hanya membaca (dicek ulang server). */
/* pakai function declaration agar aman dipanggil saat boot (hoisting) */
function sessionUser(){return (window.RasaSession&&window.RasaSession.user)||null}
function ownerEdit(){const u=sessionUser();return !u||u.role==='owner'}
const ROLE_NAMES={owner:'Owner',manager:'Manager',kasir:'Kasir',kitchen:'Kitchen',waiter:'Waiter'};
function roleName(id){return ROLE_NAMES[id]||String(id||'')}
/* ---------- Halaman pengaturan ---------- */
function applyTheme(){
  /* TEMA TAMPILAN PRIBADI SUDAH DIHAPUS: semua akun (termasuk staf)
     selalu mengikuti tema restoran yang dipilih Owner. */
  const cands=[store.theme,'espresso'];
  const t=cands.find(x=>THEMES.some(y=>y.id===x))||'espresso';
  const el=(typeof document!=='undefined')&&document.documentElement;
  if(el&&el.setAttribute)el.setAttribute('data-theme',t);
  /* samakan warna chrome browser (bilah atas HP) dengan tema aktif */
  try{
    const meta=document.querySelector('meta[name="theme-color"]');
    const def=THEMES.find(x=>x.id===t);
    if(meta&&def&&def.tc)meta.setAttribute('content',def.tc);
  }catch(e){}
}
function setTheme(id){
  if(!ownerEdit()){toast('Tampilan & warna restoran hanya dapat diubah oleh Owner. Semua akun staf mengikuti tema restoran.');return}
  if(!THEMES.some(t=>t.id===id)){toast('Tema tidak ditemukan.');return}
  store.theme=id;
  if(!saveStore()){toast('Gagal menyimpan tema.');return}
  applyTheme();
  render('settings');
  toast('Tampilan "'+THEMES.find(t=>t.id===id).name+'" diterapkan.');
}
function themeCard(t,locked){
  const sel=(store.theme||'espresso')===t.id;
  /* tema restoran = identitas Owner: non-Owner hanya melihat (read-only) */
  return '<button class="theme-card'+(sel?' selected':'')+(locked?' is-locked':'')+'"'+(locked?' disabled title="Tampilan restoran hanya dapat diubah oleh Owner"':' data-action="set-theme:'+t.id+'"')+' aria-pressed="'+(sel?'true':'false')+'">'+
    '<span class="theme-sw">'+t.sw.map(c=>'<i style="background:'+c+'"></i>').join('')+'</span>'+
    '<b>'+esc(t.name)+'<span class="theme-ok">✓ Terpilih</span></b><small>'+esc(t.desc)+'</small></button>';
}
function providerCard(p){
  const acc=store.accounts[p.id];
  const right=acc
    ? '<span class="provider-badge">● Aktif</span><button class="btn btn-ghost" data-action="disconnect:'+p.id+'">Putuskan</button>'
    : '<button class="btn btn-primary" data-action="connect:'+p.id+'">Hubungkan</button>';
  return '<div class="provider-card'+(acc?' connected':'')+'"><span class="provider-mark" style="--pm:'+p.hue+'">'+p.mark+'</span><div class="provider-info"><b>'+p.name+'</b><small>'+(acc?'Tersambung · '+esc(acc.handle):p.desc)+'</small></div>'+right+'</div>';
}
/* ---------- Profil pribadi pengguna (user_profile) ----------
   Tersimpan di server lewat /api/profile — TERPISAH dari identitas restoran
   (workspace). Hanya pemilik sesi yang boleh mengubah profilnya sendiri. */
let pfTimer=null;
/* baca nilai kolom Profil Pribadi -> patch yang benar-benar berubah */
function profilePatchFromDom(){
  const u=sessionUser();
  if(!u)return null;
  const nameEl=document.getElementById('pfName');
  const phoneEl=document.getElementById('pfPhone');
  if(!nameEl&&!phoneEl)return null;
  const patch={};
  const nm=String(nameEl?nameEl.value:'').trim();
  const ph=String(phoneEl?phoneEl.value:'').trim();
  if(nm&&nm!==String(u.name||''))patch.name=nm;
  if(ph!==String(u.phone||''))patch.phone=ph;
  return patch;
}
function saveProfilePatch(patch,note){
  const u=sessionUser();
  if(!u){toast('Masuk dengan akun Anda untuk mengubah profil pribadi.');return Promise.resolve(null)}
  if(!patch||!Object.keys(patch).length)return Promise.resolve(null);
  return window.RasaAPI.put('/api/profile',patch).then(res=>{
    const s=window.RasaSession;
    if(s.user&&res&&res.user)Object.assign(s.user,res.user);
    else if(s.user&&res&&res.profile)Object.assign(s.user,res.profile);
    applyIdentity();
    /* baris "Anda" di panel Staf & Role ikut terupdate seketika
       (kolom No Telepon / nama tampilan) tanpa menyegarkan halaman */
    if(window.RasaRoles&&window.RasaRoles.syncSelfRow&&res){
      window.RasaRoles.syncSelfRow(res.user||res.profile||sessionUser()||null);
    }
    if(note)toast(note);
    return res;
  }).catch(e=>{toast(e.message);return null});
}
function scheduleProfileSave(){
  clearTimeout(pfTimer);
  /* nilai dibaca SEKARANG (saat pengguna mengetik) — bukan saat jeda selesai,
     agar tidak hilang bila panel sempat digambar ulang di tengah mengetik */
  const patch=profilePatchFromDom();
  if(!patch||!Object.keys(patch).length)return;
  pfTimer=setTimeout(()=>{pfTimer=null;saveProfilePatch(patch,'Profil pribadi diperbarui.')},700);
}
/* simpan seketika saat kolom ditinggalkan (blur / Enter) — tanpa menunggu jeda */
function flushProfileSave(){
  if(!pfTimer)return;
  clearTimeout(pfTimer);pfTimer=null;
  const patch=profilePatchFromDom();
  if(patch&&Object.keys(patch).length)saveProfilePatch(patch,'Profil pribadi diperbarui.');
}
/* simpan seketika saat Enter pada kolom nama/telepon — memberi umpan
   balik pasti; tanpa tombol simpan (penyimpanan sudah otomatis) */
function profileSaveNow(){
  const patch=profilePatchFromDom();
  if(!patch||!Object.keys(patch).length){toast('Tidak ada perubahan pada profil pribadi Anda.');return}
  clearTimeout(pfTimer);pfTimer=null;
  saveProfilePatch(patch,'Profil pribadi tersimpan ✓');
}
function handleProfilePhoto(file){
  if(!sessionUser()){toast('Masuk dengan akun Anda untuk mengubah foto profil.');return}
  if(!file)return;
  if(!/^image\//.test(file.type)){toast('Pilih file gambar (JPG atau PNG).');return}
  if(file.size>8*1024*1024){toast('Ukuran gambar maksimal 8 MB.');return}
  const reader=new FileReader();
  reader.onload=e=>cropSquare(e.target.result,320,url=>{
    saveProfilePatch({avatar:url},'Foto profil pribadi diperbarui — hanya milik Anda, tidak mengubah logo restoran.').then(()=>{
      render('settings',true);
    });
  });
  reader.onerror=()=>toast('File gagal dibaca.');
  reader.readAsDataURL(file);
}
function removeProfilePhoto(){
  saveProfilePatch({avatar:''},'Foto profil pribadi dihapus.').then(()=>{render('settings',true)});
}
function askLogoutAll(){
  if(!sessionUser()){window.RasaAuth&&window.RasaAuth.showGate();return}
  openModal('<div class="modal-head"><span class="provider-mark" style="--pm:#b0473a">⏻</span><div><b>Keluar dari semua perangkat?</b><small>'+esc(sessionUser().email||'')+'</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div>'+
    '<p class="modal-text">Seluruh sesi aktif akun ini — termasuk perangkat ini — langsung dicabut di server. Masuk kembali dengan kode OTP ke email Anda untuk melanjutkan.</p>'+
    '<div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button><button class="btn btn-danger" data-action="profile-logout-all-confirm">Cabut semua sesi</button></div>');
}
async function logoutAllConfirmed(){
  closeModal();
  try{
    await window.RasaAPI.post('/api/auth/logout-all');
  }catch(e){toast(e.message);return}
  window.RasaSession.clear();
  window.RasaSync.stop();
  applyIdentity();
  toast('Seluruh sesi akun berhasil dicabut.');
  if(window.RasaAuth)window.RasaAuth.showGate('Seluruh sesi akun telah dicabut. Masuk kembali dengan kode OTP untuk melanjutkan.');
}
function profilePanel(){
  const u=sessionUser();
  if(!u)return '';
  const ini=initialsOf(u.name||u.email||'');
  const photo=String(u.avatar||'');
  return `
    <div class="panel span-2" id="profilePanel">
      <div class="panel-head"><div><div class="panel-title">Profil pribadi Anda</div>
      <div class="panel-caption">Terpisah dari identitas restoran · hanya Anda yang dapat mengubah data ini</div></div>
      <span class="badge-role">${esc(roleName(u.role))}</span></div>
      <div class="profile-editor">
        <div class="settings-avatar personal-avatar" id="pfAvatarPreview">${photo?'<img src="'+photo+'" alt="Foto profil pribadi">':esc(ini)}</div>
        <div class="profile-actions">
          <label class="btn btn-primary" for="pfPhotoInput"><span class="btn-icon">📷</span> Ganti foto profil</label>
          <input type="file" id="pfPhotoInput" accept="image/*" hidden>
          ${photo?'<button class="btn" data-action="profile-photo-remove">Hapus foto</button>':''}
          <small>Foto profil pribadi (JPG/PNG maksimal 8 MB, dipotong persegi). Foto ini <b>tidak memengaruhi</b> logo restoran maupun foto staf lain.</small>
        </div>
      </div>
      <div class="field-row">
        <label class="field"><span>Nama tampilan</span><input class="input" id="pfName" value="${esc(u.name||'')}" maxlength="60" placeholder="Nama Anda" autocomplete="off"></label>
        <label class="field"><span>Nomor telepon pribadi</span><input class="input" id="pfPhone" value="${esc(u.phone||'')}" maxlength="24" placeholder="0812-3456-7890" autocomplete="off"></label>
      </div>
      <div class="field-row">
        <label class="field"><span>Jabatan (role)</span><input class="input" value="${esc(roleName(u.role))}" disabled><small class="subcell">Diatur oleh Owner lewat halaman Staf &amp; Role — tidak bisa diubah sendiri</small></label>
        <label class="field"><span>Email akun</span><input class="input" value="${esc(u.email||'')}" disabled><small class="subcell">Perubahan email hanya melalui kebijakan Owner</small></label>
      </div>
      <div class="pf-security">
        <div><b>Keamanan akun</b><small>Masuk memakai kode OTP 6 digit ke email Anda — tidak ada kata sandi yang disimpan di server. Bila merasa sesi Anda tidak aman, cabut seluruh sesi aktif dari semua perangkat.</small></div>
        <button class="btn btn-danger" data-action="profile-logout-all">⏻ Keluar dari semua perangkat</button>
      </div>
      <div class="hint">Perubahan nama, telepon, dan foto profil tersimpan otomatis setelah Anda berhenti mengetik dan hanya berlaku untuk akun Anda — <b>tidak mengubah</b> nama Owner, nama restoran, maupun data staf lain. Tampilan warna mengikuti <b>tema restoran</b> yang dipilih Owner.</div>
    </div>`;
}
function settingsPage(){
  const linked=providers.filter(p=>store.accounts[p.id]).length;
  const owner=ownerEdit();                 /* mode lokal ATAU sesi Owner */
  const dis=owner?'':' disabled';          /* kolom identitas restoran = read-only */
  const lock=owner?'':' <span class="ro-lock">🔒 Owner</span>';
  const roNote=owner?'':'<div class="ro-note"><b>🔒 Identitas restoran</b> — hanya <b>Owner</b> yang boleh mengubah bagian ini. Anda hanya dapat melihatnya; permintaan perubahan lewat API pun ditolak oleh server.</div>';
  return `${heading('Pengaturan & akun',owner?'Atur identitas restoran, profil pribadi Anda, dan akun yang ditautkan — semua perubahan tersimpan otomatis dan tersinkron dengan seluruh perangkat.':'Lihat identitas restoran (diatur Owner), kelola profil pribadi Anda, dan sesuaikan tampilan akun ini.','')}
  <div class="settings-grid">
    <div class="panel">
      <div class="panel-head"><div><div class="panel-title">Foto profil & pemilik</div><div class="panel-caption">Logo restoran — tampil di sidebar, struk, dan seluruh akun staf${lock}</div></div></div>
      <div class="profile-editor">
        <div class="settings-avatar"></div>
        ${owner?`<div class="profile-actions">
          <label class="btn btn-primary" for="avatarInput"><span class="btn-icon">📷</span> Ganti foto</label>
          <input type="file" id="avatarInput" accept="image/*" hidden>
          <button class="btn" data-action="remove-avatar">Hapus foto</button>
          <small>Format JPG/PNG, maksimal 8 MB, dipotong otomatis jadi persegi. Foto ini juga otomatis dipakai sebagai <b>logo di pojok kiri atas</b> — tampil konsisten untuk semua akun staf.</small>
        </div>`:`<div class="profile-actions"><small>Logo restoran hanya dapat diubah oleh <b>Owner</b>. Untuk foto profil Anda sendiri, gunakan panel <b>Profil pribadi Anda</b> di bawah.</small></div>`}
      </div>
      <label class="field"><span>Nama pemilik</span><input class="input" id="ownerInput" value="${esc(store.ownerName)}" maxlength="40" placeholder="Nama Anda"${dis}></label>
      <label class="field"><span>Jabatan</span><input class="input" id="roleInput" value="${esc(store.ownerRole)}" maxlength="24" placeholder="Owner"${dis}></label>
      <div class="hint">Logo <b>brand</b>, judul tab browser, dan kalimat sapaan pada halaman Ringkasan otomatis mengikuti <b>nama restoran</b> di panel Identitas restoran.</div>
      ${roNote}
    </div>

    <div class="panel">
      <div class="panel-head"><div><div class="panel-title">Identitas restoran</div><div class="panel-caption">Nama tampil langsung di sidebar dan judul halaman${lock}</div></div></div>
      <label class="field"><span>Nama restoran</span><input class="input" id="restoInput" value="${esc(store.restaurantName)}" maxlength="34" placeholder="Nama restoran Anda"${dis}></label>
      <div class="name-preview"><span class="np-mark">⌂</span><span><b id="namePreviewText">${esc(store.restaurantName)}</b><small id="namePreviewLoc">${esc(store.restaurantLocation)}</small></span></div>
      <div class="name-preview" style="margin-top:10px"><span class="np-mark" id="brandPreviewMark">r.</span><span><b id="brandPreviewText">${esc(brandLabel())}</b><small>Logo brand & judul tab</small></span></div>
      <div class="hint">Perubahan tersimpan otomatis saat Anda mengetik. Klik profil di sidebar untuk kembali ke sini kapan saja.</div>
      ${roNote}
    </div>

    ${profilePanel()}

    <div class="panel span-2">
      <div class="panel-head"><div><div class="panel-title">Kontak & media sosial restoran</div><div class="panel-caption">Tampil di struk pelanggan, bagikan struk WhatsApp/email, dan halaman publik${lock}</div></div></div>
      <label class="field"><span>Alamat restoran</span><input class="input" id="restoAddress" value="${esc(store.restoAddress||'')}" maxlength="90" placeholder="Jl. Merdeka No. 12, Jakarta Selatan"${dis}></label>
      <div class="field-row">
        <label class="field"><span>Nomor telepon / WhatsApp</span><input class="input" id="restoPhone" value="${esc(store.restoPhone||'')}" maxlength="24" placeholder="0812-3456-7890" autocomplete="off"${dis}></label>
        <label class="field"><span>Email restoran</span><input class="input" id="restoEmail" type="email" value="${esc(store.restoEmail||'')}" maxlength="60" placeholder="halo@rasa.id" autocomplete="off"${dis}></label>
      </div>
      <div class="field-row">
        <label class="field"><span>Website</span><input class="input" id="restoWebsite" value="${esc(store.restoWebsite||'')}" maxlength="60" placeholder="rasa.id" autocomplete="off"${dis}></label>
        <label class="field"><span>Media sosial</span><input class="input" id="restoSocial" value="${esc(store.restoSocial||'')}" maxlength="60" placeholder="@rasa.id" autocomplete="off"${dis}></label>
      </div>
      <div class="hint">Data ini menjadi <b>satu-satunya</b> sumber identitas kontak pada struk pelanggan (bagian identitas dan bagian bawah struk). Isi yang kosong otomatis memakai nama lokasi / cabang di atas.</div>
      ${roNote}
    </div>

    <div class="panel span-2">
      <div class="panel-head"><div><div class="panel-title">Tampilan & warna</div><div class="panel-caption">6 pilihan color grading — ${owner?'bebas diganti kapan saja, tersimpan otomatis':'pilihan Owner untuk seluruh staf'}</div></div></div>
      <div class="theme-grid">${THEMES.map(t=>owner?themeCard(t):themeCard(t,true)).join('')}</div>
      <div class="hint">Tema mengubah warna sidebar, kanvas, tombol, aksen, kartu, hingga grafik Ringkasan sekaligus. Pilihan tema <b>tetap dipertahankan</b> meski data operasional di-reset.${owner?'':' Seluruh akun staf (termasuk Anda) <b>otomatis mengikuti tema restoran</b> ini — pilihan hanya dapat diubah Owner.'}</div>
      ${roNote}
    </div>

    <div class="panel span-2">
      <div class="panel-head"><div><div class="panel-title">Lokasi cabang & Google Maps</div><div class="panel-caption">Tentukan titik koordinat agar setiap orang bisa membuka lokasi cabang Anda${lock}</div></div><button class="link-btn" data-action="open-maps">Buka di Google Maps ↗</button></div>
      <div class="map-grid">
        <div>
          <label class="field"><span>Nama lokasi / cabang</span><input class="input" id="locInput" value="${esc(store.restaurantLocation)}" maxlength="40" placeholder="Kota / area / cabang"${dis}></label>
          <div class="field-row">
            <label class="field"><span>Latitude</span><input class="input" id="latInput" inputmode="decimal" value="${esc(store.lat)}" placeholder="-6.244170" autocomplete="off"${dis}></label>
            <label class="field"><span>Longitude</span><input class="input" id="lngInput" inputmode="decimal" value="${esc(store.lng)}" placeholder="106.799300" autocomplete="off"${dis}></label>
          </div>
          <div class="btn-row">
            ${owner?'<button class="btn btn-primary" data-action="use-location">◎ Gunakan lokasi saya</button>':''}
            <button class="btn" data-action="open-maps">Lihat di peta</button>
          </div>
          ${owner?`<div class="field-row paste-row">
            <label class="field"><span>atau tempel tautan Google Maps</span><input class="input" id="mapsPaste" placeholder="https://www.google.com/maps/place/…" autocomplete="off"></label>
            <button class="btn paste-btn" data-action="paste-maps">Ambil koordinat</button>
          </div>`:''}
        </div>
        <div class="map-preview">
          <div class="map-pin">⌖</div>
          <b id="mapPreviewName">${esc(store.restaurantName)}</b>
          <small id="mapPreviewAddr">${esc(store.restaurantLocation)}</small>
          <code id="coordPreviewText">${validLatLng()?esc(store.lat)+', '+esc(store.lng):'Koordinat belum diatur'}</code>
          <button class="map-link${validLatLng()?'':' is-disabled'}" id="mapLink" data-action="open-maps">Buka Google Maps ↗</button>
        </div>
      </div>
      <div class="hint">Isi manual <b>Latitude/Longitude</b>, klik <b>Gunakan lokasi saya</b> (izin GPS browser), atau tempel tautan Google Maps — koordinat tersimpan bersama cabang sehingga link peta bisa dibagikan ke siapa saja.</div>
      ${roNote}
    </div>

    ${statusPanel()}

    ${window.RasaAuth?RasaAuth.accountPanel():''}

    <div class="panel span-2">
      <div class="panel-head"><div><div class="panel-title">Tautan akun & masuk</div><div class="panel-caption">Gunakan akun ini untuk login dan sinkronisasi · ${linked} dari ${providers.length} tersambung</div></div><button class="link-btn" data-action="logout">Keluar dari sesi</button></div>
      <div class="provider-list">${providers.map(providerCard).join('')}</div>
      <div class="hint">Status tautan disimpan pada browser ini (localStorage). Implementasi produksi perlu OAuth 2.0 ke server backend.</div>
    </div>
  </div>`;
}
/* ---------- Tautan langsung (deep link) per halaman ----------
   URL selalu mencerminkan halaman yang dibuka, sehingga membuka
   /#reservations secara langsung melewati pemeriksaan izin yang sama
   dengan klik menu (guard ada di core/roles.js). */
function pageFromHash(){
  try{return String(location.hash||'').replace(/^#/,'').split('?')[0]||'overview'}catch(e){return 'overview'}
}
function syncHash(page){
  try{
    const want=(page&&page!=='overview')?'#'+page:'';
    if((location.hash||'')===want)return;
    history.replaceState(null,'',location.pathname+location.search+want);
  }catch(e){}
}

const renderers={overview:dashboard,orders:ordersPage,kitchen:kitchenPage,pelayan:pelayanPage,'pelayan-meja':pelayanMejaPage,reservations:reservationsPage,menu:menuPage,inventory:inventoryPage,recipes:recipesPage,procurement:procurementPage,finance:financePage,reports:reportsPage,settings:settingsPage};
/* Responsive: setiap tabel SELALU dibungkus .table-wrap agar lebarnya
   tidak pernah memaksa halaman melebar (zoom out manual di HP).
   Bergulir hanya di area tabel, teks & ukuran huruf tetap terbaca. */
function wrapTables(root){
  const scope=root&&root.querySelectorAll?root:document;
  scope.querySelectorAll('table').forEach(t=>{
    if(!t.closest('.table-wrap')){
      const w=document.createElement('div');
      w.className='table-wrap';
      t.parentNode.insertBefore(w,t);
      w.appendChild(t);
    }
    /* Tabel tanpa baris data (hanya pesan empty-state) dibuat selebar
       layar + header boleh wrap, agar pesannya terbaca penuh tanpa
       harus bergulir horizontal. */
    const dataRows=Array.from(t.querySelectorAll('tbody tr'))
      .filter(r=>!r.querySelector('td.empty-state'));
    t.classList.toggle('is-empty',dataRows.length===0);
  });
  /* Pesan empty-state dibungkus span sticky agar tetap terlihat saat
     tabel digulir horizontal (lebar tabel mengikuti judul kolom). */
  scope.querySelectorAll('td.empty-state').forEach(td=>{
    if(td.querySelector(':scope > .es-pin'))return;
    const s=document.createElement('span');
    s.className='es-pin';
    while(td.firstChild)s.appendChild(td.firstChild);
    td.appendChild(s);
  });
}
window.RASA_wrapTables=wrapTables;

function render(page='overview',keepScroll){
  const y=(typeof window!=='undefined'&&window.scrollY)||0;
  currentPage=page;
  syncHash(page);
  const pc=document.getElementById('pageContent');
  pc.innerHTML=(renderers[page]||dashboard)();
  const banner=statusBanner();
  if(banner)pc.insertAdjacentHTML('afterbegin',banner);
  wrapTables(pc);
  document.getElementById('crumb').textContent=pageNames[page]||'Ringkasan';
  document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
  syncTabActive();
  closeSidebar();
  applyIdentity();
  if(page==='menu')filterMenuDom();   /* terapkan kata kunci POS yang tersimpan */
  const badge=document.querySelector('.nav-item[data-page="orders"] .nav-count');
  if(badge)badge.textContent=String(orders.filter(o=>o.cls==='preparing').length);
  const pBadge=document.querySelector('.nav-item[data-page="pelayan"] .nav-count');
  if(pBadge)pBadge.textContent=String(orders.filter(o=>o.cls==='ready').length);
  if(keepScroll&&window.scrollTo)window.scrollTo(0,y);else window.scrollTo(0,0);
  animateChart();
}
function closeSidebar(){
  const sb=document.getElementById('sidebar');if(sb)sb.classList.remove('open');
  const bd=document.getElementById('sidebarBackdrop');if(bd)bd.classList.remove('show');
}
/* Bilah tab bawah (mobile) selalu menunjukkan SATU tab yang aktif:
   - halaman yang punya tab sendiri → tab itu (sudah diatur render());
   - halaman lain (Reservasi, Persediaan, Pengaturan, …) → tab "Lainnya";
   - layar izin/ditolak → tab Ringkasan (halaman penggantinya Ringkasan).
   Tanpa ini bilah tab bisa terlihat "tidak sinkron" karena tidak ada
   satupun tab yang menyala, terutama setelah wewenang staf dicabut. */
function syncTabActive(){
  const tb=document.getElementById('tabbar');if(!tb)return;
  const vis=Array.prototype.filter.call(tb.querySelectorAll('.nav-item'),b=>!b.hidden&&getComputedStyle(b).display!=='none');
  if(!vis.length)return;
  if(vis.some(b=>b.classList.contains('active')))return;
  vis.forEach(b=>b.classList.remove('active'));
  const fb=vis.find(b=>b.dataset.action==='open-sidebar')||vis.find(b=>b.dataset.page==='overview');
  if(fb)fb.classList.add('active');
}
function openSidebar(){
  const sb=document.getElementById('sidebar');if(!sb)return;
  const opened=sb.classList.toggle('open');
  const bd=document.getElementById('sidebarBackdrop');
  if(bd)bd.classList.toggle('show',opened);
  if(opened){const first=sb.querySelector('.nav-item:not([hidden])');if(first&&first.focus)first.focus()}
}
/* KDS auto-refresh (Blok G): reservasi jatuh tempo naik kolom & label umur pesanan ikut berdetak */
let kdsTimer=null;
let kdsVisibilityBound=false;
function kdsTick(){
  if(document.hidden)return;
  const before=orders.filter(o=>o.cls==='scheduled').length;
  promoteDueScheduled();
  const after=orders.filter(o=>o.cls==='scheduled').length;
  if(currentPage==='kitchen'){
    if(before!==after){render('kitchen',true);return}
    document.querySelectorAll('.ticket-age[data-id]').forEach(el=>{
      const o=orders.find(x=>String(x.id)===el.getAttribute('data-id'));
      if(!o)return;
      if(o.cls==='scheduled'){
        const cd=countdownOf({date:o.resDate||todayIso(),time:o.resTime||o.time});
        if(!cd)return;
        el.textContent='⏱ '+cd.label;
        el.classList.toggle('warm',cd.level==='soon');
        el.classList.toggle('hot',cd.level==='urgent'||cd.level==='past');
        el.classList.toggle('far',cd.level==='far');
        el.classList.toggle('sched',true);
        return;
      }
      const m=orderAgeMin(o);
      if(m<0)return;
      el.textContent='⏱ '+m+' mnt';
      el.classList.toggle('hot',m>=15);
      el.classList.toggle('warm',m>=8&&m<15);
      el.classList.toggle('far',false);
    });
  }
}
function startKdsTimer(){
  if(kdsTimer)return;
  kdsTimer=setInterval(kdsTick,20000);
  if(!kdsVisibilityBound){
    kdsVisibilityBound=true;
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden)return;
      if(!kdsTimer)kdsTimer=setInterval(kdsTick,20000);
      kdsTick();
    });
  }
}
/* ---------- Guard izin per aksi ----------
   Setiap aksi yang mengubah data dicek dulu di sini (dan tetap divalidasi
   backend pada /api/*), jadi staf yang wewenangnya dicabut tidak hanya
   kehilangan menu — tombol aksinya juga mati. */
const PERM_MODULE_LABEL={overview:'Ringkasan',pos:'POS / Kasir',orders:'Pesanan',kitchen:'Kitchen Display',antar:'Antar Ke Meja','clear-table':'Kosongkan Meja',tables:'Meja',reservations:'Reservasi',menu:'Menu & produk',inventory:'Persediaan',recipes:'Resep / BOM',procurement:'Pengadaan',staff:'Staf',shifts:'Shift',customers:'Pelanggan',finance:'Keuangan',accounting:'Accounting',reports:'Laporan',analytics:'Analytics',alerts:'Alert Center',audit:'Audit log',settings:'Pengaturan',permissions:'Permission'};
const PERM_ACTION_LABEL={read:'membuka',create:'menambah',update:'mengubah',delete:'menghapus',approve:'menyetujui',export:'mengekspor'};
const ACTION_PERM={
  'booking':['reservations','create'],'save-res':['reservations','create'],'res-confirm':['reservations','create'],'res-commit':['reservations','create'],
  'edit-res:':['reservations','update'],'toggle-dp:':['reservations','update'],'cancel-res:':['reservations','update'],'confirm-cancel-res:':['reservations','update'],'del-res:':['reservations','update'],
  'clear-res-history':['reservations','delete'],'confirm-clear-res-history':['reservations','delete'],'acc-clear-table:':['clear-table','update'],
  'tables-manage':['tables','update'],'tables-add':['tables','update'],'tables-del:':['tables','update'],'tables-save':['tables','update'],
  'add-menu':['menu','create'],'save-menu:':['menu','update'],'edit-menu:':['menu','update'],'delete-menu:':['menu','delete'],
  'add-variant:':['orders|antar','update'],'pick-variant:':['orders|antar','update'],'remove-menu-image':['menu','update'],
  'start-prep:':['orders','update'],'mark-ready:':['orders','update'],'kds-recipe:':['recipes','read'],
  'kds-start-close:':['orders','update'],'kds-ready-close:':['orders','update'],
  'cancel-order:':['orders','update'],'confirm-cancel-order:':['orders','update'],
  'deliver-start:':['orders|antar','update'],'serve-order:':['orders|antar','update'],'deliver-done:':['orders|antar','update'],'start-prep':['orders','update'],
  'clear-orders':['orders','delete'],'confirm-clear-orders':['orders','delete'],
  'inv-add':['inventory','create'],'inv-edit:':['inventory','update'],'inv-adjust:':['inventory','update'],'save-inv:':['inventory','update'],'save-inv:new':['inventory','create'],'save-adjust:':['inventory','update'],'inv-del:':['inventory','delete'],'inv-del-confirm:':['inventory','delete'],
  'inv-opname':['inventory','update'],'save-opname':['inventory','update'],
  'pr-new':['procurement','create'],'po-new':['procurement','create'],'po-quick':['procurement','create'],
  'doc-line-add':['procurement','create'],'doc-line-del:':['procurement','create'],'doc-save':['procurement','create'],
  'po-send:':['procurement','approve'],'po-recv:':['procurement','update'],'po-invoice:':['procurement','update'],'po-pay:':['procurement','update'],
  'pr-approve:':['procurement','approve'],'pr-reject:':['procurement','approve'],'pr-po:':['procurement','create'],
  'sup-new':['procurement','create'],'sup-edit:':['procurement','update'],'sup-save':['procurement','update'],
  'sup-line-add':['procurement','update'],'sup-line-del:':['procurement','update'],'sup-order:':['procurement','create'],
  'sup-del:':['procurement','delete'],'sup-del-confirm:':['procurement','delete'],
  'rep-type:':['reports','read'],'rep-period:':['reports','read'],'rep-drill:':['reports','read'],
  'rep-reset':['reports','read'],'rep-export':['reports','export'],
  'recipe-new':['recipes','update'],'recipe-new-open':['recipes','update'],'recipe-new-create':['recipes','update'],
  'recipe-add':['recipes','update'],'recipe-add-pack':['recipes','update'],
  'recipe-edit:':['recipes','read'],'recipe-save':['recipes','update'],'recipe-remove:':['recipes','update'],
  'recipe-dup':['recipes','update'],'recipe-dup-apply':['recipes','update'],
  'recipe-toggle-kind:':['recipes','update'],
  'recipe-apply-price':['menu','update'],'recipe-back':['recipes','read'],'recipe-filter:':['recipes','read'],
  'menu-bom-add':['recipes','update'],'menu-bom-remove:':['recipes','update'],'menu-open-studio:':['recipes','read'],
  'journal-add':['accounting','create'],'journal-save':['accounting','create'],'journal-line-add':['accounting','create'],'export-journal':['accounting','export'],
  'expense-add':['accounting','create'],'expense-save':['accounting','create'],
  'expense-remove-open':['accounting','delete'],'expense-del-ask:':['accounting','delete'],'expense-del:':['accounting','delete'],
  'expense-remind-ack:':['accounting','update'],'expense-remind-confirm:':['accounting','update'],
  'staff-toggle:':['staff','update'],'staff-del:':['staff','delete'],'staff-del-confirm:':['staff','delete'],'staff-perms:':['permissions','update'],
  'staff-add':['staff','create'],'staff-add-save':['staff','create'],'staff-edit:':['staff','update'],'staff-edit-save:':['staff','update'],
  'staff-deact-confirm:':['staff','update'],'staff-perms-save:':['permissions','update'],
  'invite-send':['staff','create'],'invite-form-toggle':['staff','create'],'invite-revoke:':['staff','delete'],'invite-revoke-confirm:':['staff','delete'],
  'checkout':['orders|antar','update'],'pay-now':['orders|antar','update'],
  'reset-data':['settings','delete']
};
function actionAllowed(action){
  const key=String(action||'');
  const rule=ACTION_PERM[key]||ACTION_PERM[key.split(':')[0]+':'];
  if(!rule)return true;
  /* rule[0] boleh berisi beberapa modul dipisah '|' — cukup satu yang berhak
     (mis. aksi antar pesanan diperbolehkan oleh modul orders ATAU antar). */
  const mods=String(rule[0]).split('|');
  if(window.canPerm&&mods.some(m=>window.canPerm(m,rule[1])))return true;
  const label=mods.map(m=>PERM_MODULE_LABEL[m]||m).join(' / ');
  toast('Anda tidak punya izin untuk '+PERM_ACTION_LABEL[rule[1]]+' '+
    label+'. Minta Owner memberikan wewenang tersebut.');
  return false;
}
let toastTimer;function toast(msg){const el=document.getElementById('toast');el.textContent=msg;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),2600)}
document.addEventListener('click',e=>{
  const nav=e.target.closest('[data-page]');
  if(nav){if(nav.dataset.page==='recipes'){recipeStudioPid='';recipeStudioVariant='';recipeDraft=null}closeModal();render(nav.dataset.page);return}
  const filter=e.target.closest('[data-filter]');
  if(filter){document.querySelectorAll('.filter-chip').forEach(x=>x.classList.remove('selected'));filter.classList.add('selected');let subset=filter.dataset.filter==='Semua'?orders:orders.filter(o=>o.status===filter.dataset.filter);const tbody=document.querySelector('.orders-panel tbody');if(tbody)tbody.innerHTML=tableRows(subset);return}
  const mcat=e.target.closest('[data-menucat]');
  if(mcat){activeMenuCat=mcat.getAttribute('data-menucat')||'Semua';render('menu',true);return}
  const el=e.target.closest('[data-action]');
  if(!el)return;
  const action=el.dataset.action;
  if(!actionAllowed(action))return;   /* izin dicek sebelum aksi dijalankan */
  const arg=action.includes(':')?action.split(':')[1]:'';
  /* --- proteksi identitas restoran di frontend (server juga menolak) --- */
  if((action==='remove-avatar'||action==='use-location'||action==='paste-maps'||action.startsWith('set-theme:'))&&!ownerEdit()){
    toast('Identitas restoran hanya dapat diubah oleh Owner.');return}
  if(action==='close-modal'||action==='finish-auth'){closeModal();return}
  if(action==='remove-avatar'){removeAvatar();return}
  /* --- profil pribadi (hanya sesi login milik sendiri) --- */
  if(action==='profile-photo-remove'){removeProfilePhoto();return}
  if(action==='profile-logout-all'){askLogoutAll();return}
  if(action==='profile-logout-all-confirm'){logoutAllConfirmed();return}
  if(action==='booking'){openResForm();return}
  if(action==='tables-manage'){openTablesManage();return}
  if(action==='tables-add'){tablesAdd();return}
  if(action.startsWith('tables-del:')){tablesDel(arg);return}
  if(action==='tables-save'){tablesSave();return}
  if(action==='save-res'||action==='res-confirm'){openResConfirm();return}
  if(action==='res-back'){resBackToForm();return}
  if(action==='res-commit'){commitRes();return}
  if(action.startsWith('edit-res:')){openResForm(arg);return}
  if(action.startsWith('cancel-res:')){askCancelRes(arg);return}
  if(action.startsWith('confirm-cancel-res:')){cancelRes(arg);return}
  if(action==='clear-res-history'){askClearResHistory();return}
  if(action==='confirm-clear-res-history'){clearResHistory();return}
  if(action.startsWith('acc-clear-table:')){accClearTable(arg);return}
  if(action.startsWith('del-res:')){askCancelRes(arg);return}
  if(action.startsWith('res-menu-inc:')){resMenuInc(arg);return}
  if(action.startsWith('res-menu-dec:')){resMenuDec(arg);return}
  if(action.startsWith('res-pick-table:')){resPickTable(arg);return}
  if(action.startsWith('toggle-dp:')){toggleDp(arg);return}
  if(action==='refresh-dash'){refreshDashboard();return}
  if(action==='reset-data'){askResetData();return}
  if(action==='reset-step1'){askResetConfirm();return}
  if(action==='confirm-reset'){resetAllData();return}
  if(action.startsWith('set-theme:')){setTheme(arg);return}
  if(action.startsWith('cart-add:')){const parts=String(arg).split('|');addToCart(parts[0],parts[1]||'',1);return}
  if(action.startsWith('cart-sub:')){subFromCart(arg);return}
  if(action.startsWith('pick-variant:')){openVariantPicker(arg);return}
  if(action.startsWith('add-variant:')){confirmVariant(arg);return}
  if(action==='add-menu'){openMenuForm('new');return}
  if(action.startsWith('edit-menu:')){openMenuForm(arg);return}
  if(action.startsWith('save-menu:')){saveMenu(arg);return}
  if(action.startsWith('delete-menu:')){deleteMenu(arg);return}
  if(action==='remove-menu-image'){clearMenuImage();return}
  if(action==='clear-orders'){askClearOrders();return}
  if(action==='confirm-clear-orders'){clearOrders();return}
  if(action.startsWith('remove-line:')){removeLine(arg);return}
  if(action==='clear-cart'){clearCart();return}
  if(action.startsWith('cancel-order:')){askCancelOrder(arg);return}
  if(action.startsWith('confirm-cancel-order:')){cancelOrder(arg);return}
  if(action.startsWith('start-prep:')){advanceOrder(arg,'preparing','Diproses');return}
  if(action.startsWith('mark-ready:')){advanceOrder(arg,'ready','Siap');return}
  if(action.startsWith('kds-recipe:')){openKitchenRecipe(arg);return}
  if(action.startsWith('kds-start-close:')){closeModal();advanceOrder(arg,'preparing','Diproses');return}
  if(action.startsWith('kds-ready-close:')){closeModal();advanceOrder(arg,'ready','Siap');return}
  if(action.startsWith('deliver-start:')){
    if(!(window.canPerm('orders','update')||window.canPerm('antar','update'))){toast('Role Anda tidak punya izin mengubah pesanan.');return}
    advanceOrder(arg,'delivering','Diantar');return}
  if(action.startsWith('serve-order:')){
    /* alur disederhanakan: Acc & antar → langsung Tersaji (tanpa tahap "sedang diantar") */
    if(!(window.canPerm('orders','update')||window.canPerm('antar','update'))){toast('Role Anda tidak punya izin mengubah pesanan.');return}
    advanceOrder(arg,'served','Tersaji');return}
  if(action.startsWith('deliver-done:')){
    if(!(window.canPerm('orders','update')||window.canPerm('antar','update'))){toast('Role Anda tidak punya izin mengubah pesanan.');return}
    advanceOrder(arg,'served','Tersaji');return}
  if(action==='refresh-pelayan'){render('pelayan');toast('Daftar antar ke meja disegarkan.');return}
  if(action==='refresh-kitchen'){render('kitchen');toast('Antrean dapur disegarkan.');return}
  if(action==='menu-search-clear'){clearMenuSearch();return}
  if(action==='open-sidebar'){openSidebar();return}
  if(action==='checkout'){openCheckout();return}
  if(action==='pay-now'){payNow();return}
  if(action==='finish-pay'){finishPay();return}
  if(action==='open-maps'){openMaps();return}
  if(action==='toggle-open'){toggleOpenStatus();return}
  if(action==='copy-status'){copyStatusLink();return}
  if(action==='share-status'){shareStatusLink();return}
  if(action==='use-location'){useMyLocation();return}
  if(action==='paste-maps'){pasteMapsLink();return}
  if(action.startsWith('connect:')){openConnect(arg);return}
  if(action.startsWith('do-auth:')){doAuth(arg);return}
  if(action.startsWith('disconnect:')){askDisconnect(arg);return}
  if(action.startsWith('confirm-disconnect:')){disconnect(arg);return}
  if(action==='logout'){
    openModal('<div class="modal-head"><span class="provider-mark" style="--pm:#a97c2c">⇥</span><div><b>Keluar dari sesi?</b><small>Rasa · '+(store.restaurantName||'Restoran')+'</small></div><button class="modal-close" data-action="close-modal" aria-label="Tutup">×</button></div><p class="modal-text">'+((window.RasaSession&&window.RasaSession.token)?'Sesi akun Anda berakhir di perangkat ini. Data restoran tetap tersimpan di server — masuk lagi dengan email yang sama untuk melanjutkan, atau gunakan email lain untuk mengganti akun.':'Foto profil, nama restoran, dan tautan akun tetap tersimpan di perangkat ini. Anda hanya keluar dari sesi demo ini.')+'</p><div class="modal-actions"><button class="btn" data-action="close-modal">Batal</button><button class="btn btn-danger" data-action="confirm-logout">Keluar</button></div>');
    return}
  if(action==='confirm-logout'){
    closeModal();
    if(window.RasaSession&&window.RasaSession.token){
      const p=window.RasaAuth.logout();
      /* gambar ulang halaman aktif begitu sesi ditutup, agar tombol di
         Dashboard langsung berubah menjadi "Masuk akun" */
      if(p&&p.then)p.then(()=>{try{render(currentPage,true)}catch(e){}}).catch(()=>{});
    }
    else{if(window.RasaAuth){window.RasaAuth.showGate()}else{toast('Anda telah keluar dari sesi demo.')}}
    return}
  if(action==='account-login'){window.RasaAuth.showGate();return}
  if(action==='inv-add'){openInvForm('new');return}
  if(action.startsWith('inv-edit:')){openInvForm(arg);return}
  if(action.startsWith('inv-adjust:')){openInvAdjust(arg);return}
  if(action.startsWith('inv-del:')){askDeleteInv(arg);return}
  if(action.startsWith('inv-del-confirm:')){deleteInv(arg);return}
  if(action.startsWith('save-inv:')){saveInv(arg);return}
  if(action.startsWith('save-adjust:')){saveAdjust(arg);return}
  if(action==='inv-opname'){openInvOpname();return}
  if(action==='save-opname'){saveInvOpname();return}
  if(action==='inv-history'){invHistoryOpen=!invHistoryOpen;render('inventory',true);if(invHistoryOpen)filterInvLogDom();return}
  if(action.startsWith('inv-log:')){invLogFilter=arg||'all';render('inventory',true);filterInvLogDom();return}
  if(action.startsWith('inv-log-of:')){const xi=invById(arg);invHistoryOpen=true;invLogFilter='all';invLogQuery=xi?String(xi.name):'';render('inventory',true);filterInvLogDom();return}
  /* --- Pengadaan (Blok F) --- */
  if(action.startsWith('proc-tab:')){procTab=arg||'po';render('procurement',true);return}
  if(action==='pr-new'){openDocNew('pr');return}
  if(action==='po-new'){openDocNew('po');return}
  if(action==='po-quick'){openPoQuick();return}
  if(action==='doc-line-add'){docLineAdd();return}
  if(action.startsWith('doc-line-del:')){docLineDel(arg);return}
  if(action==='doc-save'){docSave();return}
  if(action.startsWith('po-open:')){openPo(arg);return}
  if(action.startsWith('po-send:')){poSend(arg);return}
  if(action.startsWith('po-recv:')){poRecvSave(arg);return}
  if(action.startsWith('po-invoice:')){poInvoiceSave(arg);return}
  if(action.startsWith('po-pay:')){poPaySave(arg);return}
  if(action.startsWith('pr-approve:')){prDecide(arg,true);return}
  if(action.startsWith('pr-reject:')){prDecide(arg,false);return}
  if(action.startsWith('pr-po:')){prToPo(arg);return}
  if(action==='sup-new'){openSupNew();return}
  if(action.startsWith('sup-edit:')){openSupEdit(arg);return}
  if(action==='sup-line-add'){supLineAdd();return}
  if(action.startsWith('sup-line-del:')){supLineDel(arg);return}
  if(action==='sup-save'){supSave();return}
  if(action.startsWith('sup-order:')){openSupOrder(arg);return}
  if(action.startsWith('sup-del:')){askDeleteSup(arg);return}
  if(action.startsWith('sup-del-confirm:')){deleteSup(arg);return}
  if(action==='recipe-new'){openRecipeNew();return}
  if(action==='recipe-new-open'){recipeNewOpen();return}
  if(action==='recipe-new-create'){recipeNewCreate();return}
  if(action.startsWith('recipe-edit:')){openRecipe(arg);return}
  if(action==='recipe-back'){recipeStudioPid='';recipeStudioVariant='';recipeDraft=null;render('recipes');return}
  if(action.startsWith('recipe-filter:')){recipeListFilter=arg||'all';render('recipes',true);return}
  if(action==='recipe-add'){recipeAdd();return}
  if(action==='recipe-add-pack'){recipeAddPack();return}
  if(action.startsWith('recipe-remove:')){recipeRemove(arg);return}
  if(action.startsWith('recipe-toggle-kind:')){recipeToggleKind(arg);return}
  if(action==='recipe-dup'){openRecipeDup();return}
  if(action==='recipe-dup-apply'){applyRecipeDup();return}
  if(action==='recipe-apply-price'){recipeApplySimPrice();return}
  if(action==='recipe-sim'){recipeSim();return}
  if(action==='recipe-save'){saveRecipe();return}
  if(action==='menu-bom-add'){menuBomAdd();return}
  if(action.startsWith('menu-bom-remove:')){menuBomRemove(arg);return}
  if(action.startsWith('menu-open-studio:')){closeModal();openRecipe(arg);return}
  if(action==='journal-add'){openJournalEntry();return}
  if(action==='expense-add'){openExpenseEntry();return}
  if(action==='expense-save'){saveExpense();return}
  if(action==='expense-remove-open'){openExpenseRemove();return}
  if(action && action.startsWith('expense-del-ask:')){askDeleteExpense(action.slice('expense-del-ask:'.length));return}
  if(action && action.startsWith('expense-del:')){deleteExpense(action.slice('expense-del:'.length));return}
  if(action && action.startsWith('expense-remind-ack:')){ackExpenseRemind(action.slice('expense-remind-ack:'.length));return}
  if(action && action.startsWith('expense-remind-confirm:')){confirmExpenseRemind(action.slice('expense-remind-confirm:'.length));return}
  if(action==='fin-clear'){finFilter={from:'',to:'',cat:'',method:''};render('finance',true);toast('Filter jurnal direset.');return}
  /* --- Laporan (Blok H) --- */
  if(action.startsWith('rep-type:')){repState.type=arg||'sales';render('reports',true);return}
  if(action.startsWith('rep-period:')){repState.period=arg||'month';repState.from='';repState.to='';render('reports',true);return}
  if(action==='rep-reset'){repState={type:'sales',period:'month',from:'',to:''};render('reports',true);toast('Laporan direset ke penjualan bulan ini.');return}
  if(action==='rep-export'){repExport();return}
  if(action.startsWith('rep-drill:')){const parts=String(arg).split('|');openRepDrill(parts[0],parts.slice(1).join('|'));return}
  if(action==='journal-line-add'){journalLineAdd();return}
  if(action.startsWith('journal-line-remove:')){journalLineRemove(arg);return}
  if(action==='journal-save'){saveJournal();return}
  if(action==='export-journal'){exportJournal();return}
  if(action==='account-logout'){window.RasaAuth.logout();return}
  /* ekstensi: modul baru mendaftarkan handler lewat window.RASA.actions.
     Kunci boleh memakai nama penuh ("staff-perms:usr_123") atau nama dasar
     ("staff-perms") — handler dipanggil dengan argumen setelah tanda titik dua. */
  const R=window.RASA;
  const extHandler=(R&&R.actions&&(R.actions[action]||R.actions[action.split(':')[0]]))||null;
  if(extHandler){extHandler(arg,el);return}
  const messages={'date':'Rentang tanggal: '+DATE_LABEL.toLowerCase(),'stock':'Form penyesuaian stok siap dibuka.','po':'Form purchase order siap dibuka.','export':'Laporan berhasil disiapkan untuk ekspor.','audit':'Audit log terbaru telah dimuat.'};
  toast(messages[action]||'Berhasil.');
});

/* Perubahan pengaturan disimpan otomatis saat diketik */
document.addEventListener('input',e=>{
  const id=e.target.id;
  /* --- Kasir: nomor meja berfasilitas menambah biaya ke total --- */
  if(id==='coTable'){coTableFeeHint();return}
  /* --- Catat beban: Total Jumlah Beban ikut berubah saat nominal diketik --- */
  if(id==='exAmount'){updateExpenseTotal();return}
  /* --- Resep & BOM Studio: update HPP & margin real-time saat mengetik --- */
  if(e.target.hasAttribute&&(e.target.hasAttribute('data-bom-qty')||e.target.hasAttribute('data-bom-waste'))){
    const idx=parseInt(e.target.getAttribute('data-bom-qty')??e.target.getAttribute('data-bom-waste'),10);
    if(isFinite(idx))bomSyncRow(idx);
    return;
  }
  if(id==='bomYield'){
    if(recipeDraft){
      const n=parseInt(String(e.target.value||'').replace(/\D/g,''),10);
      recipeDraft.yield=(isFinite(n)&&n>=1&&n<=1000)?n:1;
      refreshBomLive();
    }
    return;
  }
  if(id==='bomOverhead'){
    if(recipeDraft){
      const n=parseAmount(e.target.value);
      recipeDraft.overhead=(isFinite(n)&&n>=0)?Math.round(n):0;
      refreshBomLive();
    }
    return;
  }
  if(id==='bomSimPrice'){
    if(recipeDraft){
      const n=parseInt(String(e.target.value||'').replace(/[^\d]/g,''),10);
      recipeDraft.simPrice=(isFinite(n)&&n>=0)?n:0;
      refreshBomLive();
    }
    return;
  }
  if(id==='bomSku'){if(recipeDraft)recipeDraft.sku=String(e.target.value||'').trim().slice(0,32);return}
  if(id==='bomNotes'){if(recipeDraft)recipeDraft.notes=String(e.target.value||'').slice(0,300);return}
  if(id==='recipeSearch'){recipeListQuery=e.target.value;render('recipes',true);const el=document.getElementById('recipeSearch');if(el){el.focus();try{el.setSelectionRange(el.value.length,el.value.length)}catch(_){}}return}
  /* --- Modal Menu: live HPP & margin saat isi bahan baku / harga jual --- */
  if(e.target.hasAttribute&&(e.target.hasAttribute('data-mbom-qty')||e.target.hasAttribute('data-mbom-waste'))){
    const idx=parseInt(e.target.getAttribute('data-mbom-qty')??e.target.getAttribute('data-mbom-waste'),10);
    if(isFinite(idx))menuBomSyncRow(idx);
    return;
  }
  if(id==='mfPrice'){refreshMenuBomLive();return}
  /* --- penyesuaian stok: pratinjau stok akhir & pencarian riwayat --- */
  if(id==='adjQty'){adjQtyChanged();return}
  if(id==='invLogSearch'){invLogQuery=e.target.value;filterInvLogDom();return}
  /* --- profil pribadi (server /api/profile) — bukan identitas restoran --- */
  if(id==='pfName'||id==='pfPhone'){scheduleProfileSave();return}
  /* --- kolom identitas restoran: hanya Owner yang boleh menulis --- */
  if(['restoInput','locInput','ownerInput','roleInput','restoAddress','restoPhone','restoEmail','restoWebsite','restoSocial','latInput','lngInput'].indexOf(id)>=0&&!ownerEdit()){return}
  if(id==='restoInput'){store.restaurantName=e.target.value}
  else if(id==='locInput'){store.restaurantLocation=e.target.value}
  else if(id==='ownerInput'){store.ownerName=e.target.value}
  else if(id==='roleInput'){store.ownerRole=e.target.value}
  else if(id==='restoAddress'||id==='restoPhone'||id==='restoEmail'||id==='restoWebsite'||id==='restoSocial'){store[id]=e.target.value}
  else if(id==='latInput'||id==='lngInput'){
    store[id==='latInput'?'lat':'lng']=e.target.value.trim();
    saveStore();
    const coord=document.getElementById('coordPreviewText');if(coord)coord.textContent=validLatLng()?(String(store.lat)+', '+String(store.lng)):'Koordinat belum diatur';
    const link=document.getElementById('mapLink');if(link)link.classList.toggle('is-disabled',!validLatLng());
    return;
  }
  else if(id==='pvQty'||e.target.name==='pvV'){pvPickChanged(e.target);return}
  else if(id==='menuSearch'){menuQuery=e.target.value;filterMenuDom();return}
  else if(id==='resName'||id==='resDate'||id==='resTime'||id==='resGuests'||id==='resDeposit'){
    if(!resDraft)return;
    if(id==='resName')resDraft.name=e.target.value;
    else if(id==='resDate'){resDraft.date=e.target.value;resFormRefresh()}
    else if(id==='resTime'){resDraft.time=e.target.value;resFormRefresh()}
    else if(id==='resGuests'){const g=parseInt(e.target.value,10);if(g>=1)resDraft.guests=Math.min(60,g);resFormRefresh()}
    else if(id==='resDeposit'){resDraft.deposit=Math.max(0,parseRp(e.target.value));resSumRefresh()}
    return;
  }
  else return;
  applyIdentity();saveStore();
});

/* Pencarian cepat POS (Blok G) — filter DOM saja supaya fokus keyboard tetap di kolom */
function filterMenuDom(){
  const q=menuQuery.trim().toLowerCase();
  const grid=document.querySelector('.menu-grid');
  if(!grid)return;
  const cards=grid.querySelectorAll('.product-card');
  let shown=0;
  cards.forEach(c=>{
    const hay=c.getAttribute('data-search')||'';
    const ok=!q||hay.indexOf(q)>=0;
    c.hidden=!ok;
    if(ok)shown++;
  });
  let none=grid.querySelector('.no-match');
  /* hanya tampilkan "tidak ada cocok" bila memang ada kartu yang bisa difilter —
     kalau kategorinya kosong, empty-state kategori sudah menjelaskan */
  if(q&&!shown&&cards.length){
    if(!none){
      none=document.createElement('div');
      none.className='empty-state no-match';
      grid.appendChild(none);
    }
    none.innerHTML='Tidak ada menu yang cocok dengan <b>'+esc(menuQuery)+'</b>. Hapus pencarian atau pilih kategori lain.';
    none.hidden=false;
  }else if(none){none.hidden=true}
  const cnt=document.getElementById('menuCount');
  if(cnt)cnt.textContent=String(shown);
  const x=document.querySelector('.menu-search-x');
  if(x)x.hidden=!q;
}
function clearMenuSearch(){
  if(!menuQuery){toast('Pencarian sudah kosong.');return}
  menuQuery='';
  render('menu',true);
  const el=document.getElementById('menuSearch');
  if(el)el.focus();
}
document.addEventListener('change',e=>{
  if(e.target.id==='bomSwitchProd'){openRecipe(e.target.value);return}
  if(e.target.id==='bomVariantSel'){
    if(!recipeDraft)return;
    const v=String(e.target.value||'');
    if(v===String(recipeDraft.variant||''))return;
    /* tiap varian punya resep, HPP & margin sendiri → pindah varian = buka resep varian itu */
    openRecipe(String(recipeDraft.pid)+'|'+v);
    toast('Membuka resep varian '+(v||'Normal')+' — simpan dulu bila ada perubahan yang belum disimpan.');
    return;
  }
  if(e.target.id==='bomYieldUnit'){if(recipeDraft){recipeDraft.yieldUnit=String(e.target.value||'Porsi');render('recipes',true)}return}
  if(e.target.hasAttribute&&e.target.hasAttribute('data-bom-inv')){bomRowInvChanged(parseInt(e.target.getAttribute('data-bom-inv'),10));return}
  if(e.target.hasAttribute&&e.target.hasAttribute('data-bom-sub')){bomRowSubChanged(parseInt(e.target.getAttribute('data-bom-sub'),10));return}
  if(e.target.hasAttribute&&(e.target.hasAttribute('data-bom-unit')||e.target.hasAttribute('data-bom-var'))){
    const idx=parseInt(e.target.getAttribute('data-bom-unit')??e.target.getAttribute('data-bom-var'),10);
    if(isFinite(idx))bomSyncRow(idx);
    return;
  }
  if(e.target.hasAttribute&&e.target.hasAttribute('data-mbom-inv')){menuBomInvChanged(parseInt(e.target.getAttribute('data-mbom-inv'),10));return}
  if(e.target.hasAttribute&&e.target.hasAttribute('data-mbom-unit')){menuBomSyncRow(parseInt(e.target.getAttribute('data-mbom-unit'),10));return}
  if(e.target.id==='adjMode'){adjModeChanged();return}
  if(e.target.id==='invUnit'){invUnitChanged();return}
  if(e.target.id==='finFrom'){finFilter.from=e.target.value;render('finance',true);return}
  if(e.target.id==='finTo'){finFilter.to=e.target.value;render('finance',true);return}
  if(e.target.id==='finCat'){finFilter.cat=e.target.value;render('finance',true);return}
  if(e.target.id==='finMethod'){finFilter.method=e.target.value;render('finance',true);return}
  if(e.target.id==='repFrom'){repState.from=e.target.value;render('reports',true);return}
  if(e.target.id==='repTo'){repState.to=e.target.value;render('reports',true);return}
  if(e.target.id==='docSupplier'){if(docDraft){readDocDraft();docDraft.supplierId=e.target.value}return}
  if(e.target.id==='poSupplier'){
    const po=poById(modalCtx);
    if(po&&window.canPerm('procurement','update')){
      const s=supplierById(e.target.value);
      po.supplierId=s?String(s.id):'';po.supplierName=s?String(s.name).slice(0,60):'';
      saveStore();toast(s?('Pemasok diatur: '+s.name+'.'):'Pemasok dikosongkan.');
    }
    return;
  }
  if(e.target.hasAttribute&&e.target.hasAttribute('data-doc-inv')){docInvChanged(e.target);return}
  if(e.target.id==='avatarInput'){handleAvatarFile(e.target.files&&e.target.files[0]);e.target.value=''}
  else if(e.target.id==='pfPhotoInput'){handleProfilePhoto(e.target.files&&e.target.files[0]);e.target.value=''}
  else if(e.target.id==='pfName'||e.target.id==='pfPhone'){flushProfileSave()}
  else if(e.target.id==='mfImage'){handleMenuImage(e.target.files&&e.target.files[0]);e.target.value=''}
  else if(e.target.id==='pvQty'||e.target.name==='pvV'){pvPickChanged(e.target)}
  else if(e.target.id==='resDur'){
    const m=parseInt(e.target.value,10);
    if(resDraft&&m>=15){resDraft.durMin=m;resFormRefresh()}
  }
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){closeModal();closeSidebar();return}
  /* Enter pada kolom Profil Pribadi = simpan seketika */
  if(e.key==='Enter'&&e.target&&(e.target.id==='pfName'||e.target.id==='pfPhone')){e.preventDefault();profileSaveNow()}
});
document.getElementById('menuToggle').addEventListener('click',openSidebar);
const sidebarBackdrop=document.getElementById('sidebarBackdrop');
if(sidebarBackdrop)sidebarBackdrop.addEventListener('click',closeSidebar);
/* Gabungkan halaman/nav/aksi yang didaftarkan modul lewat window.RASA */
(function mergeRasaRegistry(){
  const R=window.RASA;
  if(!R)return;
  Object.assign(renderers,R.pages||{});
  Object.assign(pageNames,R.pageNames||{});
})();
render(pageFromHash());   /* dukung buka langsung lewat tautan, izin dicek roles.js */
window.RASA.appReady=true;
window.RASA.orderRecipeData=kitchenOrderRecipeData;
window.RASA.openKitchenRecipe=openKitchenRecipe;
startKdsTimer();
startLiveCountdown();
tickLiveCountdown();
if(window.RasaAuth)window.RasaAuth.start();
