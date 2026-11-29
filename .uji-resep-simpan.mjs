/* Uji "Simpan resep" tidak pernah hilang diam-diam (Chrome headless).
   Dulu: mengetik di kotak input cepat lalu langsung Simpan → modal tertutup
   tanpa menyimpan, baris tetap "Belum ada resep".
   Skenario:
   A. ketik di input cepat → langsung Simpan (tanpa tombol Tambah) → resep
      TERSIMPAN + riwayat "Membuat resep baru" + baris tabel berubah.
   B. resep BARU tanpa bahan sama sekali → Simpan DITOLAK dengan pesan,
      modal tetap terbuka (dulu tertutup diam-diam).
   C1. campuran baris valid + baris ditolak → yang VALID tersimpan, toast
      menyebut baris yang tidak ikut (tidak hilang diam-diam).
   C2. SEMUA baris ditolak → tidak ada yang bisa disimpan → modal tetap
      terbuka dengan pesan; setelah diperbaiki → tersimpan.
   D. resep ada, semua baris dihapus → Simpan = menghapus resep (jalur sah,
      tetap tercatat "Menghapus resep"). */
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

console.log('== uji simpan resep tidak hilang diam-diam ==');
const health = await call('GET', '/api/health');
check(health.status === 200 && health.data && health.data.ok, 'server dev hidup');

const stamp = Date.now();
const owner = await login(`owner.save${stamp}@rasa.local`, 'register', { name: 'Owner Simpan', resto: 'Resto Simpan' });
const otok = owner.token;
ok('owner login');

const INV = [
  { id: 'inv_beras', name: 'Beras Uji', cat: 'Bahan utama', unit: 'kg', stock: 10, min: 2, cost: 14000 },
  { id: 'inv_ayam', name: 'Ayam Uji', cat: 'Protein', unit: 'kg', stock: 5, min: 1, cost: 48000 }
];
const mk = (id, name) =>
  ({ id, name, price: 25000, cat: 'Makanan', type: 'Makanan', sold: 0, stock: 10, variants: [], image: '', available: true });
const PRD = [mk('prod_a', 'Simpan A Uji'), mk('prod_b', 'Simpan B Uji'), mk('prod_c', 'Simpan C Uji'), mk('prod_d', 'Simpan D Uji')];
const RC_C = [{ id: 'rc_c', productId: 'prod_c', items: [{ invId: 'inv_beras', qty: 0.1 }] }];

let r = await put({ inventory: INV }, ['inventory'], otok);
check(applied(r), '2 bahan diterima' + (invalidOf(r) ? ' INVALID: ' + invalidOf(r) : ''));
r = await put({ products: PRD }, ['products'], otok);
check(applied(r), '4 produk diterima' + (invalidOf(r) ? ' INVALID: ' + invalidOf(r) : ''));
r = await put({ recipes: RC_C }, ['recipes'], otok);
check(applied(r), 'resep awal prod_c (untuk uji hapus) diterima' + (invalidOf(r) ? ' INVALID: ' + invalidOf(r) : ''));

