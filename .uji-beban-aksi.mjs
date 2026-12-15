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
  try { data = await r.json(); } catch (e) { data = null; }
  return { status: r.status, data };
}
async function login(email, purpose, extra) {
  const r = await call('POST', '/api/auth/request', Object.assign({ email, purpose }, extra || {}));
  if (!r.data || !r.data.otp) throw new Error('OTP tidak tersedia: ' + JSON.stringify(r.data));
  const v = await call('POST', '/api/auth/verify', { email, code: r.data.otp });
  if (!v.data || !v.data.token) throw new Error('verify gagal: ' + JSON.stringify(v.data));
  return v.data;
}

console.log('== uji aksi Beban: hilangkan + konfirmasi pengingat ==');
const health = await call('GET', '/api/health');
check(health.status === 200 && health.data && health.data.ok, 'server dev hidup');

const stamp = Date.now();
const owner = await login(`owner.beban2${stamp}@rasa.local`, 'register', { name: 'Owner Beban2', resto: 'Resto Beban2' });
const otok = owner.token;
ok('owner login');

const page = `<!doctype html><html lang="id"><meta charset="utf-8"><title>uji beban aksi</title>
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
function click(d,sel){var e=q(d,sel);if(!e)return false;e.click();return true}
function setVal(el,v){if(!el)return false;el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return true}
function findRow(d,name){var rows=all(d,'.inventory-list .ingredient');for(var i=0;i<rows.length;i++){if((rows[i].textContent||'').indexOf(name)>=0)return rows[i]}return null}
function statValue(d,label){var cards=all(d,'.stat-card');for(var i=0;i<cards.length;i++){var top=q(cards[i],'.stat-top');if(!top)continue; if((top.textContent||'').indexOf(label)>=0){var v=q(cards[i],'.stat-value');return v?(v.textContent||'').trim():''}} return ''}
var pad=function(x){return (x<10?'0':'')+x};
var now=new Date();
var TODAY=now.getFullYear()+'-'+pad(now.getMonth()+1)+'-'+pad(now.getDate());
var TOM=new Date(now.getTime()+86400000);
var TOMORROW=TOM.getFullYear()+'-'+pad(TOM.getMonth()+1)+'-'+pad(TOM.getDate());

var iv=setInterval(function(){
  n++; if(n>900){done({error:'timeout step '+step,step:step,R:R,n:n});return}
  var d=null;try{d=f.contentDocument}catch(e){} if(!d) return;

  if(step===0){
    if(txt(d,'.page-heading h1')!=='Keuangan & akuntansi'){ return }
    R.hasRemoveBtn=!!q(d,'[data-action="expense-remove-open"]');
    R.hasAddBtn=!!q(d,'[data-action="expense-add"]');
    if(!click(d,'[data-action="expense-add"]')){done({error:'no add btn',R:R});return}
    step=1; return;
  }
  if(step===1){
    if(!q(d,'#exName')) return;
    setVal(q(d,'#exName'),'Sewa WiFi');
    setVal(q(d,'#exAmount'),'250000');
    setVal(q(d,'#exRemind'),TODAY);
    setVal(q(d,'#exNote'),'Tagihan bulanan');
    click(d,'[data-action="expense-save"]');
    step=2; return;
  }
  if(step===2){
    var row=findRow(d,'Sewa WiFi');
    if(!row) return;
    R.rowExists=!!row;
    R.rowDue=!!row.querySelector('.is-due');
    R.rowHasAck=!!row.querySelector('[data-action^="expense-remind-ack:"]');
    var ackEl=row.querySelector('[data-action^="expense-remind-ack:"]');
    R.ackText=ackEl?(ackEl.textContent||'').trim():'';
    R.statBefore=statValue(d,'Beban operasional');
    if(!ackEl){done({error:'no ack btn',R:R});return}
    ackEl.click(); step=3; return;
  }
  if(step===3){
    var m=q(d,'.modal');
    if(!m || (m.textContent||'').indexOf('Konfirmasi pengingat beban')<0) return;
    R.confirmModal=true;
    R.hasNextField=!!q(d,'#exNextRemind');
    R.hasConfirmBtn=!!q(d,'[data-action^="expense-remind-confirm:"]');
    setVal(q(d,'#exNextRemind'),TOMORROW);
    q(d,'[data-action^="expense-remind-confirm:"]').click();
    step=4; return;
  }
  if(step===4){
    if(q(d,'.modal.open')) return;
    var row=findRow(d,'Sewa WiFi');
    if(!row) return;
    R.rowStillExists=!!row;
    R.rowDueAfter=!!row.querySelector('.is-due');
    R.rowHasAckAfter=!!row.querySelector('[data-action^="expense-remind-ack:"]');
    R.rowFootAfter=(row.querySelector('.ingredient-note')?(row.querySelector('.ingredient-note').textContent||'').trim():'');
    if(!click(d,'[data-action="expense-remove-open"]')){done({error:'no remove btn',R:R});return}
    step=5; return;
  }
  if(step===5){
    var m=q(d,'.modal');
    if(!m || (m.textContent||'').indexOf('Hilangkan beban')<0) return;
    R.removeModal=true;
    R.pickHasRow=(m.textContent||'').indexOf('Sewa WiFi')>=0;
    var pick=q(d,'[data-action^="expense-del-ask:"]');
    if(!pick){done({error:'no pick row',R:R});return}
    pick.click(); step=6; return;
  }
  if(step===6){
    var m=q(d,'.modal');
    if(!m || (m.textContent||'').indexOf('Hilangkan beban ini?')<0) return;
    R.confirmDelete=true;
    R.confirmShowsName=(m.textContent||'').indexOf('Sewa WiFi')>=0;
    var del=q(d,'[data-action^="expense-del:"]');
    if(!del){done({error:'no del btn',R:R});return}
    del.click(); step=7; return;
  }
  if(step===7){
    if(q(d,'.modal.open')) return;
    var row=findRow(d,'Sewa WiFi');
    R.rowGoneAfterDelete=!row;
    R.statAfter=statValue(d,'Beban operasional');
    R.emptyAfter=txt(d,'.inventory-list .empty-state');
    if(!click(d,'[data-action="expense-add"]')){done({error:'no add2',R:R});return}
    step=8; return;
  }
  if(step===8){
    if(!q(d,'#exName')) return;
    setVal(q(d,'#exName'),'Token Listrik');
    setVal(q(d,'#exAmount'),'100000');
    setVal(q(d,'#exRemind'),TODAY);
    click(d,'[data-action="expense-save"]');
    step=9; return;
  }
  if(step===9){
    var row=findRow(d,'Token Listrik');
    if(!row || !row.querySelector('[data-action^="expense-remind-ack:"]')) return;
    row.querySelector('[data-action^="expense-remind-ack:"]').click();
    step=10; return;
  }
  if(step===10){
    if(!q(d,'#exNextRemind')) return;
    q(d,'[data-action^="expense-remind-confirm:"]').click();
    step=11; return;
  }
  if(step===11){
    if(q(d,'.modal.open')) return;
    var row=findRow(d,'Token Listrik');
    if(!row) return;
    R.row2Exists=!!row;
    R.row2DueAfter=!!row.querySelector('.is-due');
    R.row2HasAckAfter=!!row.querySelector('[data-action^="expense-remind-ack:"]');
    R.row2Foot=(row.querySelector('.ingredient-note')?(row.querySelector('.ingredient-note').textContent||'').trim():'');
    done({ok:true,step:step,R:R});
  }
}, 200);
<\/script></html>`;

