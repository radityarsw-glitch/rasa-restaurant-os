/* Uji dua perbaikan Resep/BOM (API + Chrome headless) terhadap wrangler dev :8790
   1. Input cepat di modal "Buat resep" — banyak bahan + takaran sekaligus,
      satu baris per bahan ("Ayam Uji 100 g"), satuan dikonversi ke satuan
      bahan, baris gagal tetap tertulis di kotak (tidak hilang diam-diam).
   2. BOM ↔ Dapur: tiket pada kolom "Sedang disiapkan" memuat takaran bahan
      per menu (dengan konversi satuan), tiket lain di kolom lain TIDAK. */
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
const applied = r => r.data && Array.isArray(r.data.applied) && r.data.applied.length > 0;
const invalidOf = r => ((r.data && r.data.invalid) || []).map(x => x.key + ': ' + x.reason).join('; ');

console.log('== uji input cepat resep + BOM di dapur ==');
const health = await call('GET', '/api/health');
check(health.status === 200 && health.data && health.data.ok, 'server dev hidup');

const stamp = Date.now();
const owner = await login(`owner.kds${stamp}@rasa.local`, 'register', { name: 'Owner KDS', resto: 'Resto KDS' });
const otok = owner.token;
ok('owner login');

const INV = [
  { id: 'inv_beras', name: 'Beras Uji', cat: 'Bahan utama', unit: 'kg', stock: 10, min: 2, cost: 14000 },
  { id: 'inv_ayam', name: 'Ayam Uji', cat: 'Protein', unit: 'kg', stock: 5, min: 1, cost: 48000 },
  { id: 'inv_bumbu', name: 'Bumbu Uji', cat: 'Bumbu', unit: 'kg', stock: 3, min: 0.5, cost: 20000 },
  { id: 'inv_sayur', name: 'Sayur Uji', cat: 'Bahan dasar', unit: 'kg', stock: 4, min: 1, cost: 12000 }
];
const mk = (id, name, price, stock) =>
  ({ id, name, price, cat: 'Makanan', type: 'Makanan', sold: 0, stock, variants: [], image: '', available: true });
const PRD = [
  mk('prod_qsr', 'Nasi Cepat Uji', 25000, 50),
  mk('prod_kds2', 'Menu Tanpa Resep Uji', 15000, 20)
];

let r = await put({ inventory: INV }, ['inventory'], otok);
check(applied(r), 'data awal 4 bahan diterima' + (invalidOf(r) ? ' INVALID: ' + invalidOf(r) : ''));
r = await put({ products: PRD }, ['products'], otok);
check(applied(r), '2 produk uji diterima (satu tanpa resep)' + (invalidOf(r) ? ' INVALID: ' + invalidOf(r) : ''));
/* keduanya sengaja TANPA resep — resep Nasi Cepat dibuat lewat input cepat */
r = await put({ recipes: [] }, ['recipes'], otok);
check(applied(r) || (r.data && r.data.unchanged), 'awalnya belum ada resep');

