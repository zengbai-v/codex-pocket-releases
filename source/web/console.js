'use strict';
const el=id=>document.getElementById(id);
async function call(path,d){
 const r=await fetch(path,d?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)}:{});
 if(r.status===401)location.reload();
 const data=await r.json();if(!r.ok)throw Error(data.error);return data;
}
let working=false,revision=0;
async function act(path,d){
 if(working)return;
 working=true;revision++;
 for(const b of document.querySelectorAll('.control button'))b.disabled=true;
 el('notice').textContent=path==='/admin/requests/approve'?'正在为此设备创建隧道和域名…':'正在处理…';
 try{
  const result=await call(path,d);
  if(result.code)prompt('一次性安装邀请，仅显示一次，有效期 1 小时。请通过安全渠道交付。',result.code);
  if(path==='/auth/logout')return location.reload();
  el('notice').textContent=path==='/admin/requests/approve'?'已批准。请在 10 分钟内让申请设备领取邀请。':'操作已确认';
 }catch(e){el('notice').textContent=e.message}
 finally{
  await refresh();
  working=false;
  for(const b of document.querySelectorAll('.control button'))b.disabled=false;
 }
}
function showRequests(items){
 const list=el('requests');list.replaceChildren();
 const states={pending:'待审批',creating:'正在创建',approved:'已批准 · 待领取',delivered:'已领取 · 待兑换',claimed:'已兑换 · 待确认',complete:'已兑换',expired:'已过期',conflict:'域名不可用',rejected:'已拒绝',review:'创建未确认 · 请人工核对',cancelled:'已取消',revoked:'已失效'};
 if(!items.length)row('requests','暂时没有连接申请');
 for(const {id,alias,host,created,state} of items){
  const line=document.createElement('div'),info=document.createElement('div');
  const title=document.createElement('strong'),name=document.createElement('p'),meta=document.createElement('p');
  title.textContent=alias;name.textContent=host;
  meta.textContent=new Date(created).toLocaleString()+' · '+states[state];
  info.append(title,name,meta);line.append(info);
  if(state==='pending'){
   for(const choice of ['reject','approve']){
    const b=document.createElement('button');
    b.textContent=choice==='approve'?'批准':'拒绝';
    if(choice==='approve')b.className='new-chat';
    b.onclick=()=>act('/admin/requests/'+choice,{id});line.append(b);
   }
  }
  list.append(line);
 }
}
function row(id,text,label,fn){
 const p=document.createElement('p');p.textContent=text;el(id).append(p);
 if(label){const b=document.createElement('button');b.textContent=label;b.onclick=fn;p.append(b)}
}
async function load(){
 const version=++revision;
 const d=await call('/admin');
 if(version!==revision)return;
 showRequests(d.requests);
 el('version').textContent='POCKET ADMIN · '+d.version;
 el('counts').textContent=d.nodes.length+' 台登记设备 · '+d.nodes.filter(n=>n.state==='revoked').length+' 台已撤销';
 for(const id of ['nodes','builds','audit'])el(id).replaceChildren();
 if(!d.nodes.length)row('nodes','暂无登记设备');
 for(const {alias,host,state,expires} of d.nodes){
  const status={issued:expires>Date.now()?'邀请待使用':'邀请已过期',claimed:'已领取 · 连接未确认',pending:'配置未完成',revoked:'已撤销'}[state];
  row('nodes',alias+' · '+host+' · '+status,state!=='revoked'?'撤销':'',()=>{
   if(confirm('停止 '+host+' 的隧道路由，并使邀请失效。保留节点文件和账户。'))act('/admin/revoke',{host,confirm:host});
  });
  if(state==='issued')row('nodes','','重新签发',()=>{if(confirm('原邀请立即失效，继续？'))act('/admin/invite',{host,alias})});
 }
 if(!d.builds.length)row('builds','暂无待批准版本');
 for(const b of d.builds)row('builds',[b.version,b.platform,b.notes,'回退至 '+b.rollback,'SHA-256 '+b.sha256].join(' · '),'批准发行',()=>{
  if(confirm('确认将该构建写入私有发行清单？'))act('/admin/approve',{sha256:b.sha256});
 });
 for(const a of d.audit)row('audit',new Date(a.at).toLocaleString()+' '+a.action+' '+(a.ok?'成功':'失败'));
}
el('issue').onsubmit=e=>{e.preventDefault();if(confirm('确认创建此子域的 DNS 和独立 Tunnel？'))act('/admin/invite',Object.fromEntries(new FormData(e.target)))};
el('logout').onclick=()=>act('/auth/logout',{});
async function refresh(){
 try{await load()}catch{
  el('requests').textContent='暂时无法读取申请，请刷新后确认。';
  for(const id of ['nodes','builds','audit'])el(id).replaceChildren();
  el('counts').textContent='数据暂不可用';
 }
}
el('refresh').onclick=refresh;
setInterval(()=>{if(!document.hidden&&!working&&!el('issue').contains(document.activeElement))refresh()},15000);
refresh();