const file = join(process.cwd(), 'test-uji-beban-aksi.html');
writeFileSync(file, page, 'utf8');
const prof = mkdtempSync(join(tmpdir(), 'beban2-'));
let dom = '';
try {
  dom = execFileSync(chrome, [
    '--headless=new','--disable-gpu','--no-first-run','--no-sandbox',
    '--user-data-dir=' + prof,'--virtual-time-budget=180000','--dump-dom', base + '/test-uji-beban-aksi.html'
  ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 180000 });
} catch (e) {
  console.log('Chrome gagal: ' + String(e.message).slice(0, 400));
}
try { rmSync(file, { force: true }); } catch (e) {}
try { rmSync(prof, { recursive: true, force: true }); } catch (e) {}
const m = /RESULT:([\s\S]*?)<\/pre>/.exec(dom);
const AMP = String.fromCharCode(38), LT = String.fromCharCode(60), GT = String.fromCharCode(62);
const unesc = s => String(s || '')
  .split(AMP + 'lt;').join(LT).split(AMP + 'gt;').join(GT)
  .split(AMP + 'quot;').join(String.fromCharCode(34)).split(AMP + AMP).join(AMP);
if (!m) { bad('tidak ada hasil (DOM ' + dom.length + ' char)'); console.log('TAIL: ' + dom.slice(-800)); process.exit(1); }
let R;
try { R = JSON.parse(unesc(m[1]).trim()); } catch (e) { bad('hasil bukan JSON: ' + unesc(m[1]).slice(0, 600)); process.exit(1); }
if (R.error) { bad('runner error: ' + R.error + ' @step ' + R.step); console.log(JSON.stringify(R).slice(0,1200)); }
else {
  const r = R.R || {};
  check(r.hasAddBtn===true, 'tombol + Catat beban ada');
  check(r.hasRemoveBtn===true, 'tombol - Hilangkan beban ada di samping Catat beban');
  check(r.rowExists===true, 'beban Sewa WiFi tercatat');
  check(r.rowDue===true && r.rowHasAck===true, 'baris jatuh tempo menampilkan tombol konfirmasi "Sudah dibayar/dibaca"');
  check(String(r.ackText||'').indexOf('Sudah dibayar')>=0, 'teks tombol konfirmasi benar');
  check(r.confirmModal===true && r.hasNextField===true && r.hasConfirmBtn===true, 'modal konfirmasi pengingat terbuka (field pengingat berikutnya + tombol konfirmasi)');
  check(r.rowStillExists===true && r.rowDueAfter===false && r.rowHasAckAfter===false, 'setelah konfirmasi (next date diset) pengingat jatuh tempo hilang');
  check(String(r.rowFootAfter||'').toLowerCase().indexOf('pengingat')>=0, 'keterangan pengingat berikutnya masih tampil di baris');
  check(r.removeModal===true && r.pickHasRow===true, 'modal Hilangkan beban menampilkan daftar beban untuk dipilih');
  check(r.confirmDelete===true && r.confirmShowsName===true, 'konfirmasi hapus beban menampilkan nama beban');
  check(r.rowGoneAfterDelete===true, 'beban terhapus dari daftar setelah dikonfirmasi');
  check(String(r.statAfter||'').indexOf('Rp 0')>=0 || (r.emptyAfter||'').length>0, 'setelah dihapus total/daftar diperbarui');
  check(r.row2Exists===true && r.row2DueAfter===false && r.row2HasAckAfter===false, 'konfirmasi tanpa tanggal berikutnya menyembunyikan pengingat jatuh tempo');
  check(String(r.row2Foot||'').toLowerCase().indexOf('sudah dikonfirmasi')>=0, 'baris menampilkan status sudah dikonfirmasi');
}

console.log('');
console.log(failed ? `GAGAL: ${failed} pemeriksaan gagal` : 'SEMUA LULUS: aksi hilangkan beban + konfirmasi pengingat berfungsi');
process.exit(failed ? 1 : 0);
