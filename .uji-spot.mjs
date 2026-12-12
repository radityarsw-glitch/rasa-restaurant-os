/* Spot-check UI singkat (Chrome headless) untuk perubahan terbaru:
   1. studio resep TANPA "Input cepat (paste)" & "＋ Bahan baru"
   2. daftar resep: satu baris per varian + baris "Normal"
      ("Cappucino (Normal)" / "(Small)" / "(Large)")
   3. studio: tombol "Kembali" di .bom-top-actions (kanan), tanpa pill "Aktif v1.x",
      select Varian punya opsi "Normal"
   4. Reservasi: tombol "Kelola Meja" → modal tambah/hapus meja + Fasilitas + Catatan
   5. fasilitas tampil sebagai badge .tbl-fac, catatan .tbl-fac-note & biaya .tbl-fee
      di kartu meja, dan master meja ikut terkirim ke server
   6. Ringkasan: grafik "Tren penjualan" berupa LINE CHART (tanpa area fill),
      penanda "sekarang", dan sumbu jam mengikuti waktu berlaku
   7. Edit Resep TANPA tombol "＋ Tambah Sub-Resep" dan TANPA blok
      "Simulasi varian" di kartu Produk & Yield
   8. Margin Laba Kotor berwarna hijau selama laba tidak minus (laba 0 pun hijau),
      merah hanya saat rugi */