/* ---------- Chrome headless ---------- */
console.log('-- alur Chrome: input cepat resep + takaran di dapur --');
const TOKEN = otok;
const page = `<!doctype html><html lang="id"><meta charset="utf-8"><title>uji bom-kds</title>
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
function readStore(){try{return JSON.parse(f.contentWindow.localStorage.getItem('restaurant-os:v1'))}catch(e){return null}}
function recOf(s,pid){var a=(s&&s.recipes)||[];for(var i=0;i<a.length;i++){if(String(a[i].productId)===pid)return a[i]}return null}
/* kolom kitchen berdasarkan judul h3 */
function kcol(d,title){
  var cs=all(d,'.kitchen-column');
  for(var i=0;i<cs.length;i++){var h=q(cs[i],'h3');if(h&&(h.textContent||'').indexOf(title)>=0)return cs[i]}
  return null}
function kticket(col,id){
  if(!col)return null;
  var ts=all(col,'.ticket');
  for(var i=0;i<ts.length;i++){if((ts[i].textContent||'').indexOf(id)>=0)return ts[i]}
  return null}
var iv=setInterval(function(){
  n++;
  if(n>1700){ done({error:'timeout di step '+step,step:step,R:R,n:n,toast:toast(document)}); return }
  var d=null; try{d=f.contentDocument}catch(e){}
  if(!d){ if(n>500) done({error:'iframe tidak bisa dibuka',n:n}); return }

  /* 0 — halaman resep: buka "Buat resep" untuk produk tanpa resep */
  if(step===0){
    if(txt(d,'.page-heading h1').indexOf('Resep')<0){ if(n>400){done({error:'halaman Resep tidak tampil',n:n});} return }
    var btn=q(d,'[data-action="recipe-edit:prod_qsr"]');
    if(!btn){ if(n>700){done({error:'tombol "Buat resep" tidak ada',n:n});} return }
    R.btnText=(btn.textContent||'').trim();
    btn.click(); step=1; return;
  }

  /* 1 — isi input cepat 6 baris (4 valid, 2 salah) lalu klik Tambahkan semua */
  if(step===1){
    if(!q(d,'#bomQuick')){ if(n>900){done({error:'modal resep tidak terbuka / kotak input cepat tidak ada',n:n,toast:toast(d)});} return }
    if(!setVal(q(d,'#bomQuick'),
      'Beras Uji 0,15\\nAyam Uji 100 g\\nBumbu Uji 25 g\\nSayur Uji 0,05\\nBahan Hilang Total 3\\ntanpa angka')){
      done({error:'gagal mengisi kotak input cepat',R:R}); return }
    if(!click(d,'[data-action="recipe-quick"]')){ done({error:'tombol "Tambahkan semua baris" tidak ada',R:R}); return }
    R.quickMsg=(q(d,'#bomQuickMsg')?q(d,'#bomQuickMsg').textContent:'').trim();
    R.quickRest=q(d,'#bomQuick')?q(d,'#bomQuick').value:'';
    R.quickToast=toast(d);
    R.rows=all(d,'[data-bom-qty]').map(function(el){return el.value});
    R.rowNames=all(d,'.bom-row').map(function(el){var b=q(el,'b');return b?(b.textContent||'').trim():''});
    R.simHpp=''; /* takaran tersimpan langsung terlihat di baris modal */
    if(!click(d,'.modal [data-action="recipe-save"]')){ done({error:'tombol Simpan resep tidak ada',R:R}); return }
    step=2; return;
  }

  /* 2 — resep tersimpan → ke POS, jual dua produk */
  if(step===2){
    if(q(d,'#bomQuick')){ if(n>1100){R.saveToast=toast(d);done({error:'modal tidak tertutup setelah simpan',R:R});} return }
    R.saveToast=toast(d);
    var s1=readStore();
    var rec=recOf(s1,'prod_qsr');
    R.rec=rec?{n:(rec.items||[]).length,items:(rec.items||[]).map(function(it){return {invId:it.invId,qty:it.qty}})}:null;
    var lg=((s1&&s1.recipeLog)||[]).filter(function(x){return String(x.productId)==='prod_qsr'});
    R.log=lg.length?{note:lg[lg.length-1].note}:null;
    if(!rec||rec.items.length!==4){ done({error:'resep hasil input cepat tidak tersimpan 4 baris',R:R}); return }
    if(!gotoPage(d,'menu')){ done({error:'navigasi Menu gagal',R:R}); return }
    step=3; return;
  }

  if(step===3){
    if(txt(d,'.page-heading h1').indexOf('Menu')<0){ if(n>1300){done({error:'halaman Menu tidak tampil',n:n});} return }
    if(!click(d,'[data-action="cart-add:prod_qsr"]')){ done({error:'tambah Nasi Cepat Uji gagal',R:R}); return }
    if(!click(d,'[data-action="cart-add:prod_kds2"]')){ done({error:'tambah Menu Tanpa Resep gagal',R:R}); return }
    if(!click(d,'[data-action="checkout"]')){ done({error:'checkout tidak muncul',R:R,toast:toast(d)}); return }
    step=4; return;
  }

  if(step===4){
    if(!q(d,'#coPayBtn')){ if(n>1500){done({error:'modal pembayaran tidak terbuka',R:R,toast:toast(d)});} return }
    click(d,'#coPayBtn'); step=5; return;
  }

  if(step===5){
    if(!q(d,'.modal-success')){ if(n>2300){done({error:'pembayaran gagal',R:R,toast:toast(d)});} return }
    var s2=readStore();
    var os=((s2&&s2.orders)||[]).filter(function(o){return (o.detail||[]).some(function(x){return String(x.pid)==='prod_qsr'})});
    if(!os.length){ done({error:'pesanan uji tidak ditemukan di store',R:R}); return }
    R.oid=String(os[0].id);
    R.cls0=os[0].cls;
    if(!gotoPage(d,'kitchen')){ done({error:'navigasi Kitchen gagal',R:R}); return }
    step=6; return;
  }

  /* 6 — kolom "Baru masuk": TIDAK boleh ada takaran */
  if(step===6){
    if(txt(d,'.page-heading h1').indexOf('Kitchen')<0){ if(n>2600){done({error:'halaman Kitchen tidak tampil',n:n});} return }
    var cNew=kcol(d,'Baru masuk');
    if(!cNew){ if(n>2900){done({error:'kolom "Baru masuk" tidak ada',R:R});} return }
    var tNew=kticket(cNew,R.oid);
    if(!tNew){ if(n>3200){done({error:'tiket '+R.oid+' tidak ada di "Baru masuk"',R:R});} return }
    R.bomInNew=tNew.querySelectorAll('.ticket-bom').length;
    var sb=q(tNew,'[data-action="start-prep:'+R.oid+'"]');
    if(!sb){ done({error:'tombol Mulai menyiapkan tidak ada',R:R}); return }
    sb.click(); step=7; return;
  }

  /* 7 — kolom "Sedang disiapkan": takaran per menu tampil */
  if(step===7){
    var cPrep=kcol(d,'Sedang disiapkan');
    if(!cPrep){ if(n>3500){done({error:'kolom "Sedang disiapkan" tidak ada',R:R});} return }
    var tPrep=kticket(cPrep,R.oid);
    if(!tPrep){ if(n>3800){done({error:'tiket '+R.oid+' belum pindah ke "Sedang disiapkan"',n:n,R:R});} return }
    R.prepBom=all(tPrep,'.ticket-bom');
    R.prepText=(tPrep.textContent||'').replace(/\\s+/g,' ');
    /* jumlah bahan pada kolom lain — pastikan tidak ikut tampil */
    var cNew2=kcol(d,'Baru masuk');
    var tNew2=cNew2?kticket(cNew2,R.oid):null;
    R.goneFromNew=!tNew2;   /* tiket sudah tidak di kolom itu = pindah */
    R.bomInNewAfter=tNew2?tNew2.querySelectorAll('.ticket-bom').length:0;
    done(R); return;
  }
if(n%20===0){try{document.getElementById('out').textContent='PROGRESS step='+step+' n='+n}catch(e){}}
},200);
</script>`;

