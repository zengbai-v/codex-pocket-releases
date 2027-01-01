'use strict';
const el=id=>document.getElementById(id);
async function call(path,d,signal){
 const r=await fetch(path,d?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d),signal}:{cache:'no-store',signal});
 if(signal?.aborted)throw Error('读取已取消');
 if(r.status===401){location.reload();throw Object.assign(Error('登录已失效'),{status:401})}
 let data;try{data=await r.json()}catch(e){if(signal?.aborted)throw e;if(!r.ok)throw Object.assign(Error('请求失败'),{status:r.status});throw e}if(signal?.aborted)throw Error('读取已取消');if(!r.ok)throw Object.assign(Error(data?.error||'请求失败'),{status:r.status});return data;
}
let working=false,revision=0,readFlight=null,adminVerified=false,unknownOutcome=false,unknownDetail='',unknownKey='',verifiedNodes=[];
const unknownActions=new Map();
const requestStates={pending:'待审批',creating:'正在创建',approved:'已批准 · 待领取',delivered:'已领取 · 待兑换',claimed:'已兑换 · 待确认',complete:'已兑换',expired:'已过期',conflict:'域名不可用',rejected:'已拒绝',review:'创建未确认 · 请人工核对',cancelled:'已取消',revoked:'已失效'};
const nodeStates=new Set(['issued','claimed','pending','revoked']);
const nonempty=v=>typeof v==='string'&&!!v.trim();
const date=v=>Number.isSafeInteger(v)&&v>0&&Number.isFinite(new Date(v).getTime());
const hostKey=v=>typeof v==='string'&&v.length<=253&&/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(v)?v:'';
function uniqueList(items,key,valid){
 return Array.isArray(items)&&items.every(x=>x&&valid(x))&&new Set(items.map(key)).size===items.length;
}
function validAdminData(d){
 return !!d&&nonempty(d.version)&&
  uniqueList(d.requests,x=>x.id,x=>nonempty(x.id)&&nonempty(x.alias)&&!!hostKey(x.host)&&date(x.created)&&Object.hasOwn(requestStates,x.state))&&
  uniqueList(d.nodes,x=>hostKey(x.host),x=>nonempty(x.alias)&&!!hostKey(x.host)&&nodeStates.has(x.state)&&(x.state==='issued'?date(x.expires):x.expires==null||date(x.expires)))&&
  uniqueList(d.builds,x=>x.sha256,x=>typeof x.sha256==='string'&&/^[a-f0-9]{64}$/.test(x.sha256)&&typeof x.version==='string'&&/^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/.test(x.version)&&['win32','linux'].includes(x.platform))&&
  Array.isArray(d.audit)&&d.audit.every(x=>x&&date(x.at)&&nonempty(x.action)&&[0,1,true,false].includes(x.ok));
}

