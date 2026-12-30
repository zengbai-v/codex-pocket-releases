'use strict';
const el=id=>document.getElementById(id);
async function call(path,d){
 const r=await fetch(path,d?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)}:{});
 if(r.status===401)location.reload();
 const data=await r.json();if(!r.ok)throw Error(data.error);return data;
}
async function act(path,d){
 try{
  const result=await call(path,d);
  if(result.code)prompt('一次性安装邀请，仅显示一次，有效期 1 小时。请通过安全渠道交付。',result.code);
  if(path==='/auth/logout')return location.reload();
  el('notice').textContent='操作已确认';await load();
 }catch(e){el('notice').textContent=e.message}
}
function row(id,text,label,fn){
 const p=document.createElement('p');p.textContent=text;el(id).append(p);
 if(label){const b=document.createElement('button');b.textContent=label;b.onclick=fn;p.append(b)}
}
async function load(){
 const d=await call('/admin');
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
load().catch(e=>el('notice').textContent=e.message);