const file = join(process.cwd(), 'test-uji-bom-kds.html');
writeFileSync(file, page, 'utf8');
const prof = mkdtempSync(join(tmpdir(), 'kds-'));
let dom = '';
try {
  dom = execFileSync(chrome, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-sandbox',
    '--user-data-dir=' + prof, '--virtual-time-budget=300000', '--dump-dom', base + '/test-uji-bom-kds.html'
  ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 300000 });
} catch (e) {
  console.log('Chrome gagal: ' + String(e.message).slice(0, 400));
}
try { rmSync(file, { force: true }) } catch (e) {}
try { rmSync(prof, { recursive: true, force: true }) } catch (e) {}

const m = /RESULT:([\s\S]*?)<\/pre>/.exec(dom);
/* unescape hasil serialisasi DOM: < > & (amp paling akhir) */
const AMP = String.fromCharCode(38), LT = String.fromCharCode(60), GT = String.fromCharCode(62);
const unesc = s => String(s || '')
  .split(AMP + 'lt;').join(LT)
  .split(AMP + 'gt;').join(GT)
  .split(AMP + 'quot;').join(String.fromCharCode(34))
  .split(AMP + '#39;').join(String.fromCharCode(39))
  .split(AMP + AMP).join(AMP);
if (!m) {
  bad('tidak ada hasil dari halaman uji (DOM ' + dom.length + ' char)');
  try { writeFileSync(join(process.cwd(), 'test-uji-bom-kds.dom.html'), dom, 'utf8'); console.log('  DOM disimpan ke test-uji-bom-kds.dom.html'); } catch (e) {}
  console.log('HEAD: ' + dom.slice(0, 300));
  console.log('TAIL: ' + dom.slice(-900));
}
else {
  let R = null;
  try { R = JSON.parse(unesc(m[1]).trim()) } catch (e) { bad('hasil bukan JSON: ' + unesc(m[1]).slice(0, 800)) }
  if (R) {
    if (R.error) bad('error alur: ' + R.error + (R.step != null ? ' (step ' + R.step + ')' : '') + ' | ' + JSON.stringify(R.R || {}).slice(0, 3000));

    /* ---------- 1. input cepat ---------- */
    check(R.btnText === 'Buat resep →', 'baris tanpa resep menampilkan "Buat resep →": ' + R.btnText);
    const rows = R.rows || [];
    check(rows.length === 4, '4 baris bahan terbentuk dari 4 baris valid: ' + JSON.stringify(rows));
    check(rows[0] === '0,15' && rows[1] === '0,1' && rows[2] === '0,025' && rows[3] === '0,05',
      'takaran persis: beras 0,15 · ayam 100 g→0,1 · bumbu 25 g→0,025 · sayur 0,05: ' + JSON.stringify(rows));
    const rn = R.rowNames || [];
    check(rn.length === 4 && rn[0] === 'Beras Uji' && rn[1] === 'Ayam Uji' && rn[2] === 'Bumbu Uji' && rn[3] === 'Sayur Uji',
      'baris modal memuat nama bahan yang benar (langsung terlihat): ' + JSON.stringify(rn));
    check(/Bahan Hilang Total 3/.test(String(R.quickRest)) && /tanpa angka/.test(String(R.quickRest)),
      '2 baris gagal TETAP tertulis di kotak agar bisa diperbaiki: ' + JSON.stringify(R.quickRest));
    check(/tidak ada di Persediaan/.test(String(R.quickMsg)) && /2 baris ditolak/.test(String(R.quickMsg)),
      'pesan menjelaskan berapa baris yang ditolak: ' + R.quickMsg);
    check(/4 bahan ditambah/.test(String(R.quickToast)),
      'toast ringkasan input cepat: ' + R.quickToast);
    check(/Resep tersimpan/.test(String(R.saveToast)), 'resep tersimpan: ' + R.saveToast);
    const rec = R.rec || {};
    const rmap = {}; (rec.items || []).forEach(x => rmap[x.invId] = x.qty);
    check(rec.n === 4 && close(rmap.inv_beras, 0.15) && close(rmap.inv_ayam, 0.1) &&
      close(rmap.inv_bumbu, 0.025) && close(rmap.inv_sayur, 0.05),
      'resep tersimpan dengan angka tersinkron dari input cepat: ' + JSON.stringify(R.rec));
    check(R.log && R.log.note === 'Membuat resep baru', 'riwayat resep mencatat pembuatan: ' + JSON.stringify(R.log));

    /* ---------- 2. BOM di dapur ---------- */
    check(R.oid && R.cls0 === 'paid', 'pesanan dibayar & masuk antrean: ' + R.oid + ' (' + R.cls0 + ')');
    check(R.bomInNew === 0,
      'kolom "Baru masuk" BELUM menampilkan takaran (sesuai permintaan): baris .ticket-bom = ' + R.bomInNew);
    const boms = R.prepBom || [];
    check(boms.length >= 1, 'tiket "Sedang disiapkan" memuat daftar takaran: ' + boms.length + ' blok');
    const pt = String(R.prepText || '');
    check(pt.indexOf('0,15 kg ≈ 150 g · Beras Uji') >= 0,
      'takaran beras tampil dengan konversi satuan: ' + pt.slice(0, 400));
    check(pt.indexOf('0,1 kg ≈ 100 g · Ayam Uji') >= 0, 'takaran ayam tampil (100 g → 0,1 kg): ' + pt.slice(0, 400));
    check(pt.indexOf('0,025 kg ≈ 25 g · Bumbu Uji') >= 0, 'takaran bumbu tampil (25 g → 0,025 kg)');
    check(pt.indexOf('0,05 kg ≈ 50 g · Sayur Uji') >= 0, 'takaran sayur tampil (50 g → 0,05 kg)');
    check(pt.indexOf('takaran resep belum diisi') >= 0,
      'produk tanpa resep ditandai "takaran resep belum diisi" di tiket yang sama');
    check(R.goneFromNew === true && R.bomInNewAfter === 0,
      'tiket sudah pindah kolom — takaran tidak tampil dua kali di "Baru masuk": pindah=' + R.goneFromNew + ' baris=' + R.bomInNewAfter);
  }
}

console.log(failed ? '== GAGAL: ' + failed + ' pemeriksaan ==' : '== SEMUA LULUS ==');
process.exit(failed ? 1 : 0);
