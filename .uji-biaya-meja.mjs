/* Uji biaya fasilitas meja di modul Pesanan (Chrome headless):
   1. input "Nomor meja" di kasir menampilkan hint biaya & total ikut naik
   2. pesanan tersimpan dengan tableFee + tableFacility, total termasuk biaya
   3. kolom Channel di halaman Pesanan menampilkan badge "Meja VIP · +Rp 10.000"
   4. struk memuat baris "Biaya fasilitas meja · VIP" dan totalnya konsisten
   5. pesanan ikut terkirim ke server (terbaca perangkat lain) */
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

console.log('== uji biaya fasilitas meja di pesanan ==');
const health = await call('GET', '/api/health');
check(health.status === 200 && health.data && health.data.ok, 'server dev hidup');

const stamp = Date.now();
const owner = await login(`owner.meja${stamp}@rasa.local`, 'register', { name: 'Owner Meja', resto: 'Resto Meja' });
const otok = owner.token;
ok('owner login');

const PRD = [{ id: 'prod_teh', name: 'Teh Manis', price: 10000, cat: 'Minuman', type: 'Minuman', sold: 0, stock: 20, variants: [], image: '', available: true }];
let r = await put({ products: PRD }, ['products'], otok);
check(applied(r), 'produk Teh Manis (Rp 10.000) diterima');

const TBL = [
  { no: 1, capacity: 2, facility: 'VIP', note: 'Privasi penuh', fee: 10000 },
  { no: 2, capacity: 4 }
];
r = await put({ tables: TBL }, ['tables'], otok);
check(applied(r), 'master meja (meja 1 = VIP + biaya Rp 10.000) diterima');

