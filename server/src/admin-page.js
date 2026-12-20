// Trang quản lý lịch sân cho nhân viên (GET /admin). Mở bằng link bot Telegram gửi khi gõ /quanly.
export const ADMIN_HTML = `<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<title>Quản lý lịch sân · Mạnh Hoàng Sport</title>
<style>
*{box-sizing:border-box}body{margin:0;font:14px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f4f5f7;color:#1c1f24}
header{position:sticky;top:0;z-index:5;background:#c62828;color:#fff;padding:10px 12px 8px}
h1{font-size:16px;margin:0 0 8px}
.nav{display:flex;gap:6px;align-items:center}
.nav button{background:rgba(255,255,255,.18);color:#fff;border:0;border-radius:8px;padding:7px 11px;font-size:15px}
.nav input{flex:1;min-width:0;border:0;border-radius:8px;padding:7px;font-size:15px}
.sum{display:flex;gap:8px;margin-top:8px;font-size:12px}
.sum div{flex:1;background:rgba(255,255,255,.15);border-radius:8px;padding:5px 8px}
.sum b{display:block;font-size:15px}
.legend{display:flex;gap:10px;flex-wrap:wrap;font-size:11px;padding:8px 12px;color:#555}
.legend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:4px;vertical-align:-1px}
.grid{display:grid;margin:0 8px 90px;background:#fff;border-radius:10px;overflow:clip;position:relative}
.hd{position:sticky;top:118px;z-index:3;background:#fff;font-weight:600;text-align:center;padding:6px 0;border-bottom:1px solid #e3e5e8}
.t{font-size:11px;color:#777;text-align:right;padding-right:6px;border-top:1px solid #f0f1f3}
.cell{border-top:1px solid #f0f1f3;border-left:1px solid #f0f1f3}
.cell.h{border-top-color:#dfe1e5}
.cell.past{background:#fafafa}
.bk{position:absolute;border-radius:7px;padding:3px 6px;font-size:12px;overflow:hidden;color:#fff;box-shadow:0 1px 2px rgba(0,0,0,.15)}
.bk b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bk span{opacity:.9;font-size:11px}
.c-ok{background:#2e7d32}.c-wait{background:#ef8f00}.c-hold{background:#9e9e9e}.c-block{background:#455a64}.c-staff{background:#1565c0}
.fab{position:fixed;right:16px;bottom:18px;background:#c62828;color:#fff;border:0;border-radius:28px;padding:14px 20px;font-size:15px;font-weight:600;box-shadow:0 3px 10px rgba(0,0,0,.25)}
.sheet{position:fixed;inset:0;background:rgba(0,0,0,.4);display:none;z-index:10;align-items:flex-end}
.sheet.on{display:flex}
.box{background:#fff;width:100%;max-height:92vh;overflow:auto;border-radius:16px 16px 0 0;padding:16px}
.box h2{font-size:17px;margin:0 0 10px}
.row{display:flex;gap:8px}.row>*{flex:1}
label{display:block;font-size:12px;color:#666;margin:8px 0 3px}
input,select,textarea{width:100%;font:inherit;font-size:15px;padding:9px;border:1px solid #cfd3d8;border-radius:8px;background:#fff}
.seg{display:flex;border:1px solid #c62828;border-radius:8px;overflow:hidden}
.seg button{flex:1;border:0;background:#fff;color:#c62828;padding:9px;font:inherit}
.seg button.on{background:#c62828;color:#fff}
.btns{display:flex;gap:8px;margin-top:14px}
.btn{flex:1;border:0;border-radius:10px;padding:12px;font:inherit;font-weight:600;background:#eceff1;color:#222}
.btn.p{background:#c62828;color:#fff}.btn.g{background:#2e7d32;color:#fff}
.kv{display:grid;grid-template-columns:96px 1fr;gap:5px 8px;font-size:14px}.kv dt{color:#777}.kv dd{margin:0}
.msg{margin:8px 12px;padding:10px;border-radius:8px;background:#fff3e0;color:#8a4b00;display:none}
.chk{display:flex;gap:8px;align-items:center;margin-top:10px;font-size:13px}.chk input{width:auto}
.toast{position:fixed;left:50%;bottom:80px;transform:translateX(-50%);background:#222;color:#fff;padding:9px 14px;border-radius:20px;font-size:13px;display:none;z-index:20}
</style></head><body>
<header>
  <h1>Lịch sân · Mạnh Hoàng Sport</h1>
  <div class="nav"><button id="prev">‹</button><input type="date" id="date"><button id="next">›</button><button id="today">Hôm nay</button></div>
  <div class="sum"><div>Doanh thu ngày<b id="rd">–</b></div><div>Tháng <span id="mn"></span><b id="rm">–</b></div><div>Số buổi<b id="cnt">–</b></div></div>
</header>
<div class="legend"><span><i class="c-ok"></i>Đã xác nhận</span><span><i class="c-wait"></i>Chờ xác nhận cọc</span><span><i class="c-hold"></i>Đang giữ chỗ (chưa CK)</span><span><i class="c-staff"></i>NV thêm</span><span><i class="c-block"></i>Khoá sân</span></div>
<div class="msg" id="msg"></div>
<div class="grid" id="grid"></div>
<button class="fab" id="add">+ Thêm lịch</button>

<div class="sheet" id="sDetail"><div class="box">
  <h2 id="dTitle"></h2><dl class="kv" id="dKv"></dl>
  <div class="btns" id="dBtns"></div>
</div></div>

<div class="sheet" id="sAdd"><div class="box">
  <h2>Thêm lịch</h2>
  <div class="seg" id="fType"><button data-v="customer" class="on">Lịch khách</button><button data-v="block">Khoá giờ</button></div>
  <div class="row"><div><label>Sân</label><select id="fCourt"></select></div><div><label>Ngày</label><input type="date" id="fDate"></div></div>
  <div class="row"><div><label>Từ</label><select id="fStart"></select></div><div><label>Đến</label><select id="fEnd"></select></div></div>
  <div id="custOnly">
    <div class="row"><div><label>Tên khách</label><input id="fName" autocomplete="off"></div><div><label>SĐT</label><input id="fPhone" inputmode="tel" autocomplete="off"></div></div>
    <label>Giá (để trống = theo bảng giá: <span id="fAuto">–</span>)</label><input id="fPrice" inputmode="numeric" placeholder="VD 120000">
    <label class="chk"><input type="checkbox" id="fPancake"> Tạo đơn trên Pancake</label>
  </div>
  <div id="blockOnly" style="display:none"><label>Lý do</label><input id="fReason" placeholder="Bảo trì, giải đấu, lớp học…"></div>
  <label>Ghi chú</label><input id="fNote">
  <div class="btns"><button class="btn" data-close>Đóng</button><button class="btn p" id="fSave">Lưu</button></div>
</div></div>
<div class="toast" id="toast"></div>

<script>
(function(){
var $=function(id){return document.getElementById(id)};
var m=/[#&]t=([0-9]+\\.[0-9a-f]+)/.exec(location.hash);
if(m){localStorage.setItem('mhs_admin',m[1]);history.replaceState(null,'',location.pathname)}
var TOKEN=localStorage.getItem('mhs_admin')||'';
var VN=7*3600e3, ROW=34, data=null, type='customer';
function today(){return new Date(Date.now()+VN).toISOString().slice(0,10)}
function addDays(d,n){return new Date(Date.parse(d+'T00:00:00Z')+n*864e5).toISOString().slice(0,10)}
function hm(x){return Math.floor(x/60)+':'+String(x%60).padStart(2,'0')}
function vnd(n){return Number(n||0).toLocaleString('vi-VN')+'đ'}
function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
function toast(t){var e=$('toast');e.textContent=t;e.style.display='block';clearTimeout(e._t);e._t=setTimeout(function(){e.style.display='none'},2500)}
function err(t){var e=$('msg');e.textContent=t;e.style.display=t?'block':'none'}
function api(path,body){
  return fetch(path,{method:body?'POST':'GET',headers:Object.assign({'x-admin':TOKEN},body?{'content-type':'application/json'}:{}),body:body?JSON.stringify(body):undefined})
  .then(function(r){return r.json().catch(function(){return{}}).then(function(d){if(!r.ok)throw new Error(d.error||('Lỗi '+r.status));return d})});
}
function cls(b){if(b.source==='block')return'c-block';if(b.status==='confirmed')return b.source==='staff'?'c-staff':'c-ok';return b.paid?'c-wait':'c-hold'}
function stText(b){if(b.source==='block')return'Khoá sân';if(b.status==='confirmed')return'Đã xác nhận';return b.paid?'Khách báo đã chuyển khoản, chờ xác nhận':'Đang giữ chỗ, chưa chuyển khoản'}

function load(){
  var d=$('date').value||today();$('date').value=d;
  if(!TOKEN){err('Chưa có quyền. Gõ /quanly trong nhóm Telegram nhân viên rồi mở link bot gửi.');return}
  api('/api/admin/day?date='+d).then(function(r){data=r;err('');render()}).catch(function(e){err(e.message)});
}
function render(){
  var c=data.court, g=$('grid'); g.innerHTML='';
  var open=c.open*60, close=c.close*60, n=(close-open)/30;
  g.style.gridTemplateColumns='44px repeat('+c.count+',1fr)';
  g.appendChild(el('div','hd',''));
  for(var k=1;k<=c.count;k++)g.appendChild(el('div','hd','Sân '+k));
  var nowMin=data.date===today()?Math.floor(((Date.now()+VN)%864e5)/60e3):(data.date<today()?1e9:-1);
  for(var i=0;i<n;i++){
    var t=open+i*30, lab=el('div','t',t%60?'':hm(t));lab.style.height=ROW+'px';g.appendChild(lab);
    for(var k2=1;k2<=c.count;k2++){
      var cell=el('div','cell'+(t%60?'':' h')+(t+30<=nowMin?' past':''));
      cell.dataset.court=k2;cell.dataset.t=t;g.appendChild(cell);
    }
  }
  var top=document.querySelector('header').offsetHeight;
  [].forEach.call(g.querySelectorAll('.hd'),function(h){h.style.top=top+'px'});
  var headH=g.children[0].offsetHeight, colW=(g.clientWidth-44)/c.count;
  data.items.forEach(function(b){
    var x=el('div','bk '+cls(b));
    x.style.left=(44+(b.court-1)*colW+3)+'px';x.style.width=(colW-6)+'px';
    x.style.top=(headH+(b.start-open)/30*ROW+2)+'px';x.style.height=((b.end-b.start)/30*ROW-4)+'px';
    x.appendChild(el('b',null,b.name||'(không tên)'));
    x.appendChild(el('span',null,hm(b.start)+'–'+hm(b.end)+(b.kind==='monthly'?' · tháng':'')));
    x.onclick=function(){detail(b)};g.appendChild(x);
  });
  if(!render.done){render.done=1;var y=data.date===today()?Math.max(0,nowMin-open-60):(1020-open);window.scrollTo(0,Math.max(0,g.offsetTop+headH+y/30*ROW-top-10))}
  $('rd').textContent=vnd(data.revenueDay);$('rm').textContent=vnd(data.revenueMonth);
  $('mn').textContent=data.month.split('-').reverse().join('/');
  $('cnt').textContent=data.items.filter(function(b){return b.source!=='block'}).length;
}
document.getElementById('grid').addEventListener('click',function(e){
  var t=e.target;if(!t.classList.contains('cell'))return;
  openAdd(+t.dataset.court,+t.dataset.t);
});
function detail(b){
  $('dTitle').textContent=(b.source==='block'?'Khoá sân ':'Lịch ')+b.code;
  var kv=$('dKv');kv.innerHTML='';
  function add(k,v,href){kv.appendChild(el('dt',null,k));var dd=el('dd');if(href){var a=el('a',null,v);a.href=href;dd.appendChild(a)}else dd.textContent=v;kv.appendChild(dd)}
  add('Sân',String(b.court));add('Giờ',hm(b.start)+' – '+hm(b.end)+' ('+((b.end-b.start)/60)+' giờ)');
  if(b.source!=='block'){add('Khách',b.name||'');if(b.phone)add('SĐT',b.phone,'tel:'+b.phone);
    add('Loại',b.kind==='monthly'?'Cố định tháng':'Đặt lẻ');add('Nguồn',b.source==='app'?'Zalo Mini App':'Nhân viên thêm');
    add('Giá buổi',vnd(b.price));if(b.source==='app')add('Thanh toán',(b.pay==='full'?'Chuyển full ':'Cọc ')+vnd(b.deposit)+' / tổng '+vnd(b.amount));}
  add('Trạng thái',stText(b));if(b.note)add('Ghi chú',b.note);
  var bt=$('dBtns');bt.innerHTML='';
  var close=el('button','btn','Đóng');close.onclick=hide;bt.appendChild(close);
  if(b.status!=='confirmed'){var ok=el('button','btn g','Xác nhận');ok.onclick=function(){setStatus(b,'confirmed')};bt.appendChild(ok)}
  var no=el('button','btn p',b.source==='block'?'Bỏ khoá':'Huỷ lịch');no.onclick=function(){setStatus(b,'cancelled')};bt.appendChild(no);
  $('sDetail').classList.add('on');
}
function setStatus(b,st){
  if(st==='cancelled'&&!confirmCancel(b))return;
  api('/api/admin/status',{code:b.code,status:st}).then(function(){hide();toast(st==='confirmed'?'Đã xác nhận':'Đã huỷ');load()}).catch(function(e){toast(e.message)});
}
var pending=null;
function confirmCancel(b){if(pending===b.code){pending=null;return true}pending=b.code;toast('Bấm lần nữa để huỷ '+b.code);setTimeout(function(){pending=null},4000);return false}
function hide(){document.querySelectorAll('.sheet').forEach(function(s){s.classList.remove('on')})}
document.querySelectorAll('.sheet').forEach(function(s){s.addEventListener('click',function(e){if(e.target===s||e.target.hasAttribute('data-close'))hide()})});

function opts(sel,from,to,val){sel.innerHTML='';for(var t=from;t<=to;t+=30){var o=el('option',null,hm(t));o.value=t;if(t===val)o.selected=true;sel.appendChild(o)}}
function openAdd(court,start){
  var c=data.court;$('fCourt').innerHTML='';
  for(var k=1;k<=c.count;k++){var o=el('option',null,'Sân '+k);o.value=k;if(k===court)o.selected=true;$('fCourt').appendChild(o)}
  start=start||Math.max(c.open*60,Math.min(c.close*60-60,1080));
  opts($('fStart'),c.open*60,c.close*60-30,start);opts($('fEnd'),c.open*60+30,c.close*60,Math.min(start+60,c.close*60));
  $('fDate').value=data.date;['fName','fPhone','fPrice','fNote','fReason'].forEach(function(id){$(id).value=''});$('fPancake').checked=false;
  autoPrice();$('sAdd').classList.add('on');
}
function autoPrice(){
  var c=data.court,d=$('fDate').value,s=+$('fStart').value,e=+$('fEnd').value,tot=0,wd=new Date(d+'T00:00:00Z').getUTCDay();
  for(var t=s;t<e;t+=30){var peak=wd===0||wd===6||(t>=c.peakFrom*60&&t<c.peakTo*60);tot+=(peak?c.pricePeak:c.priceWeekday)/2}
  $('fAuto').textContent=e>s?vnd(tot):'–';
}
['fStart','fEnd','fDate'].forEach(function(id){$(id).addEventListener('change',autoPrice)});
$('fType').addEventListener('click',function(e){var v=e.target.dataset.v;if(!v)return;type=v;
  [].forEach.call($('fType').children,function(b){b.classList.toggle('on',b.dataset.v===v)});
  $('custOnly').style.display=v==='customer'?'':'none';$('blockOnly').style.display=v==='block'?'':'none'});
$('fSave').addEventListener('click',function(){
  var b={type:type,court:$('fCourt').value,date:$('fDate').value,start:$('fStart').value,end:$('fEnd').value,note:$('fNote').value};
  if(type==='customer'){b.name=$('fName').value;b.phone=$('fPhone').value;b.price=$('fPrice').value;b.pancake=$('fPancake').checked}
  else b.name=$('fReason').value?('Khoá: '+$('fReason').value):'Khoá sân';
  var btn=$('fSave');btn.disabled=true;
  api('/api/admin/book',b).then(function(){hide();toast('Đã thêm');$('date').value=b.date;load()}).catch(function(e){toast(e.message)}).then(function(){btn.disabled=false});
});
$('add').onclick=function(){if(data)openAdd(1)};
$('prev').onclick=function(){$('date').value=addDays($('date').value||today(),-1);load()};
$('next').onclick=function(){$('date').value=addDays($('date').value||today(),1);load()};
$('today').onclick=function(){$('date').value=today();load()};
$('date').addEventListener('change',load);
window.addEventListener('resize',function(){if(data)render()});
setInterval(function(){if(!document.querySelector('.sheet.on'))load()},60000);
load();
})();
</script></body></html>`;