console.log('-- alur Chrome: simpan resep --');
const TOKEN = otok;
const page = `<!doctype html><html lang="id"><meta charset="utf-8"><title>uji simpan resep</title>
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
function toast(d){var t=q(d,'#toast');return t?(t.textContent||'').trim():''}
function click(d,sel){var e=q(d,sel);if(!e)return false;e.click();return true}
function setVal(el,v){if(!el)return false;el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return true}
function readStore(){try{return JSON.parse(f.contentWindow.localStorage.getItem('restaurant-os:v1'))}catch(e){return null}}
function recOf(pid){var s=readStore();var a=(s&&s.recipes)||[];for(var i=0;i<a.length;i++){if(String(a[i].productId)===pid)return a[i]}return null}
function logNotes(pid){var s=readStore();return ((s&&s.recipeLog)||[]).filter(function(x){return String(x.productId)===pid}).map(function(x){return x.note})}
function rowText(d,name){
  var rows=all(d,'tbody tr');
  for(var i=0;i<rows.length;i++){if((rows[i].textContent||'').indexOf(name)>=0)return (rows[i].textContent||'').replace(/\\s+/g,' ').trim()}
  return ''}
var iv=setInterval(function(){
  n++;
  if(n>1500){done({error:'timeout di step '+step,step:step,R:R,n:n,toast:toast(document)});return}
  var d=null;try{d=f.contentDocument}catch(e){}
  if(!d)return;

  /* A — ketik di input cepat, langsung Simpan (tanpa "Tambahkan semua baris") */
  if(step===0){
    if(!click(d,'[data-action="recipe-edit:prod_a"]')){if(n>400){done({error:'tombol Buat resep prod_a tidak ada',n:n});}return}
    step=1;return;
  }
  if(step===1){
    if(!q(d,'#bomQuick')){if(n>500){done({error:'modal prod_a tidak terbuka',n:n,toast:toast(d)});}return}
    if(!setVal(q(d,'#bomQuick'),'Beras Uji 0,15\\nAyam Uji 0,1')){done({error:'isi kotak input cepat gagal',R:R});return}
    if(!click(d,'.modal [data-action="recipe-save"]')){done({error:'tombol Simpan tidak ada',R:R});return}
    step=2;return;
  }
  if(step===2){
    if(q(d,'#bomQuick')){if(n>700){R.tA=toast(d);done({error:'modal masih terbuka setelah Simpan (A)',R:R});}return}
    R.toastA=toast(d);
    var ra=recOf('prod_a');
    R.recA=ra?{n:(ra.items||[]).length,items:(ra.items||[]).map(function(x){return {invId:x.invId,qty:x.qty}})}:null;
    R.logA=logNotes('prod_a');
    R.rowA=rowText(d,'Simpan A Uji');
    if(!click(d,'[data-action="recipe-edit:prod_d"]')){done({error:'buka modal prod_d gagal',R:R});return}
    step=3;return;
  }

  /* B — resep baru tanpa bahan: Simpan harus ditahan, modal tetap terbuka */
  if(step===3){
    if(!q(d,'#bomQuick')){if(n>800){done({error:'modal prod_d tidak terbuka',R:R});}return}
    if(!click(d,'.modal [data-action="recipe-save"]')){done({error:'tombol Simpan (B) tidak ada',R:R});return}
    step=4;return;
  }
  if(step===4){
    if(!q(d,'#bomQuick')){R.toastB=toast(d);done({error:'modal TERTUTUP diam-diam tanpa bahan (B) — bug lama masih ada',R:R});return}
    R.toastB=toast(d);
    R.recD_B=recOf('prod_d');          /* dipisah dari R.recD (nilai C2) */
    R.rowD=rowText(d,'Simpan D Uji');
    if(!click(d,'.modal [data-action="close-modal"]')){done({error:'tutup modal (B) gagal',R:R});return}
    step=5;return;
  }

  /* C1 — campuran valid + ditolak: yang valid harus tersimpan */
  if(step===5){
    if(q(d,'#bomQuick')){if(n>900){R.toastB2=toast(d);done({error:'modal (B) tidak tertutup',R:R});}return}
    if(!click(d,'[data-action="recipe-edit:prod_b"]')){done({error:'buka modal prod_b gagal',R:R});return}
    step=6;return;
  }
  if(step===6){
    if(!q(d,'#bomQuick')){if(n>1000){done({error:'modal prod_b tidak terbuka',R:R});}return}
    if(!setVal(q(d,'#bomQuick'),'Beras Uji 0,2\\nTak Ada 5')){done({error:'isi kotak (C1) gagal',R:R});return}
    if(!click(d,'.modal [data-action="recipe-save"]')){done({error:'tombol Simpan (C1) tidak ada',R:R});return}
    step=7;return;
  }
  if(step===7){
    if(q(d,'#bomQuick')){if(n>1100){R.toastC1=toast(d);done({error:'modal tidak tertutup walau ada bahan valid (C1)',R:R});}return}
    R.toastC1=toast(d);
    var rb=recOf('prod_b');
    R.recB=rb?{n:(rb.items||[]).length,items:(rb.items||[]).map(function(x){return {invId:x.invId,qty:x.qty}})}:null;
    R.logB=logNotes('prod_b');
    if(!click(d,'[data-action="recipe-edit:prod_d"]')){done({error:'buka modal prod_d (C2) gagal',R:R});return}
    step=8;return;
  }

  /* C2 — SEMUA baris ditolak: modal & baris tetap ada, tidak ada yang tersimpan */
  if(step===8){
    if(!q(d,'#bomQuick')){if(n>1200){done({error:'modal prod_d tidak terbuka',R:R});}return}
    if(!setVal(q(d,'#bomQuick'),'Tak Ada 5')){done({error:'isi kotak (C2) gagal',R:R});return}
    if(!click(d,'.modal [data-action="recipe-save"]')){done({error:'tombol Simpan (C2) tidak ada',R:R});return}
    step=9;return;
  }
  if(step===9){
    if(!q(d,'#bomQuick')){R.toastC2=toast(d);done({error:'modal TERTUTUP padahal tidak ada bahan masuk (C2)',R:R});return}
    R.toastC2=toast(d);
    R.restC2=q(d,'#bomQuick')?q(d,'#bomQuick').value:'';
    R.recD2=recOf('prod_d');
    /* perbaiki barisnya → Simpan lagi harus berhasil */
    if(!setVal(q(d,'#bomQuick'),'Beras Uji 0,3')){done({error:'perbaiki kotak (C2) gagal',R:R});return}
    if(!click(d,'.modal [data-action="recipe-save"]')){done({error:'tombol Simpan (C2b) tidak ada',R:R});return}
    step=10;return;
  }
  if(step===10){
    if(q(d,'#bomQuick')){if(n>1300){R.toastC3=toast(d);done({error:'modal masih terbuka setelah baris diperbaiki (C2)',R:R});}return}
    R.toastC3=toast(d);
    var rd=recOf('prod_d');
    R.recD=rd?{n:(rd.items||[]).length,items:(rd.items||[]).map(function(x){return {invId:x.invId,qty:x.qty}})}:null;
    if(!click(d,'[data-action="recipe-edit:prod_c"]')){done({error:'buka modal prod_c gagal',R:R});return}
    step=11;return;
  }

  /* D — resep ada, semua baris dihapus → Simpan = hapus resep (jalur sah) */
  if(step===11){
    if(!q(d,'#bomYield')){if(n>1400){done({error:'modal prod_c tidak terbuka',R:R});}return}
    var guard=0;
    while(q(d,'[data-action^="recipe-remove:"]')&&guard<10){click(d,'[data-action="recipe-remove:0"]');guard++}
    R.sisaBaris=all(d,'[data-bom-qty]').length;
    if(R.sisaBaris>0){done({error:'baris resep tidak bisa dihapus semua',R:R});return}
    if(!click(d,'.modal [data-action="recipe-save"]')){done({error:'tombol Simpan (D) tidak ada',R:R});return}
    step=12;return;
  }
  if(step===12){
    if(q(d,'#bomYield')){if(n>1500){R.toastD=toast(d);done({error:'modal masih terbuka setelah hapus resep (D)',R:R});}return}
    R.toastD=toast(d);
    R.recC=recOf('prod_c');
    R.logC=logNotes('prod_c');
    R.rowC=rowText(d,'Simpan C Uji');
    done(R);return;
  }
if(n%20===0){try{document.getElementById('out').textContent='PROGRESS step='+step+' n='+n}catch(e){}}
},200);
</script>`;

