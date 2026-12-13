/* Uji modul Beban Operasional di halaman Keuangan (Chrome headless):
   1. panel "Beban per kategori" berganti judul jadi "Beban Operasional"
   2. tombol "＋ Catat beban" membuka formulir TANPA kolom debit / kredit,
      berisi Tanggal, Pengingat tanggal, Nama beban, Nominal, Keterangan
   3. "Total debit / kredit" berganti jadi "Total Jumlah Beban Rp …"
      dan ikut berubah real-time saat nominal diketik
   4. nama beban & nominal diisi sendiri oleh pengguna; validasi kosong ditolak
   5. tiap baris beban tampil dengan pengingat tanggal + keterangan di bawahnya
   6. tombol "＋ Entri jurnal" (double-entry) tetap utuh dengan debit/kredit
   7. beban tersimpan di server sebagai jurnal seimbang + field expense        */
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

console.log('== uji Beban Operasional di modul Keuangan ==');
const health = await call('GET', '/api/health');
check(health.status === 200 && health.data && health.data.ok, 'server dev hidup');

const stamp = Date.now();
const owner = await login(`owner.beban${stamp}@rasa.local`, 'register', { name: 'Owner Beban', resto: 'Resto Beban' });
const otok = owner.token;
ok('owner login');

console.log('-- alur Chrome: halaman Keuangan → Catat beban --');
const page = `<!doctype html><html lang="id"><meta charset="utf-8"><title>uji beban operasional</title>
<style>body{font:13px sans-serif;padding:10px}#out{white-space:pre-wrap}</style>
<pre id="out">pending</pre>
<script>
window.onerror=function(m,s,l,c){try{document.getElementById('out').textContent='ERR:'+m+' @'+l+':'+c}catch(e){}}
var TOKEN=${JSON.stringify(otok)}, R={}, step=0, n=0;
try{localStorage.setItem('restaurant-os:session',TOKEN);}catch(e){}
var f=document.createElement('iframe');
f.style.cssText='position:fixed;left:-5000px;top:0;width:1440px;height:900px';
f.src='/#finance';
document.body.appendChild(f);
function done(o){clearInterval(iv);document.getElementById('out').textContent='RESULT:'+JSON.stringify(o)}
function q(d,s){return d.querySelector(s)}
function all(d,s){return Array.prototype.slice.call(d.querySelectorAll(s))}
function txt(d,s){var e=q(d,s);return e?(e.textContent||'').trim():''}
function toast(d){var t=q(d,'#toast');return t?(t.textContent||'').trim():''}
function click(d,sel){var e=q(d,sel);if(!e)return false;e.click();return true}
function setVal(el,v){if(!el)return false;el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return true}
function hasTitle(d,t){var els=all(d,'.panel-title');for(var i=0;i<els.length;i++){if((els[i].textContent||'').trim()===t)return true}return false}
function captionOf(d,t){var els=all(d,'.panel-title');
  for(var i=0;i<els.length;i++){if((els[i].textContent||'').trim()===t){
    var head=els[i].parentNode,c=head?head.querySelector('.panel-caption'):null;return c?(c.textContent||'').trim():''}}
  return ''}
function findRow(d,name){var rows=all(d,'.inventory-list .ingredient');for(var i=0;i<rows.length;i++){if((rows[i].textContent||'').indexOf(name)>=0)return rows[i]}return null}
function statValue(d,label){var cards=all(d,'.stat-card');for(var i=0;i<cards.length;i++){
  var top=q(cards[i],'.stat-top');if(!top)continue;
  if((top.textContent||'').indexOf(label)>=0){var v=q(cards[i],'.stat-value');return v?(v.textContent||'').trim():''}}
  return ''}
var pad=function(x){return (x<10?'0':'')+x};
var now=new Date();
var TODAY=now.getFullYear()+'-'+pad(now.getMonth()+1)+'-'+pad(now.getDate());

var iv=setInterval(function(){
  n++;
  if(n>1500){done({error:'timeout di step '+step,step:step,R:R,n:n,toast:toast(document)});return}
  var d=null;try{d=f.contentDocument}catch(e){}
  if(!d)return;
  var w=null;try{w=f.contentWindow}catch(e){}

  /* 0 — halaman Keuangan tampil */
  if(step===0){
    var h=txt(d,'.page-heading h1');
    if(h!=='Keuangan & akuntansi'){ if(n>500){done({error:'halaman Keuangan tidak tampil',h:h,n:n});} return }
    R.newTitle=hasTitle(d,'Beban Operasional');
    R.oldTitle=hasTitle(d,'Beban per kategori');
    var btn=q(d,'[data-action="expense-add"]');
    R.btn=btn?(btn.textContent||'').trim():'';
    R.caption=captionOf(d,'Beban Operasional');
    R.empty=txt(d,'.inventory-list .empty-state');
    if(!click(d,'[data-action="expense-add"]')){done({error:'tombol + Catat beban tidak ada',R:R});return}
    step=1;return;
  }

  /* 1 — modal Catat beban: field & tanpa debit/kredit */
  if(step===1){
    if(!q(d,'#exName')){ if(n>700){done({error:'modal Catat beban tidak terbuka',R:R,toast:toast(d)});} return }
    var m=q(d,'.modal');
    var mtxt=m?(m.textContent||''):'';
    R.modal={
      hasDate:!!q(d,'#exDate'),hasRemind:!!q(d,'#exRemind'),
      hasName:!!q(d,'#exName'),hasAmount:!!q(d,'#exAmount'),hasNote:!!q(d,'#exNote'),
      hasDebit:!!q(d,'[data-jl-debit]')||!!q(d,'[data-jl-credit]'),
      hasTotalLabel:mtxt.indexOf('Total Jumlah Beban')>=0,
      hasOldTotal:mtxt.indexOf('Total debit / kredit')>=0,
      hasOldHint:mtxt.indexOf('wajib seimbang')>=0,
      total:(q(d,'#exTotal')?(q(d,'#exTotal').textContent||'').trim():''),
      title:txt(d,'.modal-head b')
    };
    /* isi sendiri: nama beban + nominal + pengingat + keterangan */
    setVal(q(d,'#exName'),'Bayar listrik Desember');
    setVal(q(d,'#exAmount'),'150000');
    setVal(q(d,'#exRemind'),TODAY);
    setVal(q(d,'#exNote'),'Tagihan PLN periode Desember');
    R.totalAfter=(q(d,'#exTotal')?(q(d,'#exTotal').textContent||'').trim():'');
    step=2;return;
  }

  /* 2 — simpan beban */
  if(step===2){
    if(!click(d,'[data-action="expense-save"]')){done({error:'tombol Simpan beban tidak ada',R:R});return}
    R.saveToast=toast(d);
    step=3;return;
  }

  /* 3 — baris beban tampil (nama, nominal, pengingat + keterangan di bawah) */
  if(step===3){
    if(!R.saveToast||R.saveToast.indexOf('Beban tercatat')<0){ if(n>900){done({error:'toast simpan beban tidak muncul',R:R,toast:toast(d)});} return }
    var row=findRow(d,'Bayar listrik Desember');
    if(!row){ if(n>1000){done({error:'baris beban tidak tampil di panel',R:R,toast:toast(d)});} return }
    var foot=row.querySelector('.ingredient-note');
    R.row={
      name:txt(row,'.ingredient-name'),
      amount:txt(row,'.ingredient-stock'),
      foot:foot?(foot.textContent||'').trim():'',
      due:foot?foot.className.indexOf('is-due')>=0:false,
      caption:captionOf(d,'Beban Operasional')
    };
    R.stat=statValue(d,'Beban operasional');
    /* baris Jurnal umum yang memakai nama beban sebagai keterangan */
    var jrs=all(d,'.ledger tbody tr'),jrow='';
    for(var i=0;i<jrs.length;i++){
      var t=(jrs[i].textContent||'').replace(/\\s+/g,' ').trim();
      if(t.indexOf('Bayar listrik Desember')>=0){jrow=t;break}
    }
    R.jrow=jrow;
    step=4;return;
  }

  /* 4 — tombol "＋ Entri jurnal" lama masih membuka modal double-entry */
  if(step===4){
    if(!click(d,'[data-action="journal-add"]')){done({error:'tombol + Entri jurnal tidak ada',R:R});return}
    step=5;return;
  }

  if(step===5){
    if(!q(d,'#jMemo')){ if(n>1100){done({error:'modal Entri jurnal tidak terbuka',R:R,toast:toast(d)});} return }
    var mm=q(d,'.modal'),mt=mm?(mm.textContent||''):'';
    R.journal={
      hasDebit:!!q(d,'[data-jl-debit]'),
      hasCredit:!!q(d,'[data-jl-credit]'),
      hasOldTotal:mt.indexOf('Total debit / kredit')>=0,
      hasNewTotal:mt.indexOf('Total Jumlah Beban')>=0
    };
    click(d,'.modal-close');
    step=6;return;
  }

  /* 6 — validasi: nama kosong & nominal kosong ditolak */
  if(step===6){
    if(q(d,'#exName')){ if(n>1200){done({error:'modal Entri jurnal belum tertutup',R:R});} return }
    if(!click(d,'[data-action="expense-add"]')){done({error:'tombol + Catat beban (2) tidak ada',R:R});return}
    step=7;return;
  }

  if(step===7){
    if(!q(d,'#exName')){ if(n>1300){done({error:'modal Catat beban (2) tidak terbuka',R:R});} return }
    click(d,'[data-action="expense-save"]');
    R.valName=toast(d);
    setVal(q(d,'#exName'),'Bayar gas LPG');
    click(d,'[data-action="expense-save"]');
    R.valAmount=toast(d);
    click(d,'.modal-close');
    step=8;return;
  }

  if(step===8){
    if(q(d,'#exName')){ if(n>1400){done({error:'modal tidak tertutup setelah batal',R:R});} return }
    done(R);return;
  }
if(n%20===0){try{document.getElementById('out').textContent='PROGRESS step='+step+' n='+n}catch(e){}}
},200);
</script></html>`;

