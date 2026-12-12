/* Uji modul Resep / BOM (API + Chrome headless) terhadap wrangler dev :8790
   Skenario utama: Nasi Ayam Bakar Rp25.000 — beras 150 g, ayam 100 g,
   bumbu 20 g, sayur 50 g per porsi (harga beli persediaan nyata).
   API : data awal (resep + yield multi-porsi) diterima; recipeLog dengan
      field `yield` diterima; recipeLog yield=0 DITOLAK; kasir DITOLAK
      menulis resep.
   Chrome : HPP/laba/food cost dari harga beli persediaan, simulator
      kebutuhan untuk 10 porsi, parsing desimal resep ("1,5" bukan 15),
      pemotongan stok saat bayar + snapshot COGS per pesanan, harga beli
      naik → HPP baru untuk transaksi BARU (transaksi lama tetap), ubah
      resep → riwayat tercatat & transaksi lama tak berubah, laporan HPP
      memakai snapshot, pembatalan mengembalikan stok tepat (tanpa dobel),
      resep multi-porsi (yield 4), sub-resep, dan bahan khusus varian. */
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
const num = s => { if (typeof s === 'number') return isFinite(s) ? s : NaN; const m = /-?[\d.,]+/.exec(String(s == null ? '' : s)); return m ? parseFloat(m[0].replace(/\./g, '').replace(',', '.')) : NaN };
const close = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-6;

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

console.log('== uji resep / bom ==');
const health = await call('GET', '/api/health');
check(health.status === 200 && health.data && health.data.ok, 'server dev hidup');

const stamp = Date.now();
const owner = await login(`owner.bom${stamp}@rasa.local`, 'register', { name: 'Owner BOM', resto: 'Resto BOM' });
const otok = owner.token;
ok('owner login');

const applied = r => r.data && Array.isArray(r.data.applied) && r.data.applied.length > 0;
const invalidOf = r => ((r.data && r.data.invalid) || []).map(x => x.key + ': ' + x.reason).join('; ');

/* ---------- 1. data awal sesuai skenario uji ---------- */
const INV = [
  { id: 'inv_beras', name: 'Beras Uji', cat: 'Bahan utama', unit: 'kg', stock: 10, min: 2, cost: 14000 },
  { id: 'inv_ayam', name: 'Ayam Uji', cat: 'Protein', unit: 'kg', stock: 5, min: 1, cost: 48000 },
  { id: 'inv_bumbu', name: 'Bumbu Uji', cat: 'Bumbu', unit: 'kg', stock: 3, min: 0.5, cost: 20000 },
  { id: 'inv_sayur', name: 'Sayur Uji', cat: 'Bahan dasar', unit: 'kg', stock: 4, min: 1, cost: 12000 }
];
const mk = (id, name, price, stock, variants) =>
  ({ id, name, price, cat: 'Makanan', type: 'Makanan', sold: 0, stock, variants: variants || [], image: '', available: true });
const PRD = [
  mk('prod_nab', 'Nasi Ayam Bakar', 25000, 50),
  mk('prod_batch', 'Rendang 4 Porsi', 120000, 20),
  mk('prod_sambal', 'Sambal Uji', 5000, 20),
  mk('prod_paket', 'Paket Sambal Uji', 30000, 20),
  mk('prod_var', 'Ayam Geprek Uji', 20000, 20, ['Pedas', 'Original'])
];
const RC = [
  { id: 'rc_nab', productId: 'prod_nab', items: [
    { invId: 'inv_beras', qty: 0.15 }, { invId: 'inv_ayam', qty: 0.1 },
    { invId: 'inv_bumbu', qty: 0.02 }, { invId: 'inv_sayur', qty: 0.05 }] },
  { id: 'rc_batch', productId: 'prod_batch', yield: 4, items: [{ invId: 'inv_ayam', qty: 0.8 }] },
  { id: 'rc_sambal', productId: 'prod_sambal', yield: 4, items: [{ invId: 'inv_bumbu', qty: 0.04 }] },
  { id: 'rc_paket', productId: 'prod_paket', items: [{ sub: 'prod_sambal', qty: 2 }, { invId: 'inv_beras', qty: 0.1 }] },
  { id: 'rc_var', productId: 'prod_var', items: [
    { invId: 'inv_ayam', qty: 0.1 }, { invId: 'inv_bumbu', qty: 0.02, v: 'Pedas' },
    { invId: 'inv_sayur', qty: 0.03, v: 'Original' }] }
];
const RL = [{ id: 'rl_bom0', productId: 'prod_nab', t: Date.now(), yield: 1,
  items: [{ invId: 'inv_beras', qty: 0.15 }], by: 'Owner BOM', note: 'Membuat resep baru' }];

let r = await put({ inventory: INV }, ['inventory'], otok);
check(applied(r), 'data awal 4 bahan diterima' + (invalidOf(r) ? ' INVALID: ' + invalidOf(r) : ''));

r = await put({ products: PRD }, ['products'], otok);
check(applied(r), '5 produk uji diterima' + (invalidOf(r) ? ' INVALID: ' + invalidOf(r) : ''));

r = await put({ recipes: RC }, ['recipes'], otok);
check(applied(r), '5 resep diterima (termasuk yield 4 porsi)' + (invalidOf(r) ? ' INVALID: ' + invalidOf(r) : ''));

r = await put({ recipeLog: RL }, ['recipeLog'], otok);
check(applied(r), 'recipeLog dengan field yield diterima' + (invalidOf(r) ? ' INVALID: ' + invalidOf(r) : ''));

r = await put({ recipeLog: [Object.assign({}, RL[0], { id: 'rl_bom1', yield: 0 })] }, ['recipeLog'], otok);
check(!applied(r) && invalidOf(r).indexOf('recipeLog') >= 0,
  'recipeLog yield=0 DITOLAK server: ' + invalidOf(r));

r = await put({ recipeLog: RL }, ['recipeLog'], otok);
check(!invalidOf(r) && !(r.data && r.data.denied && r.data.denied.length),
  'recipeLog tetap utuh setelah penolakan' + (invalidOf(r) ? ' INVALID: ' + invalidOf(r) : ''));

/* ---------- izin: kasir tidak boleh menulis resep ---------- */
const staff = await call('POST', '/api/staff', { name: 'Kasir BOM', email: `kasir.bom${stamp}@rasa.local`, role: 'kasir' }, otok);
check(staff.data && staff.data.ok, 'staf kasir dibuat');
const klogin = await login(`kasir.bom${stamp}@rasa.local`, 'login');
const ktok = klogin.token;
/* kirim versi yang BERBEDA (takaran beras 0,16) supaya bukan sekadar "unchanged" */
const RC_KASIR = RC.map(x => x.id === 'rc_nab'
  ? Object.assign({}, x, { items: x.items.map((it, i) => i === 0 ? Object.assign({}, it, { qty: 0.16 }) : it) })
  : x);
