'use strict';
async function initializeStation(node){
 const platform=node.platform==='linux'?'Linux':'Windows';
 const params=new URLSearchParams(location.hash.slice(1));
 const expected=params.get('node');
 if(typeof node.nodeId!=='string'||!uuid.test(node.nodeId)||!['win32','linux'].includes(node.platform)||params.has('node')&&(expected!==node.nodeId||params.get('os')!==node.platform)){
  $('node-name').textContent='已停止切换';
  listFeedback('设备身份已变化，请返回原节点重新验证。');
  return;
 }
 if(expected)history.replaceState(null,'','/');
 const label=node.name+' · '+platform+(globalThis.POCKET_RELAY_MODE?' · 加密中继':'');
 $('scope').textContent='本机 · '+node.workspaceCount+' 个授权目录';
 startCatalog(node.nodeId);
 function valid(origin){
  if(typeof origin!=='string')return false;
  try{const url=new URL(origin);return url.protocol==='https:'&&url.origin!==location.origin&&url.origin===origin}catch{return false}
 }
 $('node-name').textContent=$('chat-node').textContent=label;
 $('device').textContent=label;
 const endpoint=document.createElement('span');endpoint.className='device-endpoint';endpoint.textContent=location.host+' · '+node.build;$('device').append(endpoint);
 if(node.update)$('update').textContent='可用更新 '+node.update.version+' · 请在电脑端检查更新。';
 if(globalThis.POCKET_RELAY_MODE){const link=document.createElement('a');link.href='/connect.html';link.textContent='中继配对设置';device.after(link)}
 const key='devices:'+node.nodeId;
 const storageNote=document.createElement('p'),warnings=new Set();storageNote.setAttribute('role','status');storageNote.hidden=true;$('device').after(storageNote);
 let ephemeral=false;
 function warn(text){warnings.add(text);storageNote.hidden=false;storageNote.textContent=[...warnings].join('；');}
 function storageFailed(){ephemeral=true;warn('本地存储不可用，设备和设置仅在当前页面有效')}
 function read(k){if(ephemeral)return null;try{return localStorage.getItem(k)}catch{storageFailed();return null}}
 function write(k,value){if(ephemeral)return false;try{localStorage.setItem(k,value);if(localStorage.getItem(k)!==value)throw Error('storage write unavailable');return true}catch{storageFailed();return false}}
 function removeStored(k){if(ephemeral)return false;try{localStorage.removeItem(k);if(localStorage.getItem(k)!==null)throw Error('storage remove unavailable');return true}catch{storageFailed();return false}}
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
  const list=$('nodes');list.replaceChildren();
  for(const n of nodes){
   const entry=document.createElement('div');entry.className='device-entry';
   const head=document.createElement('div');head.className='device-entry-head';
   const title=document.createElement('strong');title.textContent=n.alias;
   const platform=document.createElement('span');platform.className='device-platform';platform.textContent=n.platform==='linux'?'Linux':'Windows';head.append(title,platform);
   const endpoint=document.createElement('div');endpoint.className='device-entry-endpoint';endpoint.textContent=n.origin;
   const status=document.createElement('p');status.className='device-entry-meta';status.textContent='状态未确认 · 上次验证 '+(n.at===null?'未知':new Date(n.at).toLocaleString());
   const actions=document.createElement('div');actions.className='device-entry-actions';
   const choose=document.createElement('button');choose.type='button';choose.className='device-switch';choose.textContent='切换';
   choose.onclick=()=>{
    write('recent:'+node.nodeId,n.origin);$('pair-status').textContent='正在切换至 '+n.alias+'，请在目标设备确认登录';location.assign(n.origin+'/#node='+n.nodeId+'&os='+n.platform);
   };
   const remove=document.createElement('button');remove.type='button';remove.className='device-remove';remove.textContent='移除快捷入口';
   remove.onclick=()=>{const index=nodes.indexOf(n);if(index<0)return;nodes.splice(index,1);const saved=save();if(saved&&read('recent:'+node.nodeId)===n.origin)removeStored('recent:'+node.nodeId);
    const choices=list.querySelectorAll('.device-switch');(choices[Math.min(index,choices.length-1)]||$('pair').elements.alias)?.focus()
   };
   actions.append(choose,remove);entry.append(head,endpoint,status,actions);list.append(entry);
  }
 }
 function save(){const saved=write(key,JSON.stringify(nodes));render();return saved}
 render();
 let pending=null;
 function pairResult(attempt,result){try{attempt.target.postMessage({type:'pocket-pair-result',nonce:attempt.nonce,result},attempt.origin)}catch{}}
 function clearPairPending(result){const attempt=pending;pending=null;if(attempt){clearInterval(attempt.watch);if(result)pairResult(attempt,result)}}
 function endPairPending(attempt,message,result='cancelled'){if(pending===attempt){clearPairPending(result);$('pair-status').textContent=message}}
 function checkPairPending(attempt){
  if(pending!==attempt)return;
  if(Date.now()>=attempt.expires){endPairPending(attempt,'设备验证已超时，请重新连接。','expired');return}
  try{if(attempt.target.closed)endPairPending(attempt,'验证窗口已关闭或连接中断，请重新连接。')}catch{}
 }
 window.addEventListener('pagehide',()=>{if(pending)endPairPending(pending,'验证已停止，请重新连接。')});
 $('pair').onsubmit=e=>{
  e.preventDefault();
  clearPairPending('cancelled');const d=Object.fromEntries(new FormData(e.target));let url;try{url=new URL(d.url)}catch{$('pair-status').textContent='请填写有效的 HTTPS 设备地址';return}
  if(typeof d.alias!=='string'||!d.alias.trim()||d.alias.length>48||!['win32','linux'].includes(d.platform)||url.protocol!=='https:'||url.username||url.password||url.origin===location.origin||url.href!==url.origin+'/'){
   $('pair-status').textContent='请填写另一台设备的 HTTPS 根地址';return;
  }
  const nonce=crypto.randomUUID();
  let target;try{target=window.open(url.origin+'/#pair='+encodeURIComponent(location.origin)+'&nonce='+nonce,'_blank')}catch{}
  if(!target){$('pair-status').textContent='请允许打开验证窗口';return}
  const attempt={target,nonce,origin:url.origin,alias:d.alias.trim(),platform:d.platform,expires:Date.now()+600000,watch:null};
  pending=attempt;attempt.watch=setInterval(()=>checkPairPending(attempt),1000);
  $('pair-status').textContent='请在新窗口登录并确认设备';
 };
 window.addEventListener('message',e=>{
  if(!pending?.target||e.data?.nonce!==pending.nonce||e.source!==pending.target||e.origin!==pending.origin||e.data?.platform!==pending.platform||typeof e.data?.nodeId!=='string'||!uuid.test(e.data.nodeId)||e.data.nodeId.toLowerCase()===node.nodeId.toLowerCase())return;
  if(Date.now()>=pending.expires){endPairPending(pending,'设备验证已超时，请重新连接。','expired');return}
  const attempt=pending,{origin,alias,platform}=attempt;
  clearPairPending();
  if(nodes.some(n=>n.origin===origin||n.nodeId.toLowerCase()===e.data.nodeId.toLowerCase())){$('pair-status').textContent='设备已存在';pairResult(attempt,'duplicate');return}
  nodes.unshift({origin,alias,platform,nodeId:e.data.nodeId,at:Date.now()});const saved=save();
  $('pair-status').textContent=saved?'已验证并保存':'已验证，本次页面有效（本地存储不可用）';pairResult(attempt,saved?'accepted':'ephemeral');
 });
 if(location.hash.startsWith('#pair=')&&window.opener){
  const origin=params.get('pair'),nonce=params.get('nonce');
  history.replaceState(null,'','/');
  const opener=window.opener;
  if(valid(origin)&&uuid.test(nonce)&&confirm('向 '+origin+' 确认设备 '+label+' 的编号和平台？')){
   const result=document.createElement('p');result.className='pair-result';result.setAttribute('role','status');result.textContent='验证已发送，等待原设备确认…';$('devices').after(result);
   const messages={accepted:'原设备已确认添加，可以关闭此验证窗口。',ephemeral:'原设备已确认，本次页面有效。',duplicate:'原设备已保存此设备，无需重复添加。',cancelled:'原设备已结束此验证，请返回重新连接。',expired:'此验证已超时，请返回重新连接。'};
   let deadline;
   const cleanup=()=>{clearTimeout(deadline);window.removeEventListener('message',receive);window.removeEventListener('pagehide',onHide)};
   const onHide=()=>{result.textContent='验证已中断，请回原设备核查。';cleanup()};
   const receive=e=>{if(e.source!==opener||e.origin!==origin||e.data?.type!=='pocket-pair-result'||e.data.nonce!==nonce||!Object.hasOwn(messages,e.data.result))return;result.textContent=messages[e.data.result];cleanup()};
   window.addEventListener('message',receive);window.addEventListener('pagehide',onHide);
   deadline=setTimeout(()=>{result.textContent='验证结果尚未确认，请回原设备查看是否已添加。';cleanup()},12000);
   try{opener.postMessage({nonce,nodeId:node.nodeId,platform:node.platform},origin)}catch{result.textContent='无法发送验证，请返回原设备重新连接。';cleanup()}
  }
 }
 const validUsage=x=>x&&Number.isFinite(x.total)&&x.total>0&&Number.isFinite(x.used)&&x.used>=0&&x.used<=x.total;
 const usagePercent=x=>validUsage(x)?Math.round(100*x.used/x.total):null;
 function percent(x){const value=usagePercent(x);return value===null?'未知':value+'%'}
 const validPercent=x=>Number.isFinite(x)&&x>=0&&x<=100?x:null;
 const size=v=>(v/1073741824).toFixed(2);
 let metricFlight=null,metricExpiry=null,lastAlert='',verifiedUsage=null;
 function showAlert(text,tone='neutral'){const key=tone+':'+text;if(key!==lastAlert){$('alert').textContent=text;$('alert').dataset.tone=tone;lastAlert=key}}
 function metricRow(name,value,detail){
  const metric=document.createElement('div');metric.className='station-metric';metric.dataset.resource=name;
  const head=document.createElement('div');head.className='station-metric-head';
  const title=document.createElement('span');title.textContent=name;
  const valueText=document.createElement('strong');valueText.textContent=value===null?'未知':value+'%';
  head.append(title,valueText);metric.append(head);
  if(value!==null){
   const track=document.createElement('div'),fill=document.createElement('span');track.className='station-metric-track';track.setAttribute('aria-hidden','true');fill.style.width=value+'%';track.append(fill);metric.append(track);
  }else metric.dataset.tone='unknown';
  if(detail){const text=document.createElement('small');text.textContent=detail;metric.append(text)}
  $('metrics').append(metric);
 }
 const enabledThreshold=()=>!!threshold.value&&threshold.validity.valid;
 const monitored=['CPU','内存','磁盘'];
 function updateThresholdAlert(reading=!!metricFlight){
  const sample=verifiedUsage;
  const fresh=sample&&Math.abs(Date.now()-sample.sampledAt)<=120000;
  const enabled=enabledThreshold(),limit=Number(threshold.value);
  const high=enabled&&fresh?monitored.filter((_,i)=>sample.values[i]!==null&&sample.values[i]>=limit):[];
  for(const metric of $('metrics').querySelectorAll('.station-metric')){
   if(metric.dataset.tone==='warning')delete metric.dataset.tone;
   if(high.includes(metric.dataset.resource))metric.dataset.tone='warning';
  }
  if(!enabled){showAlert('');return true}
  if(!fresh){showAlert(reading?'正在核实采样，告警待核实':'采样不可用，告警待核实','unknown');return false}
  const unknown=sample.values.some(v=>v===null);
  showAlert(high.length?high.join('、')+' 使用率达到阈值'+(unknown?'；部分指标未知':''):unknown?'部分指标未知，告警待核实':'CPU、内存、磁盘当前低于阈值',high.length?'warning':unknown?'unknown':'normal');
  return true;
 }
 const threshold=$('threshold');
 threshold.value=read('threshold:'+node.nodeId)||'';if(!threshold.validity.valid)threshold.value='';
 threshold.onchange=()=>{
  if(!threshold.reportValidity())return;
  write('threshold:'+node.nodeId,threshold.value);if(!updateThresholdAlert())refresh();
 };
 function cancelMetricRead(){const token=metricFlight;metricFlight=null;if(token){clearTimeout(token.timer);token.controller.abort()}}
 function metricUnavailable(networkOffline=false,reading=false){
  clearTimeout(metricExpiry);metricExpiry=null;verifiedUsage=null;
  $('node-name').textContent=label+(networkOffline?' · 网络离线，节点状态未知':' · 状态未知');
  $('summary').textContent=$('sample').textContent=networkOffline?'本机网络离线，节点状态待核实':'采样过期或不可用';
  $('metrics').replaceChildren();updateThresholdAlert(reading);
 }
 function scheduleMetricExpiry(sample){
  clearTimeout(metricExpiry);
  const delay=Math.max(1,sample.sampledAt+120001-Date.now());
  metricExpiry=setTimeout(()=>{if(verifiedUsage!==sample)return;
   if(Math.abs(Date.now()-sample.sampledAt)>120000)metricUnavailable(!navigator.onLine,!!metricFlight);
   else scheduleMetricExpiry(sample)
  },delay)
 }
 async function refresh(){
  if(document.hidden||metricFlight)return;
  if(!navigator.onLine){metricUnavailable(true);return}
  if(verifiedUsage&&Math.abs(Date.now()-verifiedUsage.sampledAt)>120000)metricUnavailable(false);
  const controller=new AbortController(),token={controller,timer:null};
  token.timer=setTimeout(()=>{if(metricFlight===token){cancelMetricRead();metricUnavailable(!navigator.onLine,false)}},10000);
  metricFlight=token;updateThresholdAlert();
  try{
   const m=await api('/api/metrics',{signal:controller.signal});
   if(metricFlight!==token||controller.signal.aborted||!navigator.onLine)return;
   if(m?.nodeId!==node.nodeId||!Number.isSafeInteger(m.sampledAt)||m.sampledAt<=0||Math.abs(Date.now()-m.sampledAt)>120000)throw Error('无法确认采样');
   const cpu=validPercent(m.cpu),memory=usagePercent(m.memory),disk=usagePercent(m.disk);
   const memoryEstimated=m.memory?.estimated===true;
   const cpuText=cpu===null?'未知':cpu+'%',values=[cpu,memoryEstimated?null:memory,disk];
   $('node-name').textContent=label+' · 在线';
   $('summary').textContent='CPU '+cpuText+' · 内存 '+(memoryEstimated&&memory!==null?'约':'')+percent(m.memory)+' · 磁盘 '+percent(m.disk);
   $('sample').textContent='采样于 '+new Date(m.sampledAt).toLocaleString();
   verifiedUsage={sampledAt:m.sampledAt,values};scheduleMetricExpiry(verifiedUsage);
   $('metrics').replaceChildren();
   const codex=typeof m.codex==='string'?m.codex:'未知',running=Number.isSafeInteger(m.running)&&m.running>=0?m.running:'未知',uptime=Number.isFinite(m.uptime)&&m.uptime>=0?Math.floor(m.uptime/3600)+' 小时':'未知';
   row('metrics','Pocket 在线 · Codex '+codex+' · '+running+' 个运行任务').className='station-metric-summary';
   metricRow('CPU',cpu,'已开机 '+uptime);
   for(const [k,x] of [['内存',m.memory],['磁盘',m.disk]])metricRow(k,usagePercent(x),validUsage(x)?size(x.used)+' / '+size(x.total)+' GiB'+(k==='内存'&&memoryEstimated?' · 估算（未扣除可回收缓存）':''):'采样不可用');
   if(m.swap===null&&platform==='Windows')row('metrics','Swap · 不适用').className='station-metric-secondary';
   else if(m.swap?.total===0&&m.swap?.used===0)row('metrics','Swap · 未配置').className='station-metric-secondary';
   else metricRow('Swap',usagePercent(m.swap),validUsage(m.swap)?size(m.swap.used)+' / '+size(m.swap.total)+' GiB':'采样不可用');
   updateThresholdAlert();
  }catch{if(metricFlight===token)metricUnavailable(!navigator.onLine,false)}
  finally{clearTimeout(token.timer);if(metricFlight===token)metricFlight=null}
 }
 const post=(route,d={},signal)=>api('/auth/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d),signal});
 const emptyAck=result=>!!result&&typeof result==='object'&&!Array.isArray(result)&&Object.keys(result).length===0;
 const recoveryAck=result=>!!result&&typeof result==='object'&&!Array.isArray(result)&&Object.keys(result).length===1&&typeof result.recovery==='string'&&/^[A-Za-z0-9_-]{22}$/.test(result.recovery);
 async function postDeadline(route,data,controller){
  let timer;
  const expired=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Account operation deadline'))},45000)});
  try{return await Promise.race([post(route,data,controller.signal),expired])}finally{clearTimeout(timer)}
 }
 const panel=$('panel'),sessionList=$('sessions'),sessionAction=document.createElement('p');sessionAction.id='sessions-action';sessionAction.setAttribute('role','status');sessionList.before(sessionAction);
 let sessionRead=null,sessionBusy=false,lastRevoke=null,changeBusy=false,changeUnknown=false,logoutState='';const changeForm=$('change');const confirmedRevoked=new Set(),unknownRevokes=new Set();
 function cancelSessionRead(){const old=sessionRead;sessionRead=null;if(old){clearTimeout(old.timer);old.controller.abort();old.cancel();}}
 function sessionFeedback(text,retry=false){sessionList.replaceChildren();const p=document.createElement('p');p.textContent=text;sessionList.append(p);if(retry){const b=document.createElement('button');b.type='button';b.textContent='重试';b.onclick=()=>sessions(true);sessionList.append(b);}}
 function syncChangeControls(){for(const input of changeForm.elements)input.disabled=changeBusy||changeUnknown||sessionBusy||!!logoutState;$('logout').disabled=changeBusy||sessionBusy||!!logoutState;}
 function syncSessionButtons(){for(const b of sessionList.querySelectorAll('.session-revoke'))b.disabled=sessionBusy||!!sessionRead||changeBusy||!!logoutState;syncChangeControls();}
 async function revokeSession(s,button){
  if(!panel.open||sessionBusy||changeBusy||logoutState||s.current||confirmedRevoked.has(s.id)||!sessionList.contains(button)||sessionRead)return;if(unknownRevokes.has(s.id)&&!confirm('上次撤销结果尚未确认。是否再次撤销此登录设备？'))return;sessionBusy=true;lastRevoke={id:s.id,state:'pending'};sessionAction.textContent='正在撤销登录设备…';syncSessionButtons();
  const controller=new AbortController();
  try{const result=await postDeadline('revoke',{id:s.id},controller);if(!emptyAck(result))throw Error('撤销响应未确认');lastRevoke.state='confirmed';confirmedRevoked.add(s.id);unknownRevokes.delete(s.id);sessionAction.textContent='已撤销该登录设备。';}
  catch(e){lastRevoke.state=controller.signal.aborted||!Number.isInteger(e.status)||e.status>=500||e.status===408?'unknown':'failed';if(lastRevoke.state==='unknown')unknownRevokes.add(s.id);sessionAction.textContent=lastRevoke.state==='unknown'?'撤销结果待核对，未重新提交。':e.message;}
  finally{sessionBusy=false;if(panel.open)await sessions(true);}
 }
 async function sessions(force=false){
  if(!panel.open||logoutState==='pending')return;if(sessionRead){if(!force)return;cancelSessionRead();}
  const controller=new AbortController(),flight={controller,timer:null,cancel:null};
   const cancelled=new Promise((_,reject)=>{flight.cancel=()=>reject(Error('Session read cancelled'))});
   flight.timer=setTimeout(()=>{controller.abort();flight.cancel()},12000);sessionRead=flight;const current=()=>panel.open&&sessionRead===flight;
  sessionFeedback('正在读取登录设备…');
  try{const list=await Promise.race([api('/auth/sessions',{signal:controller.signal}),cancelled]);if(!current())return;
   if(!Array.isArray(list)||list.some(s=>typeof s?.id!=='string'||!s.id||!Number.isFinite(new Date(s.created).getTime())||![0,1,true,false].includes(s.current))||new Set(list.map(s=>s.id)).size!==list.length)throw Error('登录设备数据无效');
   const ids=new Set(list.map(s=>s.id));for(const id of unknownRevokes)if(!ids.has(id)){unknownRevokes.delete(id);confirmedRevoked.add(id);if(lastRevoke?.id===id){lastRevoke.state='confirmed';lastRevoke.verified=true;}}
   sessionList.replaceChildren();if(!list.length)sessionFeedback('暂无登录设备。');
   for(const s of list){const p=document.createElement('p');p.textContent=new Date(s.created).toLocaleString();if(s.current){p.append(document.createTextNode(' · 当前登录'));}else if(confirmedRevoked.has(s.id)){p.append(document.createTextNode(' · 撤销已确认，列表待核对'));}else{const b=document.createElement('button');b.type='button';b.className='session-revoke';b.textContent=unknownRevokes.has(s.id)?'再次撤销':'撤销';b.disabled=sessionBusy||changeBusy||!!logoutState;b.onclick=()=>revokeSession(s,b);p.append(b)}sessionList.append(p);}
   if(lastRevoke?.state==='unknown')sessionAction.textContent='撤销结果待核对，当前列表仍显示该设备；请先刷新核对。';
   else if(lastRevoke?.state==='confirmed')sessionAction.textContent=ids.has(lastRevoke.id)?'撤销已确认，列表仍待核对。':(lastRevoke.verified?'已核验：该登录设备已撤销。':'已撤销该登录设备。');
   if(list.some(s=>confirmedRevoked.has(s.id)||unknownRevokes.has(s.id))){const retry=document.createElement('button');retry.type='button';retry.textContent='刷新核对';retry.onclick=()=>sessions(true);sessionList.append(retry);}
  }catch(e){if(current())sessionFeedback(controller.signal.aborted?'登录设备读取超时。':'暂时无法读取登录设备。',true);}
  finally{clearTimeout(flight.timer);if(current()){sessionRead=null;syncSessionButtons();}}
 }
 $('devices').disabled=false;
 $('devices').onclick=()=>{if(!panel.open){panel.showModal();sessions(true);refresh()}};
 $('close-panel').onclick=()=>panel.close();panel.addEventListener('close',()=>{if(!panel.open)cancelSessionRead()});
 function recoveryFallback(code){
  const section=document.createElement('section');section.id='change-recovery-fallback';section.className='stack';const title=document.createElement('p');title.textContent='密码已修改。请保存仅此时显示的新恢复码，旧码已失效。';const field=document.createElement('input');field.readOnly=true;field.value=code;field.autocomplete='off';field.spellcheck=false;field.setAttribute('aria-label','恢复码');const copy=document.createElement('button'),done=document.createElement('button'),status=document.createElement('p');copy.type=done.type='button';copy.textContent='复制恢复码';done.textContent='已保存';done.className='new-chat';status.setAttribute('role','status');section.append(title,field,copy,done,status);$('notice').after(section);
  if(!panel.open)panel.showModal();section.scrollIntoView({block:'nearest'});copy.onclick=async()=>{try{await navigator.clipboard.writeText(field.value);status.textContent='已复制，请保存到安全位置。'}catch{field.select();status.textContent='请手动复制。'}};
  return new Promise(resolve=>{done.onclick=()=>{field.value='';code='';section.remove();resolve()}});
 }
 changeForm.onsubmit=async e=>{
  e.preventDefault();if(changeBusy||changeUnknown||sessionBusy||logoutState)return;const fields=Object.fromEntries(new FormData(changeForm));changeBusy=true;cancelSessionRead();syncSessionButtons();$('notice').textContent='正在修改密码…';
  const controller=new AbortController();let result;
  try{
   try{result=await postDeadline('change',fields,controller);if(!recoveryAck(result))throw Error('改密响应未确认')}catch(err){if(controller.signal.aborted||!Number.isInteger(err.status)||err.status>=500||err.status===408){changeUnknown=true;changeForm.reset();$('notice').textContent='改密结果待核对，请重新登录确认。未重新提交。';}else $('notice').textContent=err.message;return;}finally{fields.old=fields.password='';}
   changeForm.reset();lastRevoke=null;sessionAction.textContent='';$('notice').textContent='密码已修改，旧登录已撤销。';
   try{await showRecovery(result.recovery)}catch{await recoveryFallback(result.recovery)}
  }finally{try{if(panel.open)await sessions(true)}finally{changeBusy=false;syncSessionButtons();}}
 };
 $('logout-check').onclick=()=>location.replace('/');
 $('logout').onclick=async()=>{
  if(logoutState||changeBusy||sessionBusy)return;
  logoutState='pending';cancelSessionRead();changeForm.reset();syncSessionButtons();$('notice').textContent='正在退出登录…';
  const controller=new AbortController();
  try{
   const result=await postDeadline('logout',{},controller);
   if(!emptyAck(result))throw Error('退出响应未确认');
   location.replace('/');
  }catch(e){
   if(e.status===401)return; // api() already navigates to login.
   if(controller.signal.aborted||!Number.isInteger(e.status)||e.status>=500||e.status===408){
    logoutState='unknown';$('notice').textContent='退出结果待核对，当前可能仍处于登录状态。请重新加载核对，未重新提交。';$('logout-check').hidden=false;
   }else{logoutState='';$('notice').textContent=e.message;}
  }finally{if(!logoutState){syncSessionButtons();if(panel.open)await sessions(true);}}
 };
 refresh();setInterval(refresh,60000);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelMetricRead();else refresh()});
 window.addEventListener('offline',()=>{cancelMetricRead();metricUnavailable(true)});
 window.addEventListener('online',refresh);
 window.addEventListener('pagehide',cancelMetricRead);
 window.addEventListener('pageshow',e=>{if(e.persisted)refresh()});
}
let stationBoot=null,stationBooted=false;
function stationBootFeedback(text){$('node-name').textContent=navigator.onLine?'设备未确认':'当前离线';listFeedback(text)}
function stopStationBoot(message){
 if(stationBooted)return;
 const token=stationBoot;stationBoot=null;if(token){clearTimeout(token.timer);token.controller.abort()}
 if(message)stationBootFeedback(message);
}
async function bootstrapStation(){
 if(stationBooted||stationBoot||document.hidden)return;
 if(!navigator.onLine){stationBootFeedback('当前离线，联网后自动重试');return}
 const controller=new AbortController(),token={controller};stationBoot=token;
 token.timer=setTimeout(()=>{if(stationBoot===token)stopStationBoot('连接超时，返回前台或联网后重试，也可刷新页面。')},15000);
 try{
  const node=await api('/api/node',{signal:controller.signal});if(stationBoot!==token)return;
  clearTimeout(token.timer);stationBoot=null;stationBooted=true;
  try{await initializeStation(node)}catch{stationBootFeedback('设备初始化失败，请刷新页面重试。')}
 }catch{if(stationBoot===token)stationBootFeedback(navigator.onLine?'连接失败，返回前台或联网后重试，也可刷新页面。':'当前离线，联网后自动重试')}
 finally{clearTimeout(token.timer);if(stationBoot===token)stationBoot=null}
}
document.addEventListener('visibilitychange',()=>document.hidden?stopStationBoot():bootstrapStation());window.addEventListener('offline',()=>stopStationBoot('当前离线，联网后自动重试'));window.addEventListener('online',bootstrapStation);window.addEventListener('pagehide',()=>stopStationBoot());window.addEventListener('pageshow',e=>{if(e.persisted)bootstrapStation()});
bootstrapStation();