const file = join(process.cwd(), 'test-uji-resep-simpan.html');
writeFileSync(file, page, 'utf8');
const prof = mkdtempSync(join(tmpdir(), 'save-'));
let dom = '';
try {
  dom = execFileSync(chrome, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-sandbox',
    '--user-data-dir=' + prof, '--virtual-time-budget=240000', '--dump-dom', base + '/test-uji-resep-simpan.html'
  ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 240000 });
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
  try { writeFileSync(join(process.cwd(), 'test-uji-resep-simpan.dom.html'), dom, 'utf8'); } catch (e) {}
  console.log('HEAD: ' + dom.slice(0, 300));
  console.log('TAIL: ' + dom.slice(-900));
}
else {
  let R = null;
  try { R = JSON.parse(unesc(m[1]).trim()) } catch (e) { bad('hasil bukan JSON: ' + unesc(m[1]).slice(0, 800)) }
  if (R) {
    if (R.error) bad('error alur: ' + R.error + (R.step != null ? ' (step ' + R.step + ')' : '') + ' | ' + JSON.stringify(R.R || {}).slice(0, 3000));

    /* ---------- A: ketik lalu langsung Simpan ---------- */
    check(/Resep tersimpan/.test(String(R.toastA)),
      'A · Simpan dari kotak input cepat menghasilkan toast simpan: ' + R.toastA);
    const a = R.recA || {};
    const am = {}; (a.items || []).forEach(x => am[x.invId] = x.qty);
    check(a.n === 2 && close(am.inv_beras, 0.15) && close(am.inv_ayam, 0.1),
      'A · resep prod_a TERSIMPAN dari kotak input cepat: ' + JSON.stringify(R.recA));
    check((R.logA || []).indexOf('Membuat resep baru') >= 0,
      'A · riwayat resep tercatat "Membuat resep baru": ' + JSON.stringify(R.logA));
    check(R.rowA && R.rowA.indexOf('Belum ada resep') < 0 && R.rowA.indexOf('Beras Uji') >= 0,
      'A · baris tabel berubah dari "Belum ada resep" jadi berisi bahan: ' + R.rowA);

    /* ---------- B: resep baru tanpa bahan ---------- */
    check(R.recD_B == null, 'B · prod_d tidak membuat resep kosong: ' + JSON.stringify(R.recD_B));
    check(/Belum ada bahan/.test(String(R.toastB)),
      'B · pesan jelas menggantikan penutupan diam-diam: ' + R.toastB);
    check(R.rowD && R.rowD.indexOf('Belum ada resep') >= 0,
      'B · baris tabel masih jujur "Belum ada resep": ' + R.rowD);

    /* ---------- C1: yang valid tetap tersimpan, yang ditolak dilaporkan ---------- */
    check(/Resep tersimpan/.test(String(R.toastC1)) && /tidak ikut/.test(String(R.toastC1)) &&
      /Tak Ada 5/.test(String(R.toastC1)),
      'C1 · bahan valid tersimpan & baris ditolak disebut di toast: ' + R.toastC1);
    const b = R.recB || {};
    check(b.n === 1 && b.items && b.items[0] && close(b.items[0].qty, 0.2),
      'C1 · resep prod_b tersimpan 0,2 kg beras (baris valid tidak ikut hilang): ' + JSON.stringify(R.recB));
    check((R.logB || []).indexOf('Membuat resep baru') >= 0,
      'C1 · riwayat tercatat: ' + JSON.stringify(R.logB));

    /* ---------- C2: semua ditolak → modal ditahan, lalu berhasil ---------- */
    check(R.recD2 == null, 'C2 · tidak ada resep terbentuk saat semua baris ditolak: ' + JSON.stringify(R.recD2));
    check(/Tidak ada bahan yang masuk/.test(String(R.toastC2)),
      'C2 · pesan jelas menyebut baris yang ditolak: ' + R.toastC2);
    check(String(R.restC2).indexOf('Tak Ada 5') >= 0,
      'C2 · baris yang ditolak TETAP utuh di kotak: ' + JSON.stringify(R.restC2));
    check(/Resep tersimpan/.test(String(R.toastC3)),
      'C2 · setelah diperbaiki, Simpan berhasil: ' + R.toastC3);
    const d2 = R.recD || {};
    check(d2.n === 1 && d2.items && d2.items[0] && close(d2.items[0].qty, 0.3),
      'C2 · resep prod_d tersimpan 0,3 kg beras: ' + JSON.stringify(R.recD));

    /* ---------- D: hapus resep tetap berfungsi ---------- */
    check(R.sisaBaris === 0, 'D · semua baris resep prod_c terhapus: ' + R.sisaBaris);
    check(R.recC == null, 'D · resep prod_c terhapus saat baris kosong disimpan: ' + JSON.stringify(R.recC));
    check(/Resep dihapus/.test(String(R.toastD)),
      'D · toast penghapusan tampil: ' + R.toastD);
    check((R.logC || []).indexOf('Menghapus resep') >= 0,
      'D · penghapusan tercatat di riwayat: ' + JSON.stringify(R.logC));
    check(R.rowC && R.rowC.indexOf('Belum ada resep') >= 0,
      'D · baris tabel kembali "Belum ada resep": ' + R.rowC);
  }
}

console.log(failed ? '== GAGAL: ' + failed + ' pemeriksaan ==' : '== SEMUA LULUS ==');
process.exit(failed ? 1 : 0);