r = await put({ recipes: RC_KASIR }, ['recipes'], ktok);
check(r.data && Array.isArray(r.data.denied) && r.data.denied.some(x => x.key === 'recipes'),
  'kasir DITOLAK menulis recipes: ' + JSON.stringify(r.data && r.data.denied) + ' applied=' + JSON.stringify(r.data && r.data.applied));

/* ---------- 2. Chrome headless: alur Resep/BOM nyata ---------- */
console.log('-- alur Chrome: resep/bom --');
const TOKEN = otok;
const page = `<!doctype html><html lang="id"><meta charset="utf-8"><title>uji bom</title>
<style>body{font:13px sans-serif;padding:10px}#out{white-space:pre-wrap}</style>
<pre id="out">pending</pre>
<script>
window.onerror=function(m,s,l,c){try{document.getElementById('out').textContent='ERR:'+m+' @'+l+':'+c}catch(e){}};
var TOKEN=${JSON.stringify(TOKEN)}, R={}, step=0, n=0;
try{localStorage.setItem('restaurant-os:session',TOKEN);}catch(e){}
var f=document.createElement('iframe');
f.style.cssText='position:fixed;left:-5000px;top:0;width:1440px;height:900px';
f.src='/#recipes';
document.body.appendChild(f);
function done(o){ clearInterval(iv); document.getElementById('out').textContent='RESULT:'+JSON.stringify(o); }
function q(d,s){return d.querySelector(s)}
function all(d,s){return Array.prototype.slice.call(d.querySelectorAll(s))}
function txt(d,s){var e=q(d,s);return e?(e.textContent||'').trim():''}
function click(d,sel){var e=q(d,sel);if(!e)return false;e.click();return true}
function setVal(el,v){ if(!el)return false; el.value=v;
  el.dispatchEvent(new Event('input',{bubbles:true}));
  el.dispatchEvent(new Event('change',{bubbles:true})); return true }
function toast(d){var t=q(d,'#toast');return t?(t.textContent||'').trim():''}
function gotoPage(d,p){var b=all(d,'[data-page="'+p+'"]')[0];if(!b)return false;b.click();return true}
function statVal(dd,label){var cs=all(dd,'.stat-card');for(var i=0;i<cs.length;i++){
  var t=cs[i].querySelector('.stat-top');
  if(t&&t.textContent.indexOf(label)===0){var v=cs[i].querySelector('.stat-value');return v?v.textContent.trim():''}}return ''}
function readStore(){try{return JSON.parse(f.contentWindow.localStorage.getItem('restaurant-os:v1'))}catch(e){return null}}
function invOf(s,id){var a=(s&&s.inventory)||[];for(var i=0;i<a.length;i++){if(String(a[i].id)===id)return a[i]}return null}
function prodOf(s,id){var a=(s&&s.products)||[];for(var i=0;i<a.length;i++){if(String(a[i].id)===id)return a[i]}return null}
function ordersNab(s){return ((s&&s.orders)||[]).filter(function(o){
  return (o.detail||[]).some(function(d){return String(d.pid)==='prod_nab'})})}
function stocksOf(s){var o={};['inv_beras','inv_ayam','inv_bumbu','inv_sayur'].forEach(function(id){
  var x=invOf(s,id);o[id]=x?x.stock:null});return o}
function invRow(d,name){
  var rows=all(d,'tbody tr');
  for(var i=0;i<rows.length;i++){
    var tr=rows[i];
    if(tr.getAttribute('data-hay')!==null)continue;
    if(tr.children.length<7)continue;
    if((tr.textContent||'').indexOf(name)>=0)return tr;
  } return null}
/* baris tabel Resep/BOM (6 kolom): produk, bahan, HPP/ps, laba, food cost, aksi */
function recipeNabRow(d){
  var rows=all(d,'tbody tr');
  for(var i=0;i<rows.length;i++){var tr=rows[i];
    if(tr.children.length<6)continue;
    if((tr.textContent||'').indexOf('Nasi Ayam Bakar')<0)continue;
    /* kolom HPP juga memuat sub-teks "batch Rp …" — ambil node teks pertamanya saja */
    var hc=tr.children[2], hpp='';
    for(var c=0;c<hc.childNodes.length;c++){
      var nd=hc.childNodes[c];
      if(nd.nodeType===3 && nd.nodeValue.trim()){hpp=nd.nodeValue;break}
    }
    if(!hpp) hpp=hc.textContent||'';
    return {hpp:hpp.trim(),laba:(tr.children[3].textContent||'').trim(),
      fc:(tr.children[4].textContent||'').trim()};
  } return null}
/* baris laporan HPP (9 kolom) */
function repNabRow(d){
  var rows=all(d,'tbody tr');
  for(var i=0;i<rows.length;i++){var tr=rows[i];
    if(tr.children.length<9)continue;
    if((tr.textContent||'').indexOf('Nasi Ayam Bakar')<0)continue;
    return {hpp:(tr.children[1].textContent||'').trim(),laba:(tr.children[3].textContent||'').trim(),
      terjual:(tr.children[5].textContent||'').trim(),
      hppTerjual:(tr.children[6].textContent||'').trim(),
      labaPer:(tr.children[7].textContent||'').trim()};
  } return null}
function bomRows(d){
  return all(d,'#bomStudio .bom-tr').map(function(r){
    var inp=r.querySelector('[data-bom-qty]');
    var us=r.querySelector('[data-bom-unit]');
    var ps=r.querySelector('[data-bom-inv]');
    var nm='';
    if(ps&&ps.options&&ps.options[ps.selectedIndex])nm=(ps.options[ps.selectedIndex].textContent||'').trim();
    return {name:nm.split(' (')[0],qty:inp?inp.value:'',unit:us?us.value:''};
  });
}
var iv=setInterval(function(){
  n++;
  if(n>1700){ done({error:'timeout di step '+step,step:step,R:R,n:n,toast:toast(document)}); return }
  var d=null; try{d=f.contentDocument}catch(e){}
  if(!d){ if(n>500) done({error:'iframe tidak bisa dibuka',n:n}); return }
  var w=null; try{w=f.contentWindow}catch(e){}

  if(step===0){
    var head=txt(d,'.page-heading h1');
    if(head!=='Resep & Bill of Materials'){ if(n>400){done({error:'halaman Resep tidak tampil',head:head,n:n});} return }
    var row=recipeNabRow(d);
    if(!row){ if(n>700){done({error:'baris Nasi Ayam Bakar belum tampil',n:n});} return }
    if(!q(d,'[data-action="recipe-edit:prod_nab"]')){ if(n>800){done({error:'tombol Ubah resep tidak ada',n:n});} return }
    R.heading=head;
    R.row0=row;
    try{
      var s0=readStore();
      R.stocks0=stocksOf(s0);
      /* recipeOf adalah const (bukan properti window) → ambil dari store */
      var rs0=null; ((s0&&s0.recipes)||[]).forEach(function(x){if(String(x.productId)==='prod_nab')rs0=x});
      R.batch0=w.bomCost(rs0);
      R.usage10={};
      w.bomUsage(rs0,10,'').forEach(function(u){R.usage10[u.invId]=u.qty});
    }catch(e){R.initErr=String(e)}
    if(!click(d,'[data-action="recipe-edit:prod_nab"]')){ done({error:'klik Ubah resep gagal',R:R}); return }
    step=1; return;
  }

  if(step===1){
    if(!q(d,'#bomYield')){ if(n>900){done({error:'modal resep tidak terbuka',R:R,toast:toast(d)});} return }
    R.yieldRaw=q(d,'#bomYield').value;
    R.bomRows=bomRows(d);
    /* --- simulator kebutuhan untuk 10 porsi --- */
    if(!setVal(q(d,'#bomSimN'),'10')){ done({error:'input simulator kebutuhan tidak ada',R:R}); return }
    if(!click(d,'[data-action="recipe-sim"]')){ done({error:'tombol Hitung kebutuhan tidak ada',R:R}); return }
    R.sim10=(q(d,'#bomSimOut')?q(d,'#bomSimOut').textContent:'').trim();
    /* --- angka "Simulasi Biaya & HPP (Real-time)" sebagai pembanding akurasi --- */
    R.simHpp=(q(d,'#bomSimHpp')?q(d,'#bomSimHpp').textContent:'').trim();
    R.simFc=(q(d,'#bomSimFc')?q(d,'#bomSimFc').textContent:'').trim();
    R.simMargin=(q(d,'#bomSimMargin')?q(d,'#bomSimMargin').textContent:'').trim();
    /* --- parsing desimal: "1.5" harus 1,5 (bukan 15) --- */
    var qis=all(d,'[data-bom-qty]');
    if(qis.length<4){ done({error:'baris takaran kurang dari 4',R:R}); return }
    setVal(qis[2],'1.5');
    try{ w.readRecipeDraft(); R.decErr=''; }catch(e){ R.decErr=String(e&&e.message||e) }
    try{ R.decQty=f.contentWindow.eval('recipeDraft.items[2].qty'); }catch(e){ R.decEval=String(e) }
    setVal(qis[2],'0,02');
    if(!click(d,'#bomStudio [data-action="recipe-back"]')){ done({error:'tutup studio resep (Kembali) gagal',R:R}); return }
    step=2; return;
  }

  if(step===2){
    if(q(d,'#bomYield')){ if(n>1000){done({error:'modal resep tidak tertutup',R:R});} return }
    if(!gotoPage(d,'menu')){ done({error:'navigasi Menu gagal',R:R}); return }
    step=3; return;
  }

  if(step===3){
    var h=txt(d,'.page-heading h1');
    if(h.indexOf('Menu')<0){ if(n>1200){done({error:'halaman Menu tidak tampil',h:h,R:R});} return }
    if(!click(d,'[data-action="cart-add:prod_nab"]')){ if(n>1400){done({error:'tombol tambah Nasi Ayam Bakar tidak ada',R:R});} return }
    step=4; return;
  }

  if(step===4){
    if(!click(d,'[data-action="checkout"]')){ if(n>1500){done({error:'tombol checkout tidak muncul',R:R,toast:toast(d)});} return }
    step=5; return;
  }

  if(step===5){
    if(!q(d,'#coPayBtn')){ if(n>1600){done({error:'modal pembayaran tidak terbuka',R:R,toast:toast(d)});} return }
    click(d,'#coPayBtn'); step=6; return;
  }

  if(step===6){
    if(!q(d,'.modal-success')){ if(n>2400){done({error:'pembayaran pertama tidak berhasil',R:R,toast:toast(d)});} return }
    R.paid1=true; R.pay1Toast=toast(d);
    var s1=readStore();
    var os1=ordersNab(s1);
    if(os1.length!==1){ done({error:'pesanan NAB harus 1, ada '+os1.length,R:R}); return }
    R.o1id=String(os1[0].id);
    R.o1={cogs:os1[0].cogs,dcogs:(os1[0].detail&&os1[0].detail[0]?os1[0].detail[0].cogs:null),
      bomApplied:os1[0].bomApplied,cls:os1[0].cls,
      bomLines:(os1[0].bomLines||[]).map(function(x){return {invId:x.invId,qty:x.qty}})};
    R.stocks1=stocksOf(s1);
    var p1=prodOf(s1,'prod_nab'); R.prod1=p1?{stock:p1.stock,sold:p1.sold,auto:w.RasaProductStockIsAuto(p1),calc:w.RasaProductStock(p1)}:null;
    R.log1=((s1&&s1.stockLog)||[]).filter(function(e){return String(e.ref)===R.o1id&&e.kind==='bom'})
      .map(function(e){return {invId:e.invId,qty:e.qty,cost:e.cost,note:e.note||''}});
    if(!gotoPage(d,'inventory')){ done({error:'navigasi Persediaan gagal',R:R}); return }
    step=7; return;
  }

  if(step===7){
    var trB=invRow(d,'Bumbu Uji');
    if(!trB){ if(n>2600){done({error:'baris Bumbu tidak ada di Persediaan',R:R});} return }
    var bE=trB.querySelector('[data-action^="inv-edit:inv_bumbu"]');
    if(!bE){ done({error:'tombol Ubah Bumbu tidak ada',R:R}); return }
    bE.click(); step=8; return;
  }

  if(step===8){
    var cEl=q(d,'#invCost');
    if(!cEl){ if(n>2800){done({error:'form bahan tidak terbuka',R:R,toast:toast(d)});} return }
    R.costRaw=cEl.value;
    setVal(cEl,'25000');
    if(!click(d,'.modal [data-action^="save-inv:"]')){ done({error:'tombol simpan bahan tidak ada',R:R}); return }
    step=9; return;
  }

  if(step===9){
    if(q(d,'#invCost')){ if(n>3000){R.costToast=toast(d);done({error:'form bahan tidak tertutup',R:R});} return }
    R.costToast=toast(d);
    var s2=readStore();
    var b2=invOf(s2,'inv_bumbu');
    R.bumbuCost=b2?b2.cost:null;
    if(!gotoPage(d,'recipes')){ done({error:'kembali ke Resep gagal',R:R}); return }
    step=10; return;
  }

  if(step===10){
    var row1=recipeNabRow(d);
    if(!row1){ if(n>3200){done({error:'baris resep tidak tampil setelah harga naik',R:R});} return }
    R.row1=row1;
    try{
      var rs1=null; ((readStore()&&readStore().recipes)||[]).forEach(function(x){if(String(x.productId)==='prod_nab')rs1=x});
      R.batch1=w.bomCost(rs1);
    }catch(e){ R.batchErr=String(e) }
    var s3=readStore();
    var o1b=ordersNab(s3).filter(function(o){return String(o.id)===R.o1id})[0];
    R.o1cogsAfterPrice=o1b?o1b.cogs:null;
    if(!gotoPage(d,'reports')){ done({error:'navigasi Laporan gagal',R:R}); return }
    step=11; return;
  }

  if(step===11){
    var chip=q(d,'[data-action="rep-type:hpp"]');
    if(!chip){ if(n>3400){done({error:'chip laporan HPP tidak ada',R:R});} return }
    if(chip.className.indexOf('selected')<0){ chip.click(); }
    step=12; return;
  }

  if(step===12){
    var rr1=repNabRow(d);
    if(!rr1){ if(n>3600){done({error:'baris laporan HPP tidak tampil',R:R});} return }
    R.stat1=statVal(d,'HPP terjual periode ini');
    R.rowRep1=rr1;
    if(!gotoPage(d,'menu')){ done({error:'kembali ke Menu (jual-2) gagal',R:R}); return }
    step=13; return;
  }

  if(step===13){
    if(!click(d,'[data-action="cart-add:prod_nab"]')){ if(n>3800){done({error:'tombol tambah (jual-2) tidak ada',R:R});} return }
    step=14; return;
  }

  if(step===14){
    if(!click(d,'[data-action="checkout"]')){ if(n>3900){done({error:'checkout jual-2 tidak muncul',R:R,toast:toast(d)});} return }
    step=15; return;
  }

  if(step===15){
    if(!q(d,'#coPayBtn')){ if(n>4000){done({error:'modal bayar jual-2 tidak ada',R:R,toast:toast(d)});} return }
    click(d,'#coPayBtn'); step=16; return;
  }

  if(step===16){
    if(!q(d,'.modal-success')){ if(n>4700){done({error:'pembayaran kedua gagal',R:R,toast:toast(d)});} return }
    R.paid2=true;
    var s4=readStore();
    var os2=ordersNab(s4);
    if(os2.length!==2){ done({error:'pesanan NAB harus 2, ada '+os2.length,R:R}); return }
    var o2=os2.filter(function(o){return String(o.id)!==R.o1id})[0];
    R.o2=o2?{id:String(o2.id),cogs:o2.cogs,dcogs:(o2.detail&&o2.detail[0]?o2.detail[0].cogs:null)}:null;
    R.stocks2=stocksOf(s4);
    var p2=prodOf(s4,'prod_nab'); R.prod2=p2?{stock:p2.stock,sold:p2.sold,auto:w.RasaProductStockIsAuto(p2),calc:w.RasaProductStock(p2)}:null;
    if(!gotoPage(d,'recipes')){ done({error:'kembali ke Resep (jual-2) gagal',R:R}); return }
    step=17; return;
  }

  if(step===17){
    if(!recipeNabRow(d)){ if(n>4900){done({error:'halaman Resep tidak siap untuk edit kedua',R:R});} return }
    if(!click(d,'[data-action="recipe-edit:prod_nab"]')){ done({error:'klik Ubah resep (2) gagal',R:R}); return }
    step=18; return;
  }

  if(step===18){
    if(!q(d,'#bomYield')){ if(n>5100){done({error:'modal resep kedua tidak terbuka',R:R,toast:toast(d)});} return }
    var qis2=all(d,'[data-bom-qty]');
    if(qis2.length<4){ done({error:'baris takaran kurang dari 4 (edit ke-2)',R:R}); return }
    setVal(qis2[2],'0,03');
    if(!click(d,'#bomStudio [data-action="recipe-save"]')){ done({error:'tombol Simpan resep tidak ada',R:R}); return }
    step=19; return;
  }

  if(step===19){
    if(q(d,'#bomYield')){ if(n>5300){R.saveToast=toast(d);done({error:'resep tidak tersimpan',R:R});} return }
    R.saveToast=toast(d);
    var s5=readStore();
    var rn=null; ((s5&&s5.recipes)||[]).forEach(function(x){if(String(x.productId)==='prod_nab')rn=x});
    var bi=null; (rn&&rn.items?rn.items:[]).forEach(function(i){if(String(i.invId)==='inv_bumbu')bi=i});
    R.bumbuQty=bi?bi.qty:null;
    var rlogs=((s5&&s5.recipeLog)||[]).filter(function(e){return String(e.productId)==='prod_nab'})
      .sort(function(a,b){return (Number(b.t)||0)-(Number(a.t)||0)});
    var lg=rlogs[0]||null, li=null;
    (lg&&lg.items?lg.items:[]).forEach(function(i){if(String(i.invId)==='inv_bumbu')li=i});
    R.logNew=lg?{note:lg.note,yield:lg.yield,bumbuQty:li?li.qty:null}:null;
    var cAfter={}; ordersNab(s5).forEach(function(o){cAfter[String(o.id)]=o.cogs});
    R.cogsAfterRecipe=cAfter;
    R.row2=recipeNabRow(d);
    R.logPanelHas=(d.body.textContent||'').indexOf('Mengubah komposisi resep')>=0;
    if(!gotoPage(d,'reports')){ done({error:'kembali ke Laporan (setelah ubah resep) gagal',R:R}); return }
    step=20; return;
  }

  if(step===20){
    var rr2=repNabRow(d);
    if(!rr2){ if(n>5500){done({error:'baris laporan HPP (2) tidak tampil',R:R});} return }
    R.stat2=statVal(d,'HPP terjual periode ini');
    R.rowRep2=rr2;
    if(!gotoPage(d,'menu')){ done({error:'kembali ke Menu (batal pesanan) gagal',R:R}); return }
    step=21; return;
  }

  if(step===21){
    /* batalkan pesanan PERTAMA lewat tombol UI "Pesanan saya" */
    var btns=all(d,'[data-action^="cancel-order:"]');
    var target=null;
    for(var i=0;i<btns.length;i++){
      if(btns[i].getAttribute('data-action')==='cancel-order:'+R.o1id){target=btns[i];break}
    }
    if(!target){ if(n>5700){done({error:'tombol batalkan '+R.o1id+' tidak ada',R:R,n:n});} return }
    target.click(); step=22; return;
  }

  if(step===22){
    var cf=q(d,'[data-action^="confirm-cancel-order:"]');
    if(!cf){ if(n>5900){done({error:'modal konfirmasi batal tidak terbuka',R:R,toast:toast(d)});} return }
    cf.click(); step=23; return;
  }

  if(step===23){
    R.cancelToast=toast(d);
    var s6=readStore();
    R.stocks3=stocksOf(s6);
    var p3=prodOf(s6,'prod_nab'); R.prod3=p3?{stock:p3.stock,sold:p3.sold,auto:w.RasaProductStockIsAuto(p3),calc:w.RasaProductStock(p3)}:null;
    var o1c=null; ordersNab(s6).forEach(function(o){if(String(o.id)===R.o1id)o1c=o});
    R.o1AfterCancel=o1c?{cls:o1c.cls,restocked:o1c.restocked,cogs:o1c.cogs}:null;
    R.restockLog=((s6&&s6.stockLog)||[]).filter(function(e){return String(e.ref)===R.o1id+' batal'&&e.kind==='restock'})
      .map(function(e){return {invId:e.invId,qty:e.qty}});
    /* pengembalian ganda harus ditolak (guard restocked) */
    try{
      R.guard=f.contentWindow.eval("(function(){var o=(store.orders||[]).filter(function(x){return String(x.id)==='"+R.o1id+"'})[0];return {found:!!o,ret:o?restockOrder(o):null}})()");
    }catch(e){ R.guardErr=String(e) }
    R.stocksAfterGuard=stocksOf(readStore());
    if(!gotoPage(d,'reports')){ done({error:'kembali ke Laporan (setelah batal) gagal',R:R}); return }
    step=24; return;
  }

  if(step===24){
    var rr3=repNabRow(d);
    if(!rr3){ if(n>6100){done({error:'baris laporan HPP (3) tidak tampil',R:R});} return }
    R.stat3=statVal(d,'HPP terjual periode ini');
    R.rowRep3=rr3;
    step=25; return;
  }

  /* --- resep multi-porsi (yield 4): jual 1 porsi = 1/4 batch --- */
  if(step===25){
    try{
      var s7=readStore(); var ay=invOf(s7,'inv_ayam');
      R.batchTest={before:ay?ay.stock:null,calcBefore:w.RasaProductStock(prodOf(s7,'prod_batch'))};
      var oB={id:'ORD-BATCH-UJI',detail:[{pid:'prod_batch',qty:1}]};
      R.batchTest.ret=w.applyBom(oB);
      R.batchTest.cogs=oB.cogs;
      R.batchTest.lines=oB.bomLines;
      var s8=readStore(); var ay2=invOf(s8,'inv_ayam'); var pb=prodOf(s8,'prod_batch');
      R.batchTest.after=ay2?ay2.stock:null;
      R.batchTest.prod=pb?{stock:pb.stock,sold:pb.sold,auto:w.RasaProductStockIsAuto(pb),calc:w.RasaProductStock(pb)}:null;
    }catch(e){ R.batchTestErr=String(e) }
    step=26; return;
  }

  /* --- sub-resep: induk butuh 2 porsi sambal (resep sambal yield 4) --- */
  if(step===26){
    try{
      var s9=readStore();
      R.subTest={bumbuBefore:(invOf(s9,'inv_bumbu')||{}).stock,berasBefore:(invOf(s9,'inv_beras')||{}).stock};
      var oS={id:'ORD-SUB-UJI',detail:[{pid:'prod_paket',qty:1}]};
      R.subTest.ret=w.applyBom(oS);
      R.subTest.cogs=oS.cogs;
      var s10=readStore();
      R.subTest.bumbuAfter=(invOf(s10,'inv_bumbu')||{}).stock;
      R.subTest.berasAfter=(invOf(s10,'inv_beras')||{}).stock;
    }catch(e){ R.subTestErr=String(e) }
    step=27; return;
  }

  /* --- bahan khusus varian: Pedas memakai bumbu, Original memakai sayur --- */
  if(step===27){
    try{
      R.varTest={};
      ['Pedas','Original'].forEach(function(v){
        var sb=readStore();
        var b={ayam:(invOf(sb,'inv_ayam')||{}).stock,bumbu:(invOf(sb,'inv_bumbu')||{}).stock,
          sayur:(invOf(sb,'inv_sayur')||{}).stock};
        var oV={id:'ORD-VAR-'+v.toUpperCase(),detail:[{pid:'prod_var',qty:1,variant:v}]};
        var ret=w.applyBom(oV);
        var sa=readStore();
        R.varTest[v]={ret:ret,cogs:oV.cogs,before:b,
          ayam:(invOf(sa,'inv_ayam')||{}).stock,bumbu:(invOf(sa,'inv_bumbu')||{}).stock,
          sayur:(invOf(sa,'inv_sayur')||{}).stock};
      });
    }catch(e){ R.varTestErr=String(e) }
    if(!gotoPage(d,'recipes')){ done({error:'navigasi Resep (uji yield) gagal',R:R}); return }
    step=28; return;
  }

  if(step===28){
    if(!recipeNabRow(d)){ if(n>6500){done({error:'halaman Resep (uji yield) tidak siap',R:R});} return }
    if(!click(d,'[data-action="recipe-edit:prod_nab"]')){ done({error:'klik Ubah resep (yield) gagal',R:R}); return }
    step=29; return;
  }

  if(step===29){
    if(!q(d,'#bomYield')){ if(n>6700){done({error:'modal resep (yield) tidak terbuka',R:R});} return }
    if(!setVal(q(d,'#bomYield'),'2')){ done({error:'input porsi per batch tidak ada',R:R}); return }
    if(!click(d,'#bomStudio [data-action="recipe-save"]')){ done({error:'tombol Simpan (yield) tidak ada',R:R}); return }
    step=30; return;
  }

  if(step===30){
    if(q(d,'#bomYield')){ if(n>6900){R.yieldToast=toast(d);done({error:'resep yield tidak tersimpan',R:R});} return }
    R.yieldToast=toast(d);
    var s13=readStore();
    var rn2=null; ((s13&&s13.recipes)||[]).forEach(function(x){if(String(x.productId)==='prod_nab')rn2=x});
    R.finalYield=rn2?rn2.yield:null;
    var rl2=((s13&&s13.recipeLog)||[]).filter(function(e){return String(e.productId)==='prod_nab'})
      .sort(function(a,b){return (Number(b.t)||0)-(Number(a.t)||0)});
    R.logYield=rl2[0]?{note:rl2[0].note,yield:rl2[0].yield}:null;
    R.row3=recipeNabRow(d);
    var cFin={}; ordersNab(s13).forEach(function(o){cFin[String(o.id)]=o.cogs});
    R.cogsFinal=cFin;
    done(R); return;
  }
if(n%20===0){try{document.getElementById('out').textContent='PROGRESS step='+step+' n='+n}catch(e){}}
},200);
</script>`;