console.log('-- alur Chrome: kasir + modul Pesanan + struk --');
const TOKEN = otok;
const page = `<!doctype html><html lang="id"><meta charset="utf-8"><title>uji biaya meja</title>
<style>body{font:13px sans-serif;padding:10px}#out{white-space:pre-wrap}</style>
<pre id="out">pending</pre>
<script>
window.onerror=function(m,s,l,c){try{document.getElementById('out').textContent='ERR:'+m+' @'+l+':'+c}catch(e){}}
var TOKEN=${JSON.stringify(TOKEN)}, R={}, step=0, n=0;
try{localStorage.setItem('restaurant-os:session',TOKEN);}catch(e){}
var f=document.createElement('iframe');
f.style.cssText='position:fixed;left:-5000px;top:0;width:1440px;height:900px';
f.src='/#menu';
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

  /* 0 — halaman Menu: tambah Teh Manis ke keranjang */
  if(step===0){
    var cards=all(d,'.product-card'),hit=false;
    for(var i=0;i<cards.length;i++){if((cards[i].textContent||'').indexOf('Teh Manis')>=0){hit=true;break}}
    if(!hit){ if(n>400){done({error:'produk Teh Manis tidak tampil di halaman Menu',n:n,toast:toast(d)});} return }
    if(!click(d,'[data-action="cart-add:prod_teh"]')){done({error:'tombol Tambah Teh Manis tidak ada',R:R});return}
    step=1;return;
  }

  /* 1 — buka modal Keranjang & pembayaran */
  if(step===1){
    if(!q(d,'.cart-bar')){ if(n>500){done({error:'cart bar tidak muncul setelah menambah item',n:n,toast:toast(d)});} return }
    if(!click(d,'[data-action="checkout"]')){done({error:'tombol checkout tidak ada',R:R});return}
    step=2;return;
  }

  /* 2 — input nomor meja: tanpa biaya (meja 99) → dengan biaya (meja 1 VIP) */
  if(step===2){
    if(!q(d,'#coTable')){ if(n>600){done({error:'modal pembayaran tidak terbuka',n:n,toast:toast(d)});} return }
    if(!setVal(q(d,'#coTable'),'99')){done({error:'input Nomor meja tidak ada',R:R});return}
    R.noFee={hintHidden:q(d,'#coTableFee')?q(d,'#coTableFee').hidden:null,
      hint:txt(d,'#coTableFee'),btn:txt(d,'#coPayBtn'),total:txt(d,'#coTotal')};
    if(!setVal(q(d,'#coTable'),'1')){done({error:'input Nomor meja gagal diisi',R:R});return}
    R.fee={hintHidden:q(d,'#coTableFee')?q(d,'#coTableFee').hidden:null,
      hint:txt(d,'#coTableFee'),btn:txt(d,'#coPayBtn'),total:txt(d,'#coTotal')};
    R.payN=n;
    if(!click(d,'[data-action="pay-now"]')){done({error:'tombol Bayar tidak ada',R:R});return}
    step=3;return;
  }

  /* 3 — pembayaran diproses (1,4 dtk) lalu pesanan tercatat */
  if(step===3){
    var ms=q(d,'.modal-success');
    if(!ms){ if(n-R.payN>60){done({error:'modal berhasil bayar tidak muncul',R:R,toast:toast(d)});} return }
    var mm=/Pesanan\\s+([#A-Za-z0-9\\-]+)/.exec((ms.textContent||''));
    R.orderId=mm?mm[1]:'';
    var ord=null;
    try{var hl=w.historyOrders?w.historyOrders():[];
      for(var k=0;k<hl.length;k++){if(String(hl[k].id)===R.orderId){ord=hl[k];break}}}catch(e){R.histErr=String(e)}
    R.order=ord?{id:String(ord.id),total:String(ord.total),table:String(ord.table),
      tableFee:Number(ord.tableFee)||0,tableFacility:String(ord.tableFacility||''),
      type:String(ord.type||''),cls:String(ord.cls||'')}:{id:R.orderId,missing:true,histErr:R.histErr};
    if(!click(d,'[data-action="finish-pay"]')&&!click(d,'[data-action="close-modal"]')){done({error:'tutup modal berhasil bayar gagal',R:R});return}
    step=4;return;
  }

  /* 4 — halaman Pesanan: badge di kolom Channel + total sudah termasuk biaya */
  if(step===4){
    if(txt(d,'.page-heading h1').indexOf('pesanan')<0){
      if(!click(d,'.nav-item[data-page="orders"]')){done({error:'menu Pesanan tidak ada',R:R});return}
      return;
    }
    var rows=all(d,'tbody tr'),row=null;
    for(var j=0;j<rows.length;j++){if((rows[j].textContent||'').indexOf(R.order.id)>=0){row=rows[j];break}}
    if(!row){ if(n>700){done({error:'baris pesanan '+R.order.id+' tidak ada di halaman Pesanan',n:n,toast:toast(d)});} return }
    var cell=row.querySelector('td.method');
    R.row={badge:cell?((cell.querySelector('.channel-fee')||{}).textContent||'').trim():'',
      type:cell?(cell.textContent||'').trim():'',
      total:row.cells[3]?(row.cells[3].textContent||'').trim():''};
    if(!click(row,'[data-action^="receipt:"]')){done({error:'tombol Struk pada baris pesanan tidak ada',R:R});return}
    step=5;return;
  }

  /* 5 — struk terbuka: baris biaya fasilitas & total konsisten */
  if(step===5){
    var rc=q(d,'.rcpt-preview')||q(d,'.rcpt')||q(d,'.modal-receipt');
    if(!rc){ if(n>800){done({error:'struk tidak terbuka',n:n,toast:toast(d)});} return }
    R.rcpt={text:(rc.textContent||'').replace(/\\s+/g,' ').trim().slice(0,1500),
      hasFee:/Biaya fasilitas meja/.test(rc.textContent||''),
      hasVip:/VIP/.test(rc.textContent||''),
      hasAmount:/Rp\\s*10\\.000/.test(rc.textContent||'')};
    try{
      var target=null,hl2=w.historyOrders?w.historyOrders():[];
      for(var k2=0;k2<hl2.length;k2++){if(String(hl2[k2].id)===R.orderId){target=hl2[k2];break}}
      var mo=(target&&w.RasaReceipt&&w.RasaReceipt.model)?w.RasaReceipt.model(target):null;
      R.model=mo?{rows:mo.summary&&mo.summary.rows,table:mo.table,facility:mo.facility,
        total:mo.summary&&mo.summary.total,payment:mo.payment}:null;
    }catch(e){R.modelErr=String(e)}
    /* pesanan reservasi (resToOrder) juga ikut memakai biaya meja */
    try{
      var ro=w.resToOrder?w.resToOrder({id:'rz9',name:'Tamu Reservasi',table:1,time:'18:00',
        date:'2026-12-11',order:[{name:'Teh Manis',qty:2,price:10000,pid:'prod_teh'}]}):null;
      R.resOrder=ro?{total:String(ro.total),tableFee:Number(ro.tableFee)||0,
        tableFacility:String(ro.tableFacility||''),type:String(ro.type||''),cls:String(ro.cls||'')}:null;
    }catch(e){R.resErr=String(e)}
    /* beri waktu push sinkronisasi (debounce 1,5 dtk) supaya pesanan terkirim */
    if(n-(R.payN||0)<24)return;
    done(R);return;
  }
if(n%20===0){try{document.getElementById('out').textContent='PROGRESS step='+step+' n='+n}catch(e){}}
},200);
</script></html>`;