function validAck(path,result){
 if(!result||typeof result!=='object'||Array.isArray(result))return false;
 return path==='/admin/invite'?Object.keys(result).length===1&&typeof result.code==='string'&&/^[A-Za-z0-9_-]{43}$/.test(result.code):Object.keys(result).length===0;
}
function actionKey(path,d){if(path.startsWith('/admin/requests/'))return 'request:'+d.id;if(path==='/admin/invite'||path==='/admin/revoke')return 'host:'+String(d.host||'').trim().toLowerCase();if(path==='/admin/approve')return 'build:'+d.sha256;return '';}
function reconcileUnknown(d){for(const [key,action] of unknownActions){
 if(key.startsWith('request:')){const item=d.requests.find(x=>x.id===action.id);if(item&&['approved','delivered','claimed','complete','expired','conflict','rejected','cancelled','revoked'].includes(item.state))unknownActions.delete(key);}
 else if(key.startsWith('host:')){const item=d.nodes.find(x=>String(x.host).toLowerCase()===key.slice(5));if(item&&(action.path==='/admin/revoke'?item.state==='revoked':item.state==='issued'&&(!action.hadNode||item.expires!==action.beforeExpires)))unknownActions.delete(key);}
 // A build listing alone does not establish whether its publication was applied.
}}
function syncControls(){const issue=el('issue'),issueButton=issue.querySelector('button'),issueKey=actionKey('/admin/invite',{host:issue.elements.host.value});for(const b of document.querySelectorAll('.control button')){const conflict=unknownActions.has(b===issueButton?issueKey:b.dataset.actionKey);b.disabled=working||(!adminVerified&&b.id!=='refresh'&&b.id!=='logout')||conflict;if(conflict)b.title='此操作结果待核对，请勿重复提交。';else if(b.title==='此操作结果待核对，请勿重复提交。')b.title='';}}
function notice(text,tone='neutral'){const p=el('notice');if(p.textContent!==text)p.textContent=text;if(p.dataset.tone!==tone)p.dataset.tone=tone}
function showUnknown(){
 if(!unknownOutcome)return;
 if(adminVerified&&unknownKey&&!unknownActions.has(unknownKey)&&unknownActions.size===0){notice('已读取当前列表，相关目标已核对。未重新提交。','neutral');return}
 notice(unknownDetail+'。操作结果待核对，未重新提交。'+(adminVerified?'已读取当前列表，请以当前状态为准。仍待核对的目标不可重复提交。':'当前状态尚未核验，请先刷新再操作。'),'warning');
}
function cancelRead(){const old=readFlight;readFlight=null;if(old){clearTimeout(old.timer);old.controller.abort();old.cancel()}}
async function act(path,d){
 if(working)return;if(path!=='/auth/logout'&&!adminVerified){notice('请先刷新并核验管理状态。','warning');return;}const key=actionKey(path,d);if(unknownActions.has(key)){notice('此目标仍待核对，请勿重复提交。','warning');return;}
 const beforeNode=key.startsWith('host:')?verifiedNodes.find(n=>String(n.host).toLowerCase()===key.slice(5)):null;let leaving=false;unknownOutcome=false;unknownDetail='';unknownKey='';working=true;adminVerified=false;revision++;cancelRead();syncControls();
 notice(path==='/admin/requests/approve'?'正在为此设备创建隧道和域名…':'正在处理…');
 // A client wait deadline does not cancel a server-side mutation. Never resubmit here.
 const controller=new AbortController();let timer;
 const expired=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Admin operation deadline'))},90000)});
 try{
  const result=await Promise.race([call(path,d,controller.signal),expired]);
  if(!validAck(path,result))throw Error('管理操作响应未确认');
  if(path==='/admin/invite')prompt('一次性安装凭证，仅显示一次，有效期 1 小时。请通过安全渠道发送。',result.code);
  if(path==='/auth/logout'){leaving=true;location.reload();return;}
  notice(path==='/admin/requests/approve'?'已批准。请在 10 分钟内让申请设备领取邀请。':'操作已确认','success');
 }catch(e){if(e.status===401)leaving=true;else if(controller.signal.aborted||!Number.isInteger(e.status)||e.status>=500||e.status===408){unknownOutcome=true;unknownKey=key;if(key)unknownActions.set(key,{path,id:d.id,hadNode:!!beforeNode,beforeExpires:beforeNode?.expires});unknownDetail=controller.signal.aborted?'等待响应超时':e.status?e.message:'连接或响应未确认';showUnknown()}else notice(e.message,'error')}
 finally{clearTimeout(timer);try{if(!leaving)await refresh(true,true)}finally{working=false;if(!leaving){syncControls();showUnknown();}}}
}
function empty(id,text){const p=document.createElement('p');p.className='admin-empty';p.textContent=text;el(id).append(p)}
function entry(titleText,detailText,status,tone='neutral',metaText=''){
 const line=document.createElement('article'),info=document.createElement('div'),head=document.createElement('div'),title=document.createElement('strong'),badge=document.createElement('span'),detail=document.createElement('p'),actions=document.createElement('div');
 line.className='admin-row';info.className='admin-info';head.className='admin-row-head';title.textContent=titleText;badge.className='admin-badge';badge.dataset.tone=tone;badge.textContent=status;head.append(title,badge);
 detail.className='admin-detail';detail.textContent=detailText;info.append(head,detail);
 if(metaText){const meta=document.createElement('p');meta.className='admin-meta';meta.textContent=metaText;info.append(meta)}
 actions.className='admin-actions';line.append(info,actions);return {line,actions};
}
function action(actions,label,kind,fn,key){
 const b=document.createElement('button');b.type='button';b.textContent=label;b.className='admin-action admin-'+kind;b.onclick=fn;if(key)b.dataset.actionKey=key;actions.append(b);
}
const rowSignatures=new WeakMap();
function renderRows(id,items,keyFor,signatureFor,make,emptyText){
 const list=el(id),focus=document.activeElement;
 if(!items.length){if(list.children.length!==1||!list.firstElementChild.classList.contains('admin-empty')){list.replaceChildren();empty(id,emptyText)}return}
 const previous=new Map([...list.children].filter(row=>row.dataset.rowKey!==undefined).map(row=>[row.dataset.rowKey,row]));
 for(const [index,item] of items.entries()){
  const key=String(keyFor(item,index)),signature=signatureFor(item);
  let row=previous.get(key);
  if(!row||rowSignatures.get(row)!==signature){
   const next=make(item);next.dataset.rowKey=key;rowSignatures.set(next,signature);
   if(row)row.replaceWith(next);row=next;
  }
  const at=list.children[index];if(row!==at)list.insertBefore(row,at||null);
 }
 while(list.children.length>items.length)list.lastElementChild.remove();
 if(focus?.isConnected&&list.contains(focus)&&focus!==document.activeElement&&!focus.disabled)focus.focus({preventScroll:true});
}
function showRequests(items){
 renderRows('requests',items,x=>x.id,x=>JSON.stringify([x.alias,x.host,x.created,x.state,unknownActions.has('request:'+x.id)]),({id,alias,host,created,state})=>{
  const key='request:'+id,unknown=unknownActions.has(key),tone=unknown||['pending','creating','review'].includes(state)?'warning':['approved','delivered','claimed','complete'].includes(state)?'success':'neutral';
  const {line,actions}=entry(alias,host,unknown?'操作待核对':requestStates[state],tone,new Date(created).toLocaleString()+(unknown?' · '+requestStates[state]:''));
  if(state==='pending'){
   action(actions,'拒绝','danger',()=>act('/admin/requests/reject',{id}),key);
   action(actions,'批准','primary',()=>act('/admin/requests/approve',{id}),key);
  }
  return line;
 },'暂时没有连接申请');
}
async function load(flight){
 const d=await call('/admin',null,flight.controller.signal);
 if(readFlight!==flight||flight.version!==revision)return;
 if(!validAdminData(d))throw Error('管理数据格式无效');reconcileUnknown(d);verifiedNodes=d.nodes;showRequests(d.requests);
 el('version').textContent='POCKET ADMIN · '+d.version;
 el('counts').textContent=d.nodes.length+' 台登记设备 · '+d.nodes.filter(n=>n.state==='revoked').length+' 台已撤销';
 renderRows('nodes',d.nodes,x=>x.host,x=>JSON.stringify([x.alias,x.state,x.expires,x.expires>Date.now(),unknownActions.has(actionKey('/admin/revoke',x))]),({alias,host,state,expires})=>{
  const key=actionKey('/admin/revoke',{host}),unknown=unknownActions.has(key);
  const status={issued:expires>Date.now()?'邀请待使用':'邀请已过期',claimed:'已领取 · 连接未确认',pending:'配置未完成',revoked:'已撤销'}[state];
  const {line,actions}=entry(alias,host,unknown?'操作待核对':status,unknown||state==='pending'||state==='issued'&&expires<=Date.now()?'warning':'neutral',state==='issued'?'有效期至 '+new Date(expires).toLocaleString()+(unknown?' · '+status:''):unknown?status:'');
  if(state==='issued')action(actions,'重新签发','secondary',()=>{if(confirm('原邀请立即失效，继续？'))act('/admin/invite',{host,alias})},key);
  if(state!=='revoked')action(actions,'撤销','danger',()=>{if(confirm('停止 '+host+' 的隧道路由，并使邀请失效。保留节点文件和账户。'))act('/admin/revoke',{host,confirm:host})},key);
  return line;
 },'暂无登记设备');
 renderRows('builds',d.builds,x=>x.sha256,x=>JSON.stringify([x.version,x.platform,x.notes,x.rollback,unknownActions.has(actionKey('/admin/approve',x))]),b=>{
  const key=actionKey('/admin/approve',{sha256:b.sha256}),unknown=unknownActions.has(key);
  const {line,actions}=entry(b.version,[b.notes,'回退至 '+(b.rollback||'—')].filter(Boolean).join(' · '),unknown?'操作待核对':b.platform,unknown?'warning':'neutral','SHA-256 '+b.sha256);
  action(actions,'批准发行','primary',()=>{if(confirm('确认将该构建写入私有发行清单？'))act('/admin/approve',{sha256:b.sha256})},key);
  return line;
 },'暂无待批准版本');
 renderRows('audit',d.audit,(_,i)=>i,a=>JSON.stringify([a.at,a.action,a.ok]),a=>entry(a.action,'',a.ok?'成功':'失败',a.ok?'success':'error',new Date(a.at).toLocaleString()).line,'暂无管理记录');

}
el('issue').onsubmit=e=>{e.preventDefault();if(working||!adminVerified||unknownActions.has(actionKey('/admin/invite',{host:e.target.elements.host.value})))return;if(confirm('确认创建此子域的 DNS 和独立 Tunnel？'))act('/admin/invite',Object.fromEntries(new FormData(e.target)))};
el('issue').addEventListener('input',syncControls);
el('logout').onclick=()=>act('/auth/logout',{});
async function refresh(force=false,afterAction=false){
 if(working&&!afterAction)return;if(readFlight){if(!force)return;cancelRead();}
 const controller=new AbortController(),flight={version:++revision,controller,timer:null,cancel:null};
 const cancelled=new Promise((_,reject)=>{flight.cancel=()=>reject(Error('Admin read cancelled'))});
 flight.timer=setTimeout(()=>{controller.abort();flight.cancel()},12000);readFlight=flight;
 try{await Promise.race([load(flight),cancelled]);if(readFlight===flight&&flight.version===revision)adminVerified=true;}catch{if(readFlight!==flight||flight.version!==revision)return;adminVerified=false;
  el('requests').replaceChildren();empty('requests','暂时无法读取申请，请刷新后确认。');
  for(const id of ['nodes','builds','audit'])el(id).replaceChildren();
  el('counts').textContent='数据暂不可用';
 }finally{clearTimeout(flight.timer);if(readFlight===flight){readFlight=null;syncControls();showUnknown();}}
}
el('refresh').onclick=()=>refresh(true);
setInterval(()=>{if(!document.hidden&&!working&&!el('issue').contains(document.activeElement))refresh()},15000);
syncControls();refresh();