const file = join(process.cwd(), 'test-uji-beban.html');
writeFileSync(file, page, 'utf8');
const prof = mkdtempSync(join(tmpdir(), 'beban-'));
let dom = '';
try {
  dom = execFileSync(chrome, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-sandbox',
    '--user-data-dir=' + prof, '--virtual-time-budget=180000', '--dump-dom', base + '/test-uji-beban.html'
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
  if (R.error) bad('error alur: ' + R.error + (R.step != null ? ' (step ' + R.step + ')' : '') + ' | ' + JSON.stringify(R.R || R || {}).slice(0, 3000));

  /* 1. judul panel berganti */
  check(R.newTitle === true, 'panel judulnya "Beban Operasional": ' + JSON.stringify(R.newTitle));
  check(R.oldTitle === false, 'judul lama "Beban per kategori" sudah tidak ada: ' + JSON.stringify(R.oldTitle));
  check(R.btn === '＋ Catat beban', 'tombol "＋ Catat beban" tetap ada: ' + JSON.stringify(R.btn));
  check(/Nama beban/.test(R.caption || ''), 'caption menjelaskan nama beban sendiri: ' + JSON.stringify(R.caption));
  check(/Belum ada beban tercatat/.test(R.empty || ''), 'empty state sebelum ada beban: ' + JSON.stringify(R.empty));

  /* 2. modal: field baru, debit/kredit hilang */
  const mo = R.modal || {};
  check(mo.open !== false && mo.hasName && mo.hasAmount && mo.hasDate,
    'modal memuat Tanggal, Nama beban & Nominal: ' + JSON.stringify(mo));
  check(mo.hasRemind === true && mo.hasNote === true,
    'modal memuat input Pengingat tanggal & Keterangan: ' + JSON.stringify([mo.hasRemind, mo.hasNote]));
  check(mo.hasDebit === false, 'kolom debit & kredit TIDAK ada di Catat beban: ' + JSON.stringify(mo.hasDebit));
  check(mo.hasTotalLabel === true && mo.hasOldTotal === false,
    'total berlabel "Total Jumlah Beban" (bukan "Total debit / kredit"): ' + JSON.stringify([mo.hasTotalLabel, mo.hasOldTotal]));
  check(mo.total === 'Rp 0', 'total awal Rp 0: ' + JSON.stringify(mo.total));
  check(R.totalAfter === 'Rp 150.000',
    'total berubah real-time mengikuti nominal 150000: ' + JSON.stringify(R.totalAfter));

  /* 3. simpan */
  check(/Beban tercatat/.test(R.saveToast || ''), 'toast simpan beban: ' + JSON.stringify(R.saveToast));

  /* 4. baris beban + pengingat & keterangan di bawah baris */
  const row = R.row || {};
  check(row.name === 'Bayar listrik Desember', 'nama beban ditulis sendiri tampil di panel: ' + JSON.stringify(row.name));
  check(row.amount === 'Rp 150.000', 'nominal beban tampil: ' + JSON.stringify(row.amount));
  check(/Pengingat/.test(row.foot || '') && /Keterangan: Tagihan PLN/.test(row.foot || ''),
    'pengingat tanggal + keterangan tampil di bawah baris: ' + JSON.stringify(row.foot));
  check(row.due === true, 'pengingat yang jatuh tempo ditandai is-due: ' + JSON.stringify(row.due));
  check(/pengingat jatuh tempo/i.test(row.caption || ''),
    'caption panel menyebut jumlah pengingat jatuh tempo: ' + JSON.stringify(row.caption));
  check(R.stat === 'Rp 150.000', 'kartu stat "Beban operasional" = Rp 150.000: ' + JSON.stringify(R.stat));
  check(/Bayar listrik Desember/.test(R.jrow || ''),
    'Jurnal umum memakai nama beban sebagai keterangan: ' + JSON.stringify(R.jrow));

  /* 5. Entri jurnal lama utuh */
  const je = R.journal || {};
  check(je.hasDebit === true && je.hasCredit === true,
    'modal Entri jurnal lama masih punya kolom debit & kredit: ' + JSON.stringify(je));
  check(je.hasOldTotal === true && je.hasNewTotal === false,
    'Entri jurnal tetap "Total debit / kredit": ' + JSON.stringify(je));

  /* 6. validasi */
  check(/Nama beban wajib diisi/.test(R.valName || ''), 'nama kosong ditolak: ' + JSON.stringify(R.valName));
  check(/Nominal beban/.test(R.valAmount || ''), 'nominal kosong ditolak: ' + JSON.stringify(R.valAmount));
}

/* 7. tersimpan di server sebagai jurnal seimbang + field expense */
if (R && R.row) {
  await new Promise(res => setTimeout(res, 2500));
  const srv = await call('GET', '/api/data', null, otok);
  const j = srv.data && srv.data.payload && srv.data.payload.accounting && srv.data.payload.accounting.journal;
  const hit = Array.isArray(j) ? j.find(e => e && e.kind === 'expense') : null;
  check(!!hit, 'entri beban terkirim ke server: ' + JSON.stringify(Array.isArray(j) ? j.length + ' entri' : j));
  if (hit) {
    const x = hit.expense || {};
    check(x.name === 'Bayar listrik Desember' && Number(x.amount) === 150000 &&
      !!x.remindAt && /Tagihan PLN/.test(String(x.note || '')),
      'field expense (nama, nominal, pengingat, keterangan) utuh di server: ' + JSON.stringify(x));
    const lines = hit.lines || [];
    const d = lines.reduce((n, l) => n + (Number(l.debit) || 0), 0);
    const c = lines.reduce((n, l) => n + (Number(l.credit) || 0), 0);
    check(lines.length === 2 && Math.round(d) === Math.round(c) && Math.round(d) === 150000,
      'jurnal beban tetap seimbang (debit = kredit = Rp 150.000): ' + JSON.stringify(lines));
  }
}

console.log(failed ? '== GAGAL: ' + failed + ' pemeriksaan ==' : '== SEMUA LULUS ==');
process.exit(failed ? 1 : 0);
