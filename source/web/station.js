'use strict';
(async()=>{
 const node=await api('/api/node'),platform=node.platform==='linux'?'Linux':'Windows';
 const params=new URLSearchParams(location.hash.slice(1));
 const expected=params.get('node');
 if(typeof node.nodeId!=='string'||!uuid.test(node.nodeId)||!['win32','linux'].includes(node.platform)||params.has('node')&&(expected!==node.nodeId||params.get('os')!==node.platform)){
  $('node-name').textContent='已停止切换';
  listFeedback('设备身份已变化，请返回原节点重新验证。');
  return;
 }
 if(expected)history.replaceState(null,'','/');
 const label=node.name+' · '+platform;
 $('scope').textContent='本机 · '+node.workspaceCount+' 个授权目录';
 startCatalog(node.nodeId);
 function valid(origin){
  if(typeof origin!=='string')return false;
  try{const url=new URL(origin);return url.protocol==='https:'&&url.origin!==location.origin&&url.origin===origin}catch{return false}
 }
 $('node-name').textContent=$('chat-node').textContent=label;
 $('device').textContent=label+' · '+location.host+' · '+node.build;
 if(node.update)$('update').textContent='可用版本 '+node.update.version+' · 请手动核对发行包并确认更新 '+(node.update.sha256||'');
 const key='devices:'+node.nodeId;
 const storageNote=document.createElement('p'),warnings=new Set();storageNote.setAttribute('role','status');storageNote.hidden=true;$('device').after(storageNote);
 let ephemeral=false;
 function warn(text){warnings.add(text);storageNote.hidden=false;storageNote.textContent=[...warnings].join('；');}
 function storageFailed(){ephemeral=true;warn('本地存储不可用，设备和设置仅在当前页面有效')}
 function read(k){if(ephemeral)return null;try{return localStorage.getItem(k)}catch{storageFailed();return null}}
 function write(k,value){if(ephemeral)return false;try{localStorage.setItem(k,value);if(localStorage.getItem(k)!==value)throw Error('storage write unavailable');return true}catch{storageFailed();return false}}
 function readNodes(){
  let raw;try{raw=JSON.parse(read(key)||'[]')}catch{raw=null}
  if(!Array.isArray(raw)){warn('设备记录格式无效，已忽略；请重新验证设备');return []}
  const records=[],bad=new Set();
  for(const n of raw){
   if(!n||typeof n!=='object'||!valid(n.origin)||typeof n.nodeId!=='string'||!uuid.test(n.nodeId)||n.nodeId.toLowerCase()===node.nodeId.toLowerCase()||!['win32','linux'].includes(n.platform)){warn('已忽略无效设备记录');continue}
   const alias=typeof n.alias==='string'&&n.alias.trim()&&n.alias.length<=48?n.alias.trim():n.origin;
   const at=Number.isFinite(n.at)&&n.at>0&&n.at<=Date.now()&&Number.isFinite(new Date(n.at).getTime())?n.at:null;
   const match=records.filter(x=>x.origin===n.origin||x.nodeId.toLowerCase()===n.nodeId.toLowerCase());
   if(match.some(x=>x.origin!==n.origin||x.nodeId!==n.nodeId||x.platform!==n.platform)){for(const x of match)bad.add(x);warn('已忽略身份冲突的设备记录');records.push({origin:n.origin,nodeId:n.nodeId,platform:n.platform,alias,at});bad.add(records.at(-1));continue}
   if(!match.length)records.push({origin:n.origin,nodeId:n.nodeId,platform:n.platform,alias,at});
  }
  return records.filter(n=>!bad.has(n));
 }
 const nodes=readNodes();
 const recent=read('recent:'+node.nodeId);
 nodes.sort((a,b)=>Number(b.origin===recent)-Number(a.origin===recent));
 function row(parent,text,action,handler){
  const p=document.createElement('p');p.textContent=text;
  if(action){
   const b=document.createElement('button');b.textContent=action;b.onclick=handler;p.append(b);
  }
  $(parent).append(p);
  return p;
 }
 function render(){
  $('nodes').replaceChildren();
  for(const n of nodes){
   const entry=row('nodes',n.alias+' · '+n.origin+' · 状态未确认 · 上次验证 '+(n.at===null?'未知':new Date(n.at).toLocaleString()),'切换',()=>{
    write('recent:'+node.nodeId,n.origin);$('pair-status').textContent='正在切换至 '+n.alias+'，请在目标设备确认登录';location.assign(n.origin+'/#node='+n.nodeId+'&os='+n.platform);
   });
   const actions=document.createElement('span');actions.className='bar';
   const remove=document.createElement('button');remove.textContent='移除快捷入口';
   remove.onclick=()=>{nodes.splice(nodes.indexOf(n),1);save()};
   actions.append(entry.lastChild,remove);entry.append(actions);
  }
 }
 function save(){const saved=write(key,JSON.stringify(nodes));render();return saved}
 render();
 let pending;
 $('pair').onsubmit=e=>{
  e.preventDefault();
  pending=null;const d=Object.fromEntries(new FormData(e.target));let url;try{url=new URL(d.url)}catch{$('pair-status').textContent='请填写有效的 HTTPS 设备地址';return}
  if(typeof d.alias!=='string'||!d.alias.trim()||d.alias.length>48||!['win32','linux'].includes(d.platform)||url.protocol!=='https:'||url.username||url.password||url.origin===location.origin||url.href!==url.origin+'/'){
   $('pair-status').textContent='请填写另一台设备的 HTTPS 根地址';return;
  }
  const nonce=crypto.randomUUID();
  const target=window.open(url.origin+'/#pair='+encodeURIComponent(location.origin)+'&nonce='+nonce,'_blank');
  pending={target,nonce,origin:url.origin,alias:d.alias.trim(),platform:d.platform};
  $('pair-status').textContent=target?'请在新窗口登录并确认设备':'请允许打开验证窗口';
 };
 window.addEventListener('message',e=>{
  if(!pending?.target||e.data?.nonce!==pending.nonce||e.source!==pending.target||e.origin!==pending.origin||e.data?.platform!==pending.platform||typeof e.data?.nodeId!=='string'||!uuid.test(e.data.nodeId)||e.data.nodeId.toLowerCase()===node.nodeId.toLowerCase())return;
  const {origin,alias,platform}=pending;
  pending=null;
  if(nodes.some(n=>n.origin===origin||n.nodeId.toLowerCase()===e.data.nodeId.toLowerCase())){$('pair-status').textContent='设备已存在';return}
  nodes.unshift({origin,alias,platform,nodeId:e.data.nodeId,at:Date.now()});const saved=save();
  $('pair-status').textContent=saved?'已验证并保存':'已验证，本次页面有效（本地存储不可用）';
 });
 if(location.hash.startsWith('#pair=')&&window.opener){
  const origin=params.get('pair'),nonce=params.get('nonce');
  history.replaceState(null,'','/');
  if(valid(origin)&&uuid.test(nonce)&&confirm('向 '+origin+' 确认设备 '+label+' 的编号和平台？'))window.opener.postMessage({nonce,nodeId:node.nodeId,platform:node.platform},origin);
 }
 function percent(x){return x?.total?Math.round(100*x.used/x.total)+'%':'未知'}
 const size=v=>(v/1073741824).toFixed(2);
 let loading=false,lastAlert='';
 const threshold=$('threshold');
 threshold.value=read('threshold:'+node.nodeId)||'';if(!threshold.validity.valid)threshold.value='';
 threshold.onchange=()=>{
  if(!threshold.reportValidity())return;
  write('threshold:'+node.nodeId,threshold.value);refresh();
 };
 async function refresh(){
  if(document.hidden||loading)return;
  loading=true;
  try{
   const m=await api('/api/metrics',{signal:AbortSignal.timeout(10000)});
   if(Date.now()-m.sampledAt>120000)throw Error('过期');
   $('node-name').textContent=label+' · 在线';
   $('summary').textContent='CPU '+(m.cpu==null?'未知':m.cpu+'%')+' · 内存 '+percent(m.memory)+' · 磁盘 '+percent(m.disk);
   $('sample').textContent='采样于 '+new Date(m.sampledAt).toLocaleString();
   const high=threshold.value&&threshold.validity.valid?['CPU','内存','磁盘'].filter((_,i)=>[m.cpu,parseInt(percent(m.memory)),parseInt(percent(m.disk))][i]>=Number(threshold.value)).join('、'):'';
   if(high!==lastAlert){$('alert').textContent=high?high+' 使用率达到阈值':threshold.value?'资源使用率已恢复':'';lastAlert=high}
   $('metrics').replaceChildren();
   row('metrics','Pocket 在线 · Codex '+m.codex+' · '+m.running+' 项运行中');
   row('metrics','CPU '+(m.cpu==null?'未知':m.cpu+'%')+' · 已开机 '+Math.floor(m.uptime/3600)+' 小时');
   for(const [k,x] of [['内存',m.memory],['磁盘',m.disk],['Swap',m.swap]])row('metrics',k+'   '+(x?.total?size(x.used)+' / '+size(x.total)+' GiB · '+percent(x):'不适用'));
  }catch{$('node-name').textContent=label+(navigator.onLine?' · 状态未知':' · 离线');$('summary').textContent=$('sample').textContent='采样过期或不可用';$('metrics').replaceChildren()}
  finally{loading=false}
 }
 const post=(route,d={})=>api('/auth/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});
 async function sessions(){
  const list=await api('/auth/sessions');$('sessions').replaceChildren();
  for(const s of list)row('sessions',new Date(s.created).toLocaleString(),s.current?'当前登录':'撤销',async()=>{
   if(!s.current){await post('revoke',{id:s.id});await sessions()}
  });
 }
 $('devices').disabled=false;
 $('devices').onclick=()=>{$('panel').showModal();sessions();refresh()};
 $('close-panel').onclick=()=>$('panel').close();
 $('change').onsubmit=async e=>{
  e.preventDefault();
  try{const d=await post('change',Object.fromEntries(new FormData(e.target)));e.target.reset();await showRecovery(d.recovery);await sessions()}
  catch(err){$('notice').textContent=err.message}
 };
 $('logout').onclick=async()=>{await post('logout');location.replace('/')};
 refresh();setInterval(refresh,60000);document.addEventListener('visibilitychange',refresh);
})().catch(()=>{
 $('node-name').textContent=navigator.onLine?'设备未确认':'当前离线';
 listFeedback('连接失败，请刷新页面重试');
});