const file = join(process.cwd(), 'test-uji-bom.html');
writeFileSync(file, page, 'utf8');
const prof = mkdtempSync(join(tmpdir(), 'bom-'));
let dom = '';
try {
  dom = execFileSync(chrome, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-sandbox',
    '--user-data-dir=' + prof, '--virtual-time-budget=420000', '--dump-dom', base + '/test-uji-bom.html'
  ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 420000 });
} catch (e) {
  console.log('Chrome gagal: ' + String(e.message).slice(0, 400));
}
try { rmSync(file, { force: true }) } catch (e) {}
try { rmSync(prof, { recursive: true, force: true }) } catch (e) {}

const m = /RESULT:([\s\S]*?)<\/pre>/.exec(dom);
const unesc = s => String(s || '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&#x27;/g, "'").replace(/&amp;/g, '&');
if (!m) {
  bad('tidak ada hasil dari halaman uji (DOM ' + dom.length + ' char)');
  try { writeFileSync(join(process.cwd(), 'test-uji-bom.dom.html'), dom, 'utf8'); console.log('  DOM disimpan ke test-uji-bom.dom.html'); } catch (e) {}
  console.log('HEAD: ' + dom.slice(0, 300));
  console.log('TAIL: ' + dom.slice(-900));
}
else {
  let R = null;
  try { R = JSON.parse(unesc(m[1]).trim()) } catch (e) { bad('hasil bukan JSON: ' + unesc(m[1]).slice(0, 800)) }
  if (R) {
    if (R.error) bad('error alur: ' + R.error + (R.step != null ? ' (step ' + R.step + ')' : '') + ' | ' + JSON.stringify(R.R || R || {}).slice(0, 4000));

    /* ---------- halaman & HPP awal (dari harga beli persediaan) ---------- */
    check(R.heading === 'Resep & Bill of Materials', 'halaman Resep render: ' + R.heading);
    check(!R.initErr, 'pembacaan data awal tanpa error: ' + R.initErr);
    const b = R.stocks0 || {};
    check(close(b.inv_beras, 10) && close(b.inv_ayam, 5) && close(b.inv_bumbu, 3) && close(b.inv_sayur, 4),
      'stok awal bahan sesuai skenario: ' + JSON.stringify(b));
    check(R.row0 && R.row0.hpp === 'Rp 7.900' && String(R.row0.laba).indexOf('Rp 17.100') >= 0 && R.row0.fc === '31,6%',
      'HPP/laba/food cost awal dari harga beli (7.900 / 17.100 / 31,6% — desimal penuh seperti simulator): ' + JSON.stringify(R.row0));

    /* ---------- akurasi: daftar resep harus IDENTIK dengan simulator ---------- */
    check(R.simHpp === R.row0.hpp && R.simFc === R.row0.fc,
      'Food cost & HPP daftar resep identik dengan Simulasi Biaya & HPP (Real-time): ' +
      JSON.stringify({ sim: { hpp: R.simHpp, fc: R.simFc }, list: { hpp: R.row0.hpp, fc: R.row0.fc } }));
    var simMg = String(R.simMargin || '').split(' (')[0].trim();
    check(!!simMg && String(R.row0.laba).indexOf(simMg) === 0,
      'Margin daftar resep identik dengan simulator: ' + JSON.stringify({ sim: simMg, list: R.row0.laba }));
    var mgNum = parseFloat(String(R.row0.laba).replace(',', '.'));
    var fcNum = parseFloat(String(R.row0.fc).replace(',', '.'));
    check(isFinite(mgNum) && isFinite(fcNum) && Math.abs(mgNum + fcNum - 100) < 0.2,
      'margin + food cost = 100% tanpa pembulatan (bukan 68,4 + 32): ' + mgNum + ' + ' + fcNum);
    check(close(R.batch0, 7900), 'biaya batch = 0,15×14000 + 0,1×48000 + 0,02×20000 + 0,05×12000 = 7.900: ' + R.batch0);

    /* ---------- kebutuhan untuk jumlah porsi ---------- */
    const u10 = R.usage10 || {};
    check(close(u10.inv_beras, 1.5) && close(u10.inv_ayam, 1) && close(u10.inv_bumbu, 0.2) && close(u10.inv_sayur, 0.5),
      'kebutuhan 10 porsi: beras 1,5 · ayam 1 · bumbu 0,2 · sayur 0,5 kg: ' + JSON.stringify(u10));
    check(R.yieldRaw === '', 'field porsi per batch kosong (resep per porsi): "' + R.yieldRaw + '"');
    const br = R.bomRows || [];
    check(br.length === 4 && br[2] && br[2].qty === '0,02' && br[2].unit === 'kg' && br[0].unit === 'kg',
      '4 baris resep terbaca dengan satuan persediaan: ' + JSON.stringify(br));
    const sim = String(R.sim10 || '');
    check(sim.indexOf('1,5 kg') >= 0 && sim.indexOf('Beras Uji') >= 0 &&
      sim.indexOf('1 kg') >= 0 && sim.indexOf('Ayam Uji') >= 0 &&
      sim.indexOf('0,2 kg') >= 0 && sim.indexOf('Bumbu Uji') >= 0 &&
      sim.indexOf('0,5 kg') >= 0 && sim.indexOf('Sayur Uji') >= 0,
      'simulator 10 porsi menampilkan kebutuhan tiap bahan: ' + sim);
    check(sim.indexOf('Rp 79.000') >= 0 && sim.indexOf('Rp 7.900') >= 0,
      'simulator menampilkan biaya batch & HPP per porsi: ' + sim);
    check(!R.decErr && close(R.decQty, 1.5),
      'parsing desimal resep: "1.5" dibaca 1,5 (bukan 15): ' + R.decQty + (R.decErr ? ' ERR ' + R.decErr : '') + (R.decEval ? ' EVAL ' + R.decEval : ''));

    /* ---------- penjualan 1: pemotongan stok + snapshot COGS ---------- */
    check(R.paid1 === true, 'pembayaran pertama berhasil: ' + R.pay1Toast);
    const s1 = R.stocks1 || {};
    check(close(s1.inv_beras, 9.85) && close(s1.inv_ayam, 4.9) && close(s1.inv_bumbu, 2.98) && close(s1.inv_sayur, 3.95),
      'stok terpotong tepat per resep (10−0,15 / 5−0,1 / 3−0,02 / 4−0,05): ' + JSON.stringify(s1));
    check(R.prod1 && R.prod1.auto === true && close(R.prod1.calc, 49) && close(R.prod1.sold, 1),
      'stok produk BER-RESEP dihitung otomatis dari bahan: 50→49 porsi saat terjual 1: ' + JSON.stringify(R.prod1));
    check(R.o1 && close(R.o1.cogs, 7900) && close(R.o1.dcogs, 7900) && R.o1.bomApplied === true,
      'pesanan 1 punya snapshot COGS 7.900 (order + baris): ' + JSON.stringify(R.o1));
    const bl = (R.o1 && R.o1.bomLines) || [];
    const blm = {}; bl.forEach(x => blm[x.invId] = x.qty);
    check(bl.length === 4 && close(blm.inv_beras, 0.15) && close(blm.inv_ayam, 0.1) &&
      close(blm.inv_bumbu, 0.02) && close(blm.inv_sayur, 0.05),
      'snapshot bomLines = jumlah yang benar-benar terpotong: ' + JSON.stringify(bl));
    const lg1 = R.log1 || [];
    const lgb = lg1.filter(x => String(x.invId) === 'inv_bumbu')[0];
    check(lg1.length === 4 && lg1.every(x => Number(x.qty) < 0),
      '4 baris log "Pemakaian resep" bernilai minus: ' + JSON.stringify(lg1));
    check(lgb && close(lgb.qty, -0.02) && close(lgb.cost, 20000),
      'log bumbu: −0,02 dengan harga beli lama 20.000: ' + JSON.stringify(lgb));

    /* ---------- harga beli naik: HPP baru untuk transaksi baru ---------- */
    check(R.costRaw === '20000' && close(R.bumbuCost, 25000),
      'harga beli bumbu diubah 20.000 → 25.000 (form lama: ' + R.costRaw + ', tersimpan: ' + R.bumbuCost + ')');
    check(R.row1 && R.row1.hpp === 'Rp 8.000' && String(R.row1.laba).indexOf('Rp 17.000') >= 0,
      'HPP resep ikut terbarui: 7.900 → 8.000, laba 17.000: ' + JSON.stringify(R.row1));
    check(close(R.batch1, 8000), 'biaya batch baru = 8.000: ' + R.batch1);
    check(close(R.o1cogsAfterPrice, 7900),
      'harga beli berubah TIDAK mengubah COGS transaksi lama (tetap 7.900): ' + R.o1cogsAfterPrice);
    check(R.stat1 === 'Rp 7.900',
      'laporan HPP terjual memakai snapshot transaksi, bukan resep aktif: ' + R.stat1);
    const rr1 = R.rowRep1 || {};
    check(rr1.terjual === '1' && rr1.hppTerjual === 'Rp 7.900' && rr1.labaPer === 'Rp 17.100',
      'baris laporan: terjual 1 · HPP terjual 7.900 · laba 17.100: ' + JSON.stringify(rr1));

    /* ---------- penjualan 2 (harga baru) ---------- */
    check(R.paid2 === true, 'pembayaran kedua berhasil');
    const s2 = R.stocks2 || {};
    check(close(s2.inv_beras, 9.7) && close(s2.inv_ayam, 4.8) && close(s2.inv_bumbu, 2.96) && close(s2.inv_sayur, 3.9),
      'stok setelah penjualan kedua: ' + JSON.stringify(s2));
    check(R.prod2 && R.prod2.auto === true && close(R.prod2.calc, 48) && close(R.prod2.sold, 2),
      'stok otomatis terhitung ulang: 49→48 porsi saat terjual 2: ' + JSON.stringify(R.prod2));
    check(R.o2 && close(R.o2.cogs, 8000) && close(R.o2.dcogs, 8000),
      'pesanan 2 memakai harga beli baru: COGS 8.000: ' + JSON.stringify(R.o2));

    /* ---------- ubah resep: riwayat tercatat, transaksi lama utuh ---------- */
    check(/Resep tersimpan/.test(String(R.saveToast)), 'toast simpan resep: ' + R.saveToast);
    check(close(R.bumbuQty, 0.03), 'takaran bumbu tersimpan 0,03 (desimal koma): ' + R.bumbuQty);
    check(R.logNew && R.logNew.note === 'Mengubah komposisi resep' && close(R.logNew.bumbuQty, 0.03),
      'riwayat resep mencatat perubahan komposisi: ' + JSON.stringify(R.logNew));
    check(R.logPanelHas === true, 'panel Riwayat perubahan resep menampilkan catatan baru');
    const ca = R.cogsAfterRecipe || {};
    check(close(ca[R.o1id], 7900) && R.o2 && close(ca[R.o2.id], 8000),
      'perubahan resep TIDAK mengubah COGS transaksi lama: ' + JSON.stringify(ca));
    check(R.row2 && R.row2.hpp === 'Rp 8.250',
      'HPP resep aktif terbaru = 8.250 (transaksi lama tetap 7.900/8.000): ' + JSON.stringify(R.row2));
    check(R.stat2 === 'Rp 15.900',
      'HPP terjual periode = 7.900 + 8.000 = 15.900 (snapshot): ' + R.stat2);
    const rr2 = R.rowRep2 || {};
    check(rr2.terjual === '2' && rr2.hppTerjual === 'Rp 15.900' && rr2.labaPer === 'Rp 34.100',
      'baris laporan: terjual 2 · HPP terjual 15.900 · laba 34.100: ' + JSON.stringify(rr2));

    /* ---------- pembatalan: kembali tepat, tanpa pemotongan ganda ---------- */
    check(/dibatalkan/.test(String(R.cancelToast)) && /dikembalikan/.test(String(R.cancelToast)),
      'toast pembatalan menyebut stok dikembalikan: ' + R.cancelToast);
    const s3 = R.stocks3 || {};
    check(close(s3.inv_beras, 9.85) && close(s3.inv_ayam, 4.9) && close(s3.inv_bumbu, 2.98) && close(s3.inv_sayur, 3.95),
      'stok kembali tepat ke angka sebelum pesanan 1 dipotong: ' + JSON.stringify(s3));
    check(R.prod3 && R.prod3.auto === true && close(R.prod3.calc, 49) && close(R.prod3.sold, 1),
      'stok otomatis ikut kembali setelah pembatalan: 48→49 porsi & terjual 2→1: ' + JSON.stringify(R.prod3));
    check(R.o1AfterCancel && R.o1AfterCancel.cls === 'cancelled' && R.o1AfterCancel.restocked === true &&
      close(R.o1AfterCancel.cogs, 7900),
      'pesanan 1 dibatalkan, restocked, COGS tetap 7.900: ' + JSON.stringify(R.o1AfterCancel));
    const rl = R.restockLog || [];
    const rlm = {}; rl.forEach(x => rlm[x.invId] = x.qty);
    check(rl.length === 4 && close(rlm.inv_beras, 0.15) && close(rlm.inv_ayam, 0.1) &&
      close(rlm.inv_bumbu, 0.02) && close(rlm.inv_sayur, 0.05),
      '4 baris log restock mengembalikan angka yang sama: ' + JSON.stringify(rl));
    check(R.guard && R.guard.found === true && R.guard.ret === false,
      'restock ganda DITOLAK guard restocked: ' + JSON.stringify(R.guard) + (R.guardErr ? ' ERR ' + R.guardErr : ''));
    const sg = R.stocksAfterGuard || {};
    check(close(sg.inv_beras, s3.inv_beras) && close(sg.inv_ayam, s3.inv_ayam) &&
      close(sg.inv_bumbu, s3.inv_bumbu) && close(sg.inv_sayur, s3.inv_sayur),
      'stok tidak berubah setelah percobaan restock kedua: ' + JSON.stringify(sg));
    check(R.stat3 === 'Rp 8.000',
      'laporan setelah pembatalan = HPP transaksi tersisa 8.000: ' + R.stat3);
    const rr3 = R.rowRep3 || {};
    check(rr3.terjual === '1' && rr3.hppTerjual === 'Rp 8.000' && rr3.labaPer === 'Rp 17.000',
      'baris laporan setelah batal: terjual 1 · HPP 8.000 · laba 17.000: ' + JSON.stringify(rr3));

    /* ---------- resep multi-porsi (yield): 1 porsi = 1/4 batch ---------- */
    if (R.batchTest) {
      const bt = R.batchTest;
      check(close(bt.before, 4.9) && close(bt.after, 4.7),
        'yield 4: jual 1 porsi memotong 0,8/4 = 0,2 kg ayam (4,9 → 4,7): ' + JSON.stringify({ before: bt.before, after: bt.after }));
      check(bt.ret === true && close(bt.cogs, 9600),
        'COGS resep multi-porsi = 0,2 × 48.000 = 9.600: ' + JSON.stringify({ ret: bt.ret, cogs: bt.cogs }));
      check(bt.prod && bt.prod.auto === true && close(bt.prod.calc, Number(bt.calcBefore) - 1) && close(bt.prod.sold, 1),
        'stok Rendang ikut terhitung otomatis: ' + bt.calcBefore + '→' + bt.calc + ' porsi & terjual 1: ' + JSON.stringify(bt.prod));
    } else bad('hasil uji resep multi-porsi tidak ada');

    /* ---------- sub-resep (yield induk & sub diperhitungkan) ---------- */
    if (R.subTest) {
      const st = R.subTest;
      check(close(st.bumbuBefore, 2.98) && close(st.bumbuAfter, 2.96),
        'sub-resep yield 4: 2 porsi sambal = 0,04×2/4 = 0,02 kg bumbu: ' + JSON.stringify({ before: st.bumbuBefore, after: st.bumbuAfter }));
      check(close(st.berasBefore, 9.85) && close(st.berasAfter, 9.75),
        'bahan induk tetap per porsi: beras −0,1: ' + JSON.stringify({ before: st.berasBefore, after: st.berasAfter }));
      check(st.ret === true && close(st.cogs, 1900),
        'COGS paket = 0,02×25.000 + 0,1×14.000 = 1.900: ' + JSON.stringify({ ret: st.ret, cogs: st.cogs }));
    } else bad('hasil uji sub-resep tidak ada');

    /* ---------- bahan khusus varian ---------- */
    if (R.varTest) {
      const vp = R.varTest.Pedas || {};
      check(close(vp.before.ayam, 4.7) && close(vp.ayam, 4.6) && close(vp.before.bumbu, 2.96) && close(vp.bumbu, 2.94) &&
        close(vp.sayur, vp.before.sayur),
        'varian Pedas: ayam −0,1 & bumbu −0,02, sayur tak tersentuh: ' + JSON.stringify(vp));
      check(vp.ret === true && close(vp.cogs, 5300),
        'COGS Pedas = 0,1×48.000 + 0,02×25.000 = 5.300: ' + JSON.stringify({ ret: vp.ret, cogs: vp.cogs }));
      const vo = R.varTest.Original || {};
      check(close(vo.before.ayam, 4.6) && close(vo.ayam, 4.5) && close(vo.sayur, 3.92) && close(vo.bumbu, vo.before.bumbu),
        'varian Original: ayam −0,1 & sayur −0,03, bumbu tak tersentuh: ' + JSON.stringify(vo));
      check(vo.ret === true && close(vo.cogs, 5160),
        'COGS Original = 0,1×48.000 + 0,03×12.000 = 5.160: ' + JSON.stringify({ ret: vo.ret, cogs: vo.cogs }));
    } else bad('hasil uji varian tidak ada');

    /* ---------- perubahan yield tercatat, transaksi lama tetap ---------- */
    check(/Resep tersimpan/.test(String(R.yieldToast)), 'toast simpan yield: ' + R.yieldToast);
    check(close(R.finalYield, 2), 'yield resep tersimpan 2 porsi per batch: ' + R.finalYield);
    check(R.logYield && R.logYield.note === 'Mengubah jumlah porsi per batch' && close(R.logYield.yield, 2),
      'perubahan yield TERCATAT di riwayat (dulu tidak): ' + JSON.stringify(R.logYield));
    check(R.row3 && R.row3.hpp === 'Rp 4.125' && String(R.row3.laba).indexOf('Rp 20.875') >= 0,
      'HPP per porsi memakai yield baru: 8.250/2 = 4.125, laba 20.875: ' + JSON.stringify(R.row3));
    const cf = R.cogsFinal || {};
    check(close(cf[R.o1id], 7900) && R.o2 && close(cf[R.o2.id], 8000),
      'COGS transaksi lama tetap 7.900/8.000 setelah semua perubahan: ' + JSON.stringify(cf));
  }
}

console.log(failed ? '== GAGAL: ' + failed + ' pemeriksaan ==' : '== SEMUA LULUS ==');
process.exit(failed ? 1 : 0);