import { execFileSync } from 'node:child_process';
import { writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = process.env.RASA_BASE || 'http://127.0.0.1:8790';
const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
let failed = 0;
const ok = m => console.log('  [OK] ' + m);
const bad = m => { failed++; console.log('  [GAGAL] ' + m); };
const check = (c, m) => (c ? ok(m) : bad(m));

async function call(method, path, body, tok) {
  const h = { 'content-type': 'application/json' };
  if (tok) h.authorization = 'Bearer ' + tok;
  const r = await fetch(base + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await r.json() } catch (e) { data = null }
  return { status: r.status, data };
}
async function login(email, purpose, extra) {
  const r = await call('POST', '/api/auth/request', Object.assign({ email, purpose }, extra || {}));
  if (!r.data || !r.data.otp) throw new Error('OTP tidak tersedia: ' + JSON.stringify(r.data));
  const v = await call('POST', '/api/auth/verify', { email, code: r.data.otp });
  if (!v.data || !v.data.token) throw new Error('verify gagal: ' + JSON.stringify(v.data));
  return v.data;
}
const put = (payload, changed, tok) => call('PUT', '/api/data', { payload, changed }, tok);
const applied = r => r.data && Array.isArray(r.data.applied) && r.data.applied.length > 0;

console.log('== spot-check UI (resep + kelola meja) ==');
const health = await call('GET', '/api/health');
check(health.status === 200 && health.data && health.data.ok, 'server dev hidup');

const stamp = Date.now();
const owner = await login(`owner.spot${stamp}@rasa.local`, 'register', { name: 'Owner Spot', resto: 'Resto Spot' });
const otok = owner.token;
ok('owner login');

const INV = [
  { id: 'inv_kopi', name: 'Kopi Spot', cat: 'Bahan utama', unit: 'kg', stock: 10, min: 1, cost: 120000 },
  { id: 'inv_susu', name: 'Susu Spot', cat: 'Bahan utama', unit: 'liter', stock: 20, min: 2, cost: 18000 }
];
const PRD = [{ id: 'prod_cap', name: 'Cappucino', price: 22000, cat: 'Minuman', type: 'Minuman', sold: 0, stock: 12, variants: ['Small', 'Large'], image: '', available: true }];
const RC = [
  { id: 'rc_small', productId: 'prod_cap', variant: 'Small', items: [{ invId: 'inv_kopi', qty: 0.01 }, { invId: 'inv_susu', qty: 0.1 }] },
  { id: 'rc_large', productId: 'prod_cap', variant: 'Large', items: [{ invId: 'inv_kopi', qty: 0.018 }, { invId: 'inv_susu', qty: 0.18 }] }
];
let r = await put({ inventory: INV }, ['inventory'], otok);
check(applied(r), '2 bahan diterima');
r = await put({ products: PRD }, ['products'], otok);
check(applied(r), 'produk Cappucino (Small/Large) diterima');
r = await put({ recipes: RC }, ['recipes'], otok);
check(applied(r), '2 resep per varian diterima');
/* satu pesanan ber-timestamp sekarang — dipakai untuk memeriksa grafik tren */
const T = Date.now();
const dd = new Date(T);
const hm = String(dd.getHours()).padStart(2, '0') + ':' + String(dd.getMinutes()).padStart(2, '0');
const dkey = dd.getFullYear() + '-' + String(dd.getMonth() + 1).padStart(2, '0') + '-' + String(dd.getDate()).padStart(2, '0');
const ORD = [{
  id: 'ORD-SPOT-' + stamp, guest: 'Tamu Spot', items: '1 item', type: 'QR · Self-order',
  total: 'Rp 45.000', status: 'Dibayar', cls: 'paid', time: hm, at: T, day: dkey,
  detail: [{ name: 'Cappucino', variant: 'Small', qty: 1, price: 22000, pid: 'prod_cap' }],
  method: 'QRIS', mine: true, cashier: 'Owner Spot', orderType: 'Makan di Tempat',
  table: '', discount: 0, paid: 45000, change: 0, ref: '', payStatus: 'Lunas'
}];
r = await put({ orders: ORD }, ['orders'], otok);
check(applied(r), '1 pesanan hari ini diterima');

console.log('-- alur Chrome: studio resep + Kelola Meja --');
const TOKEN = otok;
const page = `<!doctype html><html lang="id"><meta charset="utf-8"><title>uji spot</title>
<style>body{font:13px sans-serif;padding:10px}#out{white-space:pre-wrap}</style>
<pre id="out">pending</pre>
<script>
window.onerror=function(m,s,l,c){try{document.getElementById('out').textContent='ERR:'+m+' @'+l+':'+c}catch(e){}}
var TOKEN=${JSON.stringify(TOKEN)}, R={}, step=0, n=0;
try{localStorage.setItem('restaurant-os:session',TOKEN);}catch(e){}
var f=document.createElement('iframe');
f.style.cssText='position:fixed;left:-5000px;top:0;width:1440px;height:900px';
f.src='/#recipes';
document.body.appendChild(f);
function done(o){clearInterval(iv);document.getElementById('out').textContent='RESULT:'+JSON.stringify(o)}
function q(d,s){return d.querySelector(s)}
function all(d,s){return Array.prototype.slice.call(d.querySelectorAll(s))}
function txt(d,s){var e=q(d,s);return e?(e.textContent||'').trim():''}
function toast(d){var t=q(d,'#toast');return t?(t.textContent||'').trim():''}
function click(d,sel){var e=q(d,sel);if(!e)return false;e.click();return true}
function setVal(el,v){if(!el)return false;el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return true}
var iv=setInterval(function(){
  n++;
  if(n>1400){done({error:'timeout di step '+step,step:step,R:R,n:n,toast:toast(document)});return}
  var d=null;try{d=f.contentDocument}catch(e){}
  if(!d)return;
  var w=null;try{w=f.contentWindow}catch(e){}

  /* 0 — daftar resep: varian jadi satu baris, tanpa tombol usang */
  if(step===0){
    var head=txt(d,'.page-heading h1');
    if(head.indexOf('Resep')<0){ if(n>300){done({error:'halaman Resep tidak tampil',n:n});} return }
    R.head=head;
    /* tunggu data produk & resep selesai dimuat (render awal bisa masih kosong) */
    var seedRows=all(d,'tbody tr'),hasSeed=false;
    for(var iS=0;iS<seedRows.length;iS++){if((seedRows[iS].textContent||'').indexOf('Cappucino')>=0){hasSeed=true;break}}
    if(!hasSeed){ if(n>700){done({error:'baris resep Cappucino belum termuat',n:n,rows:seedRows.length,toast:toast(d)});} return }
    var body=(d.body.textContent||'');
    R.hasInputCepat=body.indexOf('Input cepat')>=0;
    R.hasBahanBaru=body.indexOf('Bahan baru')>=0;
    R.variantRows=['Cappucino (Normal)','Cappucino (Small)','Cappucino (Large)'].map(function(name){
      var rows=all(d,'tbody tr');
      for(var i=0;i<rows.length;i++){if((rows[i].textContent||'').indexOf(name)>=0)return name}
      return null});
    R.editSmall=!!q(d,'[data-action="recipe-edit:prod_cap|Small"]');
    R.editLarge=!!q(d,'[data-action="recipe-edit:prod_cap|Large"]');
    R.editNormal=!!q(d,'[data-action="recipe-edit:prod_cap"]');
    if(!click(d,'[data-action="recipe-edit:prod_cap|Small"]')){done({error:'tombol Edit resep varian Small tidak ada',R:R});return}
    step=1;return;
  }

  /* 1 — studio: Kembali di kanan, tanpa pill versi, tanpa tombol usang */
  if(step===1){
    if(!q(d,'#bomStudio')){ if(n>400){done({error:'studio resep tidak terbuka',n:n,toast:toast(d)});} return }
    var st=q(d,'#bomStudio');
    var back=q(st,'[data-action="recipe-back"]');
    R.back={exists:!!back,label:back?(back.textContent||'').trim():'',
      inTop:!!(back&&back.closest('.bom-top-actions')),
      topHtml:q(st,'.bom-top-actions')?(q(st,'.bom-top-actions').outerHTML||'').slice(0,300):''};
    var stTxt=(st.textContent||'');
    R.studioHasPill=/Aktif v\\d/.test(stTxt);
    R.studioHasQuick=stTxt.indexOf('Input cepat')>=0||stTxt.indexOf('Bahan baru')>=0||!!q(st,'#bomQuick')||!!q(st,'[data-action="recipe-quick"]');
    var vs=q(st,'#bomVariantSel');
    R.variantSel=vs?{value:vs.value,opts:all(vs,'option').map(function(o){return o.value}),
      labels:all(vs,'option').map(function(o){return (o.textContent||'').trim()})}:null;
    R.qtyInputs=all(st,'[data-bom-qty]').length;
    R.pageStillHasPill=/Aktif v\\d/.test((d.body.textContent||''));
    /* --- tombol sub-resep & blok simulasi varian dihapus --- */
    R.studioHasSubBtn=(st.textContent||'').indexOf('Tambah Sub-Resep')>=0;
    R.studioHasVarSim=!!q(st,'#bomSimVar')||(st.textContent||'').indexOf('Simulasi varian')>=0;
    /* --- Margin Laba Kotor: hijau selama tidak rugi (laba 0 pun hijau) --- */
    var mEl=q(d,'#bomSimMargin'),pIn=q(d,'#bomSimPrice');
    var cls=function(){return mEl?mEl.className:''};
    R.marginInit={cls:cls(),text:txt(d,'#bomSimMargin')};
    var hppN=Number((txt(d,'#bomSimHpp')||'').replace(/[^\\d]/g,''))||0;
    var origPrice=pIn?pIn.value:'';
    if(hppN>0&&origPrice!==''){
      if(setVal(pIn,String(hppN))){R.marginZero={cls:cls(),text:txt(d,'#bomSimMargin')}}
      if(setVal(pIn,String(Math.max(0,hppN-1000)))){R.marginLoss={cls:cls(),text:txt(d,'#bomSimMargin')}}
      setVal(pIn,origPrice);
      R.marginRestored={cls:cls(),text:txt(d,'#bomSimMargin')};
    }
    if(!click(d,'#bomStudio [data-action="recipe-back"]')){done({error:'tombol Kembali tidak ada',R:R});return}
    step=2;return;
  }

  /* 2 — kembali ke daftar lalu buka halaman Reservasi */
  if(step===2){
    if(q(d,'#bomStudio')){ if(n>500){done({error:'studio belum tertutup setelah Kembali',R:R});} return }
    if(!click(d,'.nav-item[data-page="reservations"]')){done({error:'menu Reservasi tidak ada',R:R});return}
    step=3;return;
  }

  /* 3 — tombol Kelola Meja ada di judul Reservasi */
  if(step===3){
    var h3=txt(d,'.page-heading h1');
    if(h3.indexOf('Reservasi')<0){ if(n>600){done({error:'halaman Reservasi tidak tampil',n:n});} return }
    R.manageBtn=!!q(d,'[data-action="tables-manage"]');
    R.manageBtnText=R.manageBtn?(q(d,'[data-action="tables-manage"]').textContent||'').trim():'';
    if(!R.manageBtn){done({error:'tombol Kelola Meja tidak ada',R:R,toast:toast(d)});return}
    R.mejaChipsBefore=all(d,'.meja-chip').length;
    if(!click(d,'[data-action="tables-manage"]')){done({error:'klik Kelola Meja gagal',R:R});return}
    step=4;return;
  }

  /* 4 — modal Kelola Meja: baris, kolom fasilitas, tombol tambah */
  if(step===4){
    if(!q(d,'.tbl-manage-row')){ if(n>700){done({error:'modal Kelola Meja tidak terbuka',n:n,toast:toast(d)});} return }
    R.tbl={rows:all(d,'.tbl-manage-row').length,
      facility:all(d,'[data-tbl="facility"]').length,
      note:all(d,'[data-tbl="note"]').length,
      fee:all(d,'[data-tbl="fee"]').length,
      hasAdd:!!q(d,'[data-action="tables-add"]'),
      hasSave:!!q(d,'[data-action="tables-save"]')};
    if(!click(d,'[data-action="tables-add"]')){done({error:'tombol Tambah meja tidak ada',R:R});return}
    step=5;return;
  }

  /* 5 — tambah 1 baris, isi fasilitas & catatan baris pertama, simpan */
  if(step===5){
    var rows2=all(d,'.tbl-manage-row');
    if(rows2.length!==R.tbl.rows+1){ if(n>800){done({error:'baris meja bertambah gagal',R:R});} return }
    var first=rows2[0];
    if(!setVal(q(first,'[data-tbl="facility"]'),'VIP')){done({error:'input fasilitas tidak ada',R:R});return}
    if(!setVal(q(first,'[data-tbl="note"]'),'Privasi penuh, pelayan khusus')){done({error:'input catatan fasilitas tidak ada',R:R});return}
    if(!setVal(q(first,'[data-tbl="fee"]'),'10000')){done({error:'input biaya fasilitas tidak ada',R:R});return}
    R.feeTableNo=Number(String((q(first,'[data-tbl="no"]')||{}).value||'').replace(/\D/g,''));
    R.saveN=n;
    if(!click(d,'[data-action="tables-save"]')){done({error:'tombol Simpan Meja tidak ada',R:R});return}
    step=6;return;
  }

  /* 6 — modal tertutup, badge fasilitas tampil di kartu meja */
  if(step===6){
    if(q(d,'.tbl-manage-row')){ if(n>900){done({error:'modal tidak tertutup setelah simpan',R:R,toast:toast(d)});} return }
    R.toast=toast(d);
    R.facBadges=all(d,'.tbl-fac').map(function(e){return (e.textContent||'').trim()});
    R.facNotes=all(d,'.tbl-fac-note').map(function(e){return (e.textContent||'').trim()});
    R.feeBadges=all(d,'.tbl-fee').map(function(e){return (e.textContent||'').trim()});
    try{ R.resTot=f.contentWindow.resTotals({table:R.feeTableNo,order:[]}); }catch(e){ R.resTotErr=String(e) }
    R.mejaChipsAfter=all(d,'.meja-chip').length;
    try{var s=JSON.parse(f.contentWindow.localStorage.getItem('restaurant-os:v1'));
      R.tables=(s&&s.tables||[]).slice(0,3);}catch(e){R.tablesErr=String(e)}
    if(!click(d,'.nav-item[data-page="overview"]')){done({error:'menu Ringkasan tidak ada',R:R});return}
    step=7;return;
  }

  /* 7 — Ringkasan: grafik Tren penjualan berupa LINE CHART dengan penanda sekarang */
  if(step===7){
    var ch=q(d,'.chart');
    if(!ch){ if(n>1300){done({error:'grafik Tren penjualan tidak tampil',n:n,toast:toast(d)});} return }
    R.chart={
      hasLine:!!q(ch,'.line-today'),
      hasArea:!!q(ch,'.area-today'),
      hasNow:!!q(ch,'.chart-now'),
      hasAvg:!!q(ch,'line-avg')||!!q(ch,'.line-avg'),
      dots:all(ch,'.dot-today').length,
      nowDot:all(ch,'.dot-now').length,
      labels:all(ch,'.chart-days span').map(function(e){return (e.textContent||'').trim()}),
      empty:!!q(ch,'.chart-empty'),
      caption:(q(d,'.panel .panel-caption')?q(d,'.panel .panel-caption').textContent||'':'').trim(),
      legend:(q(d,'.panel .legend')?q(d,'.panel .legend').textContent||'':'').trim(),
      total:(q(d,'.sales-total')?q(d,'.sales-total').getAttribute('data-count')||q(d,'.sales-total').textContent||'':'').trim(),
      transaksi:(q(d,'.sales-change')?q(d,'.sales-change').textContent||'':'').trim()
    };
    /* beri waktu push sinkronisasi (debounce 1,5 dtk) supaya master meja
       benar-benar terkirim ke server sebelum halaman uji ditutup */
    if(n-(R.saveN||0)<16)return;
    done(R);return;
  }
if(n%20===0){try{document.getElementById('out').textContent='PROGRESS step='+step+' n='+n}catch(e){}}
},200);
</script></html>`;

const file = join(process.cwd(), 'test-uji-spot.html');
writeFileSync(file, page, 'utf8');
const prof = mkdtempSync(join(tmpdir(), 'spot-'));
let dom = '';
try {
  dom = execFileSync(chrome, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-sandbox',
    '--user-data-dir=' + prof, '--virtual-time-budget=180000', '--dump-dom', base + '/test-uji-spot.html'
  ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 180000 });
} catch (e) {
  console.log('Chrome gagal: ' + String(e.message).slice(0, 400));
}
try { rmSync(file, { force: true }) } catch (e) {}
try { rmSync(prof, { recursive: true, force: true }) } catch (e) {}