const file = join(process.cwd(), 'test-uji-biaya-meja.html');
writeFileSync(file, page, 'utf8');
const prof = mkdtempSync(join(tmpdir(), 'meja-'));
let dom = '';
try {
  dom = execFileSync(chrome, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-sandbox',
    '--user-data-dir=' + prof, '--virtual-time-budget=180000', '--dump-dom', base + '/test-uji-biaya-meja.html'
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
let R = null;
if (!m) {
  bad('tidak ada hasil dari halaman uji (DOM ' + dom.length + ' char)');
  console.log('TAIL: ' + dom.slice(-800));
} else {
  try { R = JSON.parse(unesc(m[1]).trim()) } catch (e) { bad('hasil bukan JSON: ' + unesc(m[1]).slice(0, 1200)) }
}
if (R) {
  if (R.error) bad('error alur: ' + R.error + (R.step != null ? ' (step ' + R.step + ')' : '') + ' | ' + JSON.stringify(R.R || {}).slice(0, 3000));

  /* 1. hint hanya muncul untuk meja berfasilitas, total & tombol ikut naik */
  check(R.noFee && R.noFee.hintHidden === true,
    'meja tanpa fasilitas (99) tidak menampilkan hint biaya: ' + JSON.stringify(R.noFee));
  check(R.noFee && R.noFee.btn === 'Bayar Rp 10.000',
    'total sebelum biaya tetap Rp 10.000: ' + JSON.stringify(R.noFee && R.noFee.btn));
  check(R.fee && R.fee.hintHidden === false && /VIP/.test(R.fee.hint) && /Rp 10\.000/.test(R.fee.hint),
    'hint biaya muncul untuk meja 1 (VIP): ' + JSON.stringify(R.fee && R.fee.hint));
  check(R.fee && R.fee.btn === 'Bayar Rp 20.000' && R.fee.total === 'Rp 20.000',
    'total & tombol Bayar menambah biaya fasilitas: ' + JSON.stringify(R.fee && [R.fee.total, R.fee.btn]));

  /* 2. pesanan tercatat dengan biaya */
  check(R.order && R.order.total === 'Rp 20.000' && R.order.tableFee === 10000 && R.order.tableFacility === 'VIP',
    'pesanan menyimpan biaya fasilitas & totalnya sudah termasuk: ' + JSON.stringify(R.order));

  /* 3. kolom Channel di modul Pesanan */
  check(R.row && /Meja VIP/.test(R.row.badge) && /\+Rp 10\.000/.test(R.row.badge),
    'badge "Meja VIP · +Rp 10.000" tampil di kolom Channel: ' + JSON.stringify(R.row && R.row.badge));
  check(R.row && R.row.total === 'Rp 20.000',
    'total di tabel Pesanan sudah termasuk biaya: ' + JSON.stringify(R.row && R.row.total));

  /* 4. struk */
  check(R.rcpt && R.rcpt.hasFee === true && R.rcpt.hasVip === true && R.rcpt.hasAmount === true,
    'struk memuat baris biaya fasilitas meja (VIP · Rp 10.000): ' + JSON.stringify(R.rcpt));
  const rows = (R.model && R.model.rows) || [];
  const feeRow = rows.find(x => /Biaya fasilitas meja/.test(String(x && x.k)));
  check(!!feeRow && Number(feeRow.v) === 10000,
    'model struk punya baris biaya fasilitas senilai Rp 10.000: ' + JSON.stringify(rows));
  check(R.model && R.model.facility === 'VIP' && String(R.model.table) === '1',
    'struk mencatat meja & fasilitasnya: ' + JSON.stringify(R.model && [R.model.table, R.model.facility]));
  check(R.model && Number(R.model.total) === 20000,
    'total struk konsisten Rp 20.000 (menu + biaya): ' + JSON.stringify(R.model && R.model.total));

  /* 4b. pesanan yang dibuat dari Reservasi juga ikut memakai biaya meja */
  check(R.resOrder && R.resOrder.total === 'Rp 30.000' && R.resOrder.tableFee === 10000 &&
    R.resOrder.tableFacility === 'VIP' && /Reservasi/.test(R.resOrder.type || ''),
    'pesanan reservasi ikut menambah biaya fasilitas meja: ' + JSON.stringify(R.resOrder) + (R.resErr ? ' ERR ' + R.resErr : ''));
}

/* 5. pesanan terkirim ke server (sinkron antar perangkat) */
if (R && R.order && R.order.id) {
  await new Promise(res => setTimeout(res, 2500));
  const srv = await call('GET', '/api/data', null, otok);
  const list = srv.data && srv.data.payload && srv.data.payload.orders;
  const hit = Array.isArray(list) ? list.find(o => String(o.id) === R.order.id) : null;
  check(!!hit && Number(hit.tableFee) === 10000 && String(hit.total) === 'Rp 20.000',
    'pesanan dengan biaya fasilitas terkirim ke server: ' + JSON.stringify(hit ? { id: hit.id, total: hit.total, tableFee: hit.tableFee, tableFacility: hit.tableFacility } : (Array.isArray(list) ? list.length + ' pesanan' : list)));
}

console.log(failed ? '== GAGAL: ' + failed + ' pemeriksaan ==' : '== SEMUA LULUS ==');
process.exit(failed ? 1 : 0);