const m = /RESULT:([\s\S]*?)<\/pre>/.exec(dom);
const AMP = String.fromCharCode(38), LT = String.fromCharCode(60), GT = String.fromCharCode(62);
const unesc = s => String(s || '')
  .split(AMP + 'lt;').join(LT).split(AMP + 'gt;').join(GT)
  .split(AMP + 'quot;').join(String.fromCharCode(34)).split(AMP + AMP).join(AMP);
if (!m) {
  bad('tidak ada hasil dari halaman uji (DOM ' + dom.length + ' char)');
  console.log('TAIL: ' + dom.slice(-800));
} else {
  let R = null;
  try { R = JSON.parse(unesc(m[1]).trim()) } catch (e) { bad('hasil bukan JSON: ' + unesc(m[1]).slice(0, 1200)) }
  if (R) {
    if (R.error) bad('error alur: ' + R.error + (R.step != null ? ' (step ' + R.step + ')' : '') + ' | ' + JSON.stringify(R.R || {}).slice(0, 3000));

    /* ---- poin 1 & 3: studio bersih + tombol Kembali di kanan ---- */
    check(R.studioHasQuick === false, 'studio tanpa "Input cepat" / "＋ Bahan baru": ' + R.studioHasQuick);
    check(R.studioHasPill === false && R.pageStillHasPill === false, 'pill "Aktif v1.x" dihapus: ' + R.studioHasPill);
    check(R.back && R.back.exists && /Kembali/.test(R.back.label || ''), 'tombol "Kembali" ada: ' + JSON.stringify(R.back && R.back.label));
    check(R.back && R.back.inTop, 'tombol Kembali berada di .bom-top-actions (sisi kanan judul)');
    check(R.variantSel && R.variantSel.value === 'Small' &&
      (R.variantSel.labels || []).join(',') === 'Normal,Small,Large' &&
      (R.variantSel.opts || [])[0] === '',
      'select Varian punya opsi "Normal" + Small/Large dan membuka varian dipilih: ' + JSON.stringify(R.variantSel));
    check(R.qtyInputs >= 2, 'baris takaran tampil di studio: ' + R.qtyInputs);

    /* ---- poin baru: tombol sub-resep & blok simulasi varian dihapus ---- */
    check(R.studioHasSubBtn === false, 'tombol "＋ Tambah Sub-Resep" dihapus dari Edit Resep: ' + R.studioHasSubBtn);
    check(R.studioHasVarSim === false, 'blok "Simulasi varian" dihapus dari kartu Produk & Yield: ' + R.studioHasVarSim);

    /* ---- poin baru: Margin Laba Kotor hijau selama tidak rugi ---- */
    check(R.marginInit && /good/.test(R.marginInit.cls || ''),
      'Margin Laba Kotor hijau saat laba positif: ' + JSON.stringify(R.marginInit));
    check(R.marginZero && /good/.test(R.marginZero.cls || ''),
      'Margin Laba Kotor TETAP hijau saat laba tepat 0 (tidak minus): ' + JSON.stringify(R.marginZero));
    check(R.marginLoss && /bad/.test(R.marginLoss.cls || ''),
      'Margin Laba Kotor merah hanya saat rugi (laba minus): ' + JSON.stringify(R.marginLoss));
    check(R.marginRestored && /good/.test(R.marginRestored.cls || ''),
      'harga dikembalikan & margin kembali hijau: ' + JSON.stringify(R.marginRestored));

    /* ---- poin 3: satu baris per varian di daftar ---- */
    check((R.variantRows || [])[0] === 'Cappucino (Normal)', 'baris "Cappucino (Normal)" ada di daftar: ' + JSON.stringify(R.variantRows));
    check((R.variantRows || [])[1] === 'Cappucino (Small)', 'baris "Cappucino (Small)" ada di daftar: ' + JSON.stringify(R.variantRows));
    check((R.variantRows || [])[2] === 'Cappucino (Large)', 'baris "Cappucino (Large)" ada di daftar: ' + JSON.stringify(R.variantRows));
    check(R.editNormal === true && R.editSmall === true && R.editLarge === true,
      'tiap varian (Normal/Small/Large) punya tombol edit sendiri: ' + R.editNormal + '/' + R.editSmall + '/' + R.editLarge);
    check(R.hasInputCepat === false, 'daftar tanpa "Input cepat": ' + R.hasInputCepat);
    check(R.hasBahanBaru === false, 'daftar tanpa tombol "＋ Bahan baru": ' + R.hasBahanBaru);

    /* ---- poin 6: Kelola Meja + fasilitas ---- */
    check(R.manageBtn === true && /Kelola Meja/.test(R.manageBtnText || ''), 'tombol "Kelola Meja" di judul Reservasi: ' + R.manageBtnText);
    check(R.tbl && R.tbl.rows >= 1 && R.tbl.hasAdd && R.tbl.hasSave,
      'modal Kelola Meja berisi baris + tombol tambah/simpan: ' + JSON.stringify(R.tbl));
    check(R.tbl && R.tbl.facility === R.tbl.rows && R.tbl.note === R.tbl.rows,
      'setiap baris punya kolom Fasilitas & Catatan (opsional): ' + JSON.stringify(R.tbl));
    check(/meja tersimpan/i.test(String(R.toast)), 'simpan meja berhasil: ' + R.toast);
    check((R.facBadges || []).indexOf('VIP') >= 0, 'badge fasilitas "VIP" tampil di kartu meja: ' + JSON.stringify(R.facBadges));
    check((R.facNotes || []).join(' ').indexOf('Privasi penuh') >= 0, 'catatan fasilitas tampil di kartu meja: ' + JSON.stringify(R.facNotes));
    check(Array.isArray(R.tables) && R.tables[0] && R.tables[0].facility === 'VIP' &&
      /Privasi penuh/.test(R.tables[0].note || ''), 'fasilitas & catatan tersimpan di data meja: ' + JSON.stringify(R.tables));

    /* ---- poin 4: biaya tambahan fasilitas meja ---- */
    check(R.tbl && R.tbl.fee === R.tbl.rows,
      'setiap baris Kelola Meja punya kolom "Biaya fasilitas": ' + JSON.stringify(R.tbl));
    check(Array.isArray(R.feeBadges) && R.feeBadges.join(' ').indexOf('Rp 10.000') >= 0,
      'badge biaya fasilitas tampil di kartu meja: ' + JSON.stringify(R.feeBadges));
    check(Array.isArray(R.tables) && R.tables[0] && Number(R.tables[0].fee) === 10000,
      'biaya fasilitas tersimpan di data meja: ' + JSON.stringify(R.tables));
    check(R.resTot && Number(R.resTot.fac) === 10000 && Number(R.resTot.total) === 10000,
      'biaya fasilitas ikut menambah tagihan reservasi: ' + JSON.stringify(R.resTot) + (R.resTotErr ? ' ERR ' + R.resTotErr : ''));

    /* ---- poin 3: master meja ikut sinkron ke server (terbaca perangkat lain) ---- */
    const syncRes = await call('GET', '/api/data', null, otok);
    const syncTbl = syncRes.data && syncRes.data.payload && syncRes.data.payload.tables;
    check(Array.isArray(syncTbl) && syncTbl[0] && syncTbl[0].facility === 'VIP' && Number(syncTbl[0].fee) === 10000,
      'fasilitas & biaya meja terkirim ke server (sinkron antar perangkat): ' + JSON.stringify(Array.isArray(syncTbl) ? syncTbl.slice(0, 1) : syncTbl));

    /* ---- poin 2: grafik Tren penjualan jadi LINE CHART & akurat per jam ---- */
    check(R.chart && R.chart.hasLine === true, 'grafik memakai garis (line): ' + JSON.stringify(R.chart && R.chart.hasLine));
    check(R.chart && R.chart.hasArea === false, 'area fill dihapus (line chart murni): ' + JSON.stringify(R.chart && R.chart.hasArea));
    check(R.chart && R.chart.hasNow === true && R.chart.nowDot >= 1,
      'penanda "sekarang" tampil pada sumbu jam: ' + JSON.stringify(R.chart && [R.chart.hasNow, R.chart.nowDot]));
    check(R.chart && Array.isArray(R.chart.labels) && R.chart.labels.length >= 2 &&
      R.chart.labels.every(function(l){ return /^\d{2}\.00/.test(l); }),
      'sumbu-X memakai jam asli (HH.00): ' + JSON.stringify(R.chart && R.chart.labels));
    check(R.chart && /sekarang/.test((R.chart.labels || []).join(' ')),
      'ada label jam "sekarang" pada sumbu: ' + JSON.stringify(R.chart && R.chart.labels));
    check(R.chart && R.chart.dots >= 1, 'titik data pesanan hari ini tampil: ' + JSON.stringify(R.chart && R.chart.dots));
    check(R.chart && /^45000$/.test(R.chart.total || '') && /1 transaksi/.test(R.chart.transaksi || ''),
      'ringkasan menghitung pesanan hari ini (Rp 45.000 · 1 transaksi): ' + JSON.stringify(R.chart && [R.chart.total, R.chart.transaksi]));
    check(R.chart && R.chart.empty === false, 'state "belum ada transaksi" tidak muncul: ' + JSON.stringify(R.chart && R.chart.empty));
    check(R.chart && /Sekarang/.test(R.chart.legend || ''), 'legend memuat keterangan "Sekarang": ' + JSON.stringify(R.chart && R.chart.legend));
  }
}

console.log(failed ? '== GAGAL: ' + failed + ' pemeriksaan ==' : '== SEMUA LULUS ==');
process.exit(failed ? 1 : 0);
