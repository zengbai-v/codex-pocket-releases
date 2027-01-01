function inlineText(parent,text){const tokens=/(\*\*[^*\n]+\*\*|\x60[^\x60\n]+\x60)/g;let pos=0;for(const m of text.matchAll(tokens)){parent.append(document.createTextNode(text.slice(pos,m.index)));const el=document.createElement(m[0].startsWith('**')?'strong':'code');el.textContent=m[0].startsWith('**')?m[0].slice(2,-2):m[0].slice(1,-1);parent.append(el);pos=m.index+m[0].length}parent.append(document.createTextNode(text.slice(pos)))}
function codeBlock(lines){const box=document.createElement('div');box.className='code-box';const bar=document.createElement('div');bar.className='code-toolbar';const label=document.createElement('span');label.textContent='代码';const copy=document.createElement('button');copy.type='button';copy.textContent='复制';const pre=document.createElement('pre');pre.textContent=lines.join('\n');copy.onclick=async()=>{try{await navigator.clipboard.writeText(pre.textContent);copy.textContent='已复制';setTimeout(()=>copy.textContent='复制',1500)}catch{copy.textContent='请手动复制'}};bar.append(label,copy);box.append(bar,pre);return box}
function cells(line){return line.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(x=>x.trim())}
function addTable(div,headers,rows){const table=document.createElement('table');table.className='message-table';const head=document.createElement('thead'),body=document.createElement('tbody');function makeRow(values,tag){const tr=document.createElement('tr');for(const value of values){const cell=document.createElement(tag);inlineText(cell,value);tr.append(cell)}return tr}head.append(makeRow(headers,'th'));for(const values of rows)body.append(makeRow(values,'td'));table.append(head,body);div.append(table)}
function content(text){const div=document.createElement('div');div.className='message-text';const lines=text.split('\n');let code=null,plain=[];const flush=()=>{if(!plain.length)return;const chunk=document.createElement('div');chunk.className='text-chunk';plain.forEach((line,i)=>{if(i>0)chunk.append(document.createTextNode('\n'));const heading=line.match(/^#{1,4}\s+(.+)$/);if(heading){const h=document.createElement('span');h.className='md-heading';inlineText(h,heading[1]);chunk.append(h)}else inlineText(chunk,line)});div.append(chunk);plain=[]};
 for(let i=0;i<lines.length;i++){const line=lines[i];if(code!==null){if(/^ {0,3}\x60{3,}\s*$/.test(line)){div.append(codeBlock(code));code=null}else code.push(line);continue}if(/^ {0,3}\x60{3,}[^ \x60]*\s*$/.test(line)){flush();code=[];continue}if(line.includes('|')&&i+1<lines.length&&lines[i+1].includes('|')){const head=cells(line),sep=cells(lines[i+1]);if(head.length>=2&&head.length<=12&&head.length===sep.length&&sep.every(x=>/^:?-{3,}:?$/.test(x))){flush();const rows=[];i++;while(i+1<lines.length&&lines[i+1].includes('|')&&cells(lines[i+1]).length===head.length){rows.push(cells(lines[++i]))}addTable(div,head,rows);continue}}plain.push(line)}if(code!==null)div.append(codeBlock(code));flush();return div}

'use strict';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const x=document.createElement(tag);if(text!=null)x.textContent=text;if(cls)x.className=cls;return x};
const errorText={bridge_unavailable:'本机多 AI 未连接。请检查电脑并开启 Pocket 远程。',bridge_operation_failed:'本机操作失败，请查看多 AI 客户端。',bridge_response_too_large:'结果过长，请在电脑查看。',conversation_busy:'会话或任务正在处理。',model_or_configuration_unavailable:'模型或本机配置不可用，请在电脑检查。',request_uncertain:'提交结果暂未确认，请刷新查看，不会自动重发。',request_conflict:'请求编号冲突，请刷新。',plan_not_available:'计划已变化或超出远程显示范围，请刷新或在电脑确认。',artifact_unavailable:'成果文件已变化、超出下载范围或原项目不可用，请在电脑核对。',not_found:'会话已不存在。',invalid_input:'请检查输入。'};
const stateLabel=s=>({pending:"等待",planning:"生成计划中",awaiting_approval:"待审批",running:"运行中",done:"已完成",error:"失败",cancelled:"已取消",working:"执行中",completing:"交付中",approved:"已批准"})[s]||s||"未知";
function notice(text){$('notice').textContent=text||'';}
function operationError(code,message){return Object.assign(Error(message||errorText[code]||'请求失败，请在电脑查看。'),{code});}
async function call(method,params={},requestId=false,signal){
 try{
  const r=await fetch('/api/multi-ai',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({method,params:requestId?{...params,requestId}:params}),cache:'no-store',signal});
  if(signal?.aborted)throw Error('读取已取消');
  if(r.status===401){location.replace('/');throw operationError('auth_required','请重新登录');}
  let d;try{d=await r.json()}catch{throw Error('无法读取本机响应。')}
  if(signal?.aborted)throw Error('读取已取消');
  if(!r.ok)throw operationError(typeof d?.error==='string'?d.error:requestId?'request_uncertain':'bridge_unavailable');
  return d;
 }catch(e){if(requestId&&!e.code)throw operationError('request_uncertain');throw e}
}
// Some fetch/response implementations do not settle when their signal aborts.
function abortRace(controller,work){
 const signal=controller.signal;
 if(signal.aborted)return Promise.reject(Error('读取已取消'));
 let rejectAbort;const cancelled=new Promise((_,reject)=>{rejectAbort=reject;});
 const abort=()=>rejectAbort(Error('读取已取消'));
 signal.addEventListener('abort',abort,{once:true});
 return Promise.race([Promise.resolve().then(()=>{if(signal.aborted)throw Error('读取已取消');return work();}),cancelled]).finally(()=>signal.removeEventListener('abort',abort));
}
async function boundedCall(method,params,requestId,ms){
 const c=new AbortController(),timer=setTimeout(()=>c.abort(),ms);
 try{return await abortRace(c,()=>call(method,params,requestId,c.signal))}catch(e){if(requestId&&!e.code)throw operationError('request_uncertain');throw e}finally{clearTimeout(timer)}
}
const pendingOperations=new Map();
function operationKey(method,p){
 return JSON.stringify([method,p.kind||null,p.id||p.groupId||null,p.planMessageId||p.runId||null]);
}
const journalUuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i,journalHash=/^[0-9a-f]{64}$/;
const journalMethods=new Set(['send','cancel','create_group','start','approve','cancel_run']);
async function digestOperation(text){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
}
function createMultiAiJournal(idb,nodeId){
 if(typeof nodeId!=='string'||!journalUuid.test(nodeId))throw Error('节点身份未确认');
 function open(){
  return new Promise((resolve,reject)=>{
   const req=idb.open('pocket-multiai-outbox',1);let finished=false;
   const timer=setTimeout(()=>fail('待核查记录打开超时'),5000);
   function fail(message){if(finished)return;finished=true;clearTimeout(timer);reject(Error(message))}
   req.onupgradeneeded=()=>req.result.createObjectStore('pending');
   req.onsuccess=()=>{if(finished)req.result.close();else{finished=true;clearTimeout(timer);resolve(req.result)}};
   req.onerror=()=>fail('待核查记录无法读取');req.onblocked=()=>fail('待核查记录暂不可用');
  });
 }
 function validate(r){
  if(r===undefined)return null;
  if(!r||Object.keys(r).sort().join(',')!=='fingerprint,method,requestId,v'||r.v!==1||!journalMethods.has(r.method)||typeof r.requestId!=='string'||!journalUuid.test(r.requestId)||typeof r.fingerprint!=='string'||!journalHash.test(r.fingerprint))throw Error('待核查记录格式异常');
  return r;
 }
 async function transaction(scope,fn){
  if(typeof scope!=='string'||!journalHash.test(scope))throw Error('待核查范围异常');
  const db=await open(),key=nodeId+':'+scope;
  try{return await new Promise((resolve,reject)=>{
   const tx=db.transaction('pending','readwrite'),store=tx.objectStore('pending');let result,error;
   const timer=setTimeout(()=>{error=Error('待核查记录保存超时');try{tx.abort()}catch{reject(error)}},5000);
   tx.oncomplete=()=>{clearTimeout(timer);error?reject(error):resolve(result)};
   tx.onabort=()=>{clearTimeout(timer);reject(error||Error('待核查记录保存失败'))};
   const req=store.get(key);
   req.onsuccess=()=>{if(error)return;try{result=fn(validate(req.result),store,key)}catch(e){error=e;tx.abort()}};
  })}finally{db.close()}
 }
 const locks=globalThis.navigator?.locks;
 return {
  supportsLock:typeof locks?.request==='function',
  async exclusive(scope,fn){
   if(typeof scope!=='string'||!journalHash.test(scope))throw Error('待核查范围异常');
   if(!locks?.request)return {acquired:true,value:await fn()};
   return locks.request('pocket-multiai:'+nodeId+':'+scope,{mode:'exclusive',ifAvailable:true},async lock=>lock?{acquired:true,value:await fn()}:{acquired:false});
  },
  read(scope){return transaction(scope,prior=>prior)},
  claim(scope,method,fingerprint){
   if(!journalMethods.has(method)||typeof fingerprint!=='string'||!journalHash.test(fingerprint))throw Error('待核查参数异常');
   return transaction(scope,(prior,store,key)=>{
    if(prior){if(prior.method!==method)throw Error('待核查记录冲突');return {entry:prior,created:false}}
    const entry={v:1,method,requestId:crypto.randomUUID(),fingerprint};store.put(entry,key);return {entry,created:true};
   });
  },
  settle(scope,requestId){if(typeof requestId!=='string'||!journalUuid.test(requestId))throw Error('请求编号异常');return transaction(scope,(prior,store,key)=>{if(!prior)return true;if(prior.requestId!==requestId)return false;store.delete(key);return true})}
 };
}
let journalReady=null,journalLoading=null;
async function ensureJournal(){
 if(journalReady)return journalReady;if(journalLoading)return journalLoading;
 const c=new AbortController(),timer=setTimeout(()=>c.abort(),12000);
 const loading=abortRace(c,async()=>{
  const r=await fetch('/api/node',{cache:'no-store',signal:c.signal});if(!r.ok)throw Error('节点身份未确认');
  const info=await r.json();if(c.signal.aborted||typeof info?.nodeId!=='string'||!journalUuid.test(info.nodeId))throw Error('节点身份未确认');
  const journal=createMultiAiJournal(indexedDB,info.nodeId);journalReady=journal;return journal;
 });journalLoading=loading;
 try{return await loading}finally{clearTimeout(timer);if(journalLoading===loading)journalLoading=null}
}
let directory={friends:[],groups:[]},active=null,connected=false,generation=0,busy=false,preparing=false,historyFlight=null,historyPaged=false,historyError='';
let latest=[],older=[],olderOffset=null,signature='',lastDirectory='';
let bridgeScoped=false,batchMode='unknown',activeBatchId=null;
function resetBatch(){batchMode='unknown';activeBatchId=null;}
function stopParams(){if(!activeAvailable()||batchMode==='unknown'||(batchMode==='scoped'&&!activeBatchId))return null;return batchMode==='scoped'?{...active,batchId:activeBatchId}:{...active};}
function groupLinkValid(){return active?.kind!=='group'||directory.groups.find(x=>x.id===active.id)?.projectLinkValid!==false;}
// Drafts stay in this page's memory. Object identity distinguishes even identical retyped text.
const drafts=new Map(),draftKey=target=>target?target.kind+':'+target.id:null;
function storeDraft(edited=false){const key=draftKey(active);if(!key)return;const text=$('input').value,old=drafts.get(key);if(!text){drafts.delete(key);return}if(edited||old?.text!==text)drafts.set(key,{text});}
function restoreDraft(){$('input').value=drafts.get(draftKey(active))?.text||'';}
$('input').oninput=()=>storeDraft(true);
function clearSentDraft(key,entry){if(drafts.get(key)!==entry)return;drafts.delete(key);if(draftKey(active)===key)restoreDraft();}
function memberName(id){return directory.friends.find(f=>f.id===id)?.name|| (id==='me'?'我':'AI');}
function renderDirectory(){
 const q=$('search').value.trim().toLowerCase(), root=$('directory');root.replaceChildren();if(!connected)return;
 for(const [kind,label,list] of [['direct','AI 好友',directory.friends],['group','群聊',directory.groups]]){
  root.append(el('h3',label,'ma-section'));const shown=list.filter(x=>!q||x.name.toLowerCase().includes(q)||String(x.model||'').toLowerCase().includes(q));
  if(!shown.length)root.append(el('p','暂无会话','ma-muted'));
  for(const t of shown){
   const button=el('button',null,'ma-item');button.type='button';button.classList.toggle('selected',active?.kind===kind&&active.id===t.id);
   const icon=el('span',kind==='group'?'群':Array.from(t.name||'AI')[0],'ma-avatar');const names=el('span',null,'ma-item-copy');names.append(el('strong',t.name),el('small',kind==='group'?(t.members.length+' 位成员 · '+(t.leaderId?memberName(t.leaderId)+' 组长':'未设组长')):(t.model||t.provider||'本地 AI')));
   button.append(icon,names,el('span','›','ma-chevron'));button.onclick=()=>select(kind,t);root.append(button);
  }
 }
}
let detectFlight=null;
function activeAvailable(){return !!active&&connected&&(active.kind==='group'?directory.groups:directory.friends).some(x=>x.id===active.id);}
function syncConnectionControls(){const enabled=activeAvailable()&&!busy&&!preparing,pending=active&&pendingOperations.get(operationKey('send',active));$('send').disabled=!enabled||(!pending&&!groupLinkValid())||!!pending?.checking;$('send').textContent=pending?'核查上次发送':'发送 ↑';$('stop').disabled=!enabled||!stopParams();$('newGroup').disabled=!connected||busy||preparing;$('startTask').disabled=!enabled||!groupLinkValid();$('runList').disabled=!activeAvailable();for(const b of $('messages').querySelectorAll('.plan .ma-actions button'))b.disabled=!enabled||!groupLinkValid();}
function bridgeState(online,data,unknown=false){
 const wasConnected=connected;connected=online;$('bridgeState').textContent=online?'本机在线':unknown?'连接待确认':'未连接';$('bridgeState').classList.toggle('online',online);$('offline').hidden=online;
 if(!online){bridgeScoped=false;resetBatch();directory={friends:[],groups:[]};lastDirectory='';renderDirectory();if(wasConnected){cancelHistory();cancelRuns();$('refreshRuns').disabled=true;}}
 else{const sig=JSON.stringify(data);directory=data;if(sig!==lastDirectory){lastDirectory=sig;renderDirectory();if(active)updateHeader();if(active&&!activeAvailable()){cancelHistory();cancelRuns();}}if(!runsView)$('refreshRuns').disabled=false;}
 syncConnectionControls();
 if(!wasConnected&&activeAvailable())void discoverPendingSend();
}
async function detect(force=false){
 if(detectFlight){if(!force)return;clearTimeout(detectFlight.timer);detectFlight.controller.abort();}
 const controller=new AbortController(),flight={controller,timer:setTimeout(()=>controller.abort(),12000)};detectFlight=flight;const current=()=>detectFlight===flight;
 try{await abortRace(controller,async()=>{const r=await fetch('/api/multi-ai/status',{cache:'no-store',signal:controller.signal});if(!current()||controller.signal.aborted)return;if(r.status===401){location.replace('/');return}const status=await r.json();if(!current()||controller.signal.aborted)return;if(!r.ok||status.available!==true){bridgeState(false,null,!r.ok||status.available!==false);return;}
  const data=await call('directory',{},false,controller.signal);if(!current()||controller.signal.aborted)return;if(!Array.isArray(data.friends)||!Array.isArray(data.groups))throw Error('目录不可用');const scoped=status.capabilities?.chatBatch===true;if(scoped!==bridgeScoped){bridgeScoped=scoped;cancelHistory(false)}bridgeState(true,data);});
 }catch(e){if(current())bridgeState(false,null,true);}
 finally{clearTimeout(flight.timer);if(current())detectFlight=null;}
}
function updateHeader(){
 if(!active)return;const t=(active.kind==='group'?directory.groups:directory.friends).find(x=>x.id===active.id);if(!t)return;
 $('chatTitle').textContent=t.name;$('chatMeta').textContent=active.kind==='group'?(t.members.length+' 位 AI 成员 · '+(t.projectLinkValid===false?'项目关联异常，请在电脑核对':t.hasProject?'已关联项目':'独立群聊')):(t.model||t.provider||'AI 好友');
 const group=active.kind==='group';$('startTask').hidden=$('runList').hidden=!group;$('memberPicker').hidden=!group;$('memberPicker').replaceChildren();
 if(group)for(const id of t.members){const b=el('button','@'+memberName(id),'ma-chip');b.type='button';b.onclick=()=>{$('input').value+=($('input').value.endsWith(' ')||!$('input').value?'':' ')+b.textContent+' ';storeDraft(true);$('input').focus()};$('memberPicker').append(b);}
}
async function select(kind,t){
 storeDraft();cancelHistory();closeRuns();active={kind,id:t.id};restoreDraft();generation++;latest=[];older=[];olderOffset=null;historyPaged=false;signature='';$('shell').classList.add('chat-open');$('composer').hidden=false;$('messages').replaceChildren(el('div','加载会话…','ma-empty'));notice('');updateHeader();renderDirectory();syncConnectionControls();void discoverPendingSend();await loadHistory(true);
}
$('back').onclick=()=>{storeDraft();cancelHistory();closeRuns();$('shell').classList.remove('chat-open');active=null;restoreDraft();generation++;latest=[];older=[];olderOffset=null;historyPaged=false;signature='';$('composer').hidden=true;renderDirectory();syncConnectionControls();notice('')};
function renderedMessage(m){return {id:String(m.id),role:m.role,author:memberName(m.senderId)+(m.status==='streaming'?' · 回复中':m.status==='error'?' · 失败':m.status==='awaiting_approval'?' · 待审批':''),text:m.content||'',truncated:!!m.truncated,plan:m.status==='awaiting_approval',approval:m.status==='awaiting_approval'&&active?.kind==='group'&&!m.truncated};}
function sameMessage(a,b){return !!a&&a.id===b.id&&a.role===b.role&&a.author===b.author&&a.text===b.text&&a.truncated===b.truncated&&a.plan===b.plan&&a.approval===b.approval;}
function patchMessage(b,state){
 const old=b?.renderState;if(sameMessage(old,state))return b;
 if(!b){b=el('article');b.dataset.messageId=state.id;b.append(el('small',null,'ma-author'));}
 if(!old||old.role!==state.role||old.plan!==state.plan)b.className='ma-bubble'+(state.role==='user'?' mine':'')+(state.plan?' plan':'');
 if(!old||old.author!==state.author)b.querySelector('.ma-author').textContent=state.author;
 if(!old||old.text!==state.text){const next=content(state.text),former=b.querySelector('.message-text');if(former)former.replaceWith(next);else b.querySelector('.ma-author').after(next);}
 if(!old||old.truncated!==state.truncated){b.querySelector('.ma-truncated')?.remove();if(state.truncated)b.querySelector('.message-text').after(el('small','内容过长，请在电脑查看完整内容。','ma-muted ma-truncated'));}
 if(!old||old.approval!==state.approval){b.querySelector('.ma-plan-actions')?.remove();if(state.approval){const actions=el('div',null,'ma-actions ma-plan-actions');for(const [label,approved] of [['退回修改',false],['批准计划',true]]){const button=el('button',label,approved?'ma-primary':'');button.type='button';button.onclick=()=>{if(button.isConnected&&b.renderState?.approval)approve({id:state.id},approved)};actions.append(button)}b.append(actions)}}
 b.renderState=state;return b;
}
function displayMessages(forceBottom=false,prepend=false){
 const all=[...new Map([...older,...latest].map(m=>[m.id,m])).values()].map(renderedMessage);
 if(signature&&signature.offset===olderOffset&&signature.rows.length===all.length&&all.every((m,i)=>sameMessage(signature.rows[i],m)))return;
 const box=$('messages'),near=box.scrollHeight-box.scrollTop-box.clientHeight<100,oldTop=box.scrollTop,oldHeight=box.scrollHeight,boxTop=box.getBoundingClientRect().top;
 const anchor=[...box.querySelectorAll('.ma-bubble')].find(x=>x.getBoundingClientRect().bottom>boxTop),anchorId=anchor?.dataset.messageId,anchorTop=anchor?.getBoundingClientRect().top;
 const existing=new Map([...box.querySelectorAll('.ma-bubble')].map(b=>[b.dataset.messageId,b])),desired=[];
 if(olderOffset!=null){let b=box.querySelector('.ma-older');if(!b){b=el('button','加载更早消息','ma-older');b.type='button';b.onclick=loadOlder}desired.push(b);}
 if(!all.length)desired.push(el('div','还没有消息，开始一段新的对话。','ma-empty'));
 for(const state of all)desired.push(patchMessage(existing.get(state.id),state));
 const wanted=new Set(desired);desired.forEach((node,i)=>{if(box.children[i]!==node)box.insertBefore(node,box.children[i]||null)});for(const node of [...box.children])if(!wanted.has(node))node.remove();signature={offset:olderOffset,rows:all};
 if(forceBottom||(!prepend&&near))box.scrollTop=box.scrollHeight;
 else{const same=anchorId!=null&&[...box.querySelectorAll('.ma-bubble')].find(x=>x.dataset.messageId===anchorId);if(same)box.scrollTop+=same.getBoundingClientRect().top-anchorTop;else box.scrollTop=prepend?oldTop+(box.scrollHeight-oldHeight):oldTop;}
 syncConnectionControls();
}
function cancelHistory(clearError=true){resetBatch();const flight=historyFlight;historyFlight=null;if(clearError)historyError='';if(flight){clearTimeout(flight.timer);flight.controller.abort();const more=$('messages').querySelector('.ma-older');if(more)more.disabled=false;}}
function nextHistoryOffset(value,offset){return Number.isSafeInteger(value)&&value>offset?value:null;}
async function loadPage(prepend=false,initial=false){
 if(!activeAvailable()||historyFlight||(prepend&&olderOffset==null))return;
 const offset=prepend?olderOffset:0,view=generation,controller=new AbortController();
 const flight={controller,timer:setTimeout(()=>controller.abort(),12000)};historyFlight=flight;
 const current=()=>historyFlight===flight&&view===generation;
 const more=$('messages').querySelector('.ma-older');if(prepend){if(more)more.disabled=true;notice('');}
 try{const target={...active,offset};const d=await abortRace(controller,()=>call('history',target,false,controller.signal));if(!current())return;
  if(!Array.isArray(d.messages))throw Error('无法读取本机会话。');
  const next=d.messages.length?nextHistoryOffset(d.nextOffset,offset):null;
  if(historyError&&$('notice').textContent===historyError)notice('');historyError='';
  if(prepend){older=[...new Map([...d.messages,...older].map(m=>[m.id,m])).values()];historyPaged=true;olderOffset=next;}
  else{latest=d.messages;if(!historyPaged)olderOffset=next;batchMode=bridgeScoped||Object.hasOwn(d,'batchId')?'scoped':'legacy';activeBatchId=batchMode==='scoped'&&typeof d.batchId==='string'&&d.batchId.trim()&&d.batchId.length<=100&&!/[\x00-\x1F\x7F]/.test(d.batchId)?d.batchId:null;}
  displayMessages(initial,prepend);syncConnectionControls();
 }catch(e){if(current()){if(!prepend){resetBatch();syncConnectionControls()}historyError=controller.signal.aborted?'历史请求超时，请重试。':e.message;notice(historyError);if(initial&&!latest.length&&!older.length)$('messages').replaceChildren(el('div','加载失败，稍后自动重试。','ma-empty'));}}
 finally{clearTimeout(flight.timer);if(current()){historyFlight=null;if(prepend&&more)more.disabled=false;}}
}
function loadHistory(initial=false){return loadPage(false,initial);}
function loadOlder(){return loadPage(true);}
const receiptErrors=new Set(['invalid_input','invalid_id','not_found','request_conflict','conversation_busy','model_or_configuration_unavailable','plan_not_available','artifact_unavailable','method_not_allowed','bridge_operation_failed']);
const knownPreSend=new Set(['bridge_unavailable','bridge_unauthorized','bridge_bad_request','database_unavailable','auth_required']);
function reportOperation(record,text){if(record.view===generation)notice(text);}
function isCurrentOperation(record){return pendingOperations.get(record.key)===record;}
function validOperationResult(method,r){
 return method==='send'||method==='approve'?r?.accepted===true:method==='create_group'?typeof r?.id==='string':method==='start'?r!=null:(method==='cancel'||method==='cancel_run')?typeof r==='boolean':true;
}
async function forgetOperation(record){
 let saved=true;try{saved=await record.journal.settle(record.scope,record.requestId)}catch{saved=false}
 if(isCurrentOperation(record))pendingOperations.delete(record.key);
 return saved;
}
async function completeOperation(record,result,late){
 if(!isCurrentOperation(record))return;
 const saved=await forgetOperation(record);reportOperation(record,(result===false&&record.method==='cancel'?'原回复已结束或已切换，不会停止下一次回复。':result===false&&record.method==='cancel_run'?'原任务已结束或不存在，未执行取消。':record.success)+(saved?'':'，本地待核查记录未清除，下次仍会核查原请求。'));syncConnectionControls();
 if(late){
  if(record.onLate)await record.onLate(result);
  else if(record.view===generation&&active)await loadHistory();
 }
}
async function finishReceiptError(record,error){
 // The native bridge saves pocket-<requestId> before asking the model. A provider
 // error can therefore mean the user message exists, even though no answer was started.
 if(record.method==='send'&&['model_or_configuration_unavailable','bridge_operation_failed'].includes(error.code)){
  let recorded=false;
  try{
   const [,kind,id]=JSON.parse(record.key),history=await boundedCall('history',{kind,id,offset:0},false,12000);
   const exact=history.messages?.find(m=>m.id==='pocket-'+record.requestId&&m.role==='user'&&m.senderId==='me'&&!m.truncated&&typeof m.content==='string');
   if(exact)recorded=await digestOperation(JSON.stringify(['send',{kind,id,content:exact.content}]))===record.fingerprint;
  }catch{}
  if(!isCurrentOperation(record))return;
  if(!recorded){record.phase='failed_unverified';reportOperation(record,'模型或本机操作失败，消息是否已记录仍未确认。请核对原会话，不要重复发送。');return}
  const saved=await forgetOperation(record);
  try{if(record.onLate)await record.onLate({accepted:true,recordedOnly:true});else if(record.view===generation&&active)await loadHistory()}catch{}
  reportOperation(record,'消息已记录，但模型或本机操作失败，请在电脑核对；无需重复发送。'+(saved?'':' 待核查记录未清除。'));
  return;
 }
 const saved=await forgetOperation(record);reportOperation(record,error.message+(saved?'':'；待核查记录未清除。'));
}
async function followOperation(record,poll=true){
 if(!isCurrentOperation(record)||record.checking)return;
 record.checking=true;syncConnectionControls();const end=performance.now()+150000;
 try{
  do{
   try{
    const r=await boundedCall('operation',{requestId:record.requestId},false,12000);
    if(!isCurrentOperation(record))return;
    if(r?.pending===true){record.phase='pending';reportOperation(record,'原请求已记录，正在等待结果…');}
    else if(validOperationResult(record.method,r)){await completeOperation(record,r,true);return}
    else{record.phase='unknown';reportOperation(record,errorText.request_uncertain);return}
   }catch(e){
    if(!isCurrentOperation(record))return;
    if(receiptErrors.has(e.code)){await finishReceiptError(record,e);return}
    record.phase=e.code==='request_uncertain'?'missing':'unknown';reportOperation(record,errorText.request_uncertain+' 再次点击可核查原请求。');return;
   }
   if(!poll||performance.now()>=end)return;
   await new Promise(r=>setTimeout(r,1800));
  }while(isCurrentOperation(record)&&performance.now()<end);
  if(isCurrentOperation(record))reportOperation(record,errorText.request_uncertain+' 再次点击可核查原请求。');
 }finally{record.checking=false;syncConnectionControls()}
}
async function dispatchOperation(record,late=false){
 if(busy||!connected||!isCurrentOperation(record))return null;
 busy=true;syncConnectionControls();
 try{
  const result=await boundedCall(record.method,record.params,record.requestId,45000);
  if(result?.pending===true){
   record.phase=result.requestId===record.requestId?'pending':'unknown';
   reportOperation(record,'已提交，正在核查原请求…');void followOperation(record);return result;
  }
  if(!validOperationResult(record.method,result))throw operationError('request_uncertain');
  await completeOperation(record,result,late);return result;
 }catch(e){
  if(!isCurrentOperation(record))return null;
  // A rejected repeat attempt says nothing about whether the original UUID was
  // executed. Only its exact receipt can settle the existing journal.
  if(late){record.phase='unknown';reportOperation(record,errorText.request_uncertain+' 正在核查原请求');void followOperation(record)}
  else if(knownPreSend.has(e.code)||receiptErrors.has(e.code)){await finishReceiptError(record,e)}
  else{record.phase='unknown';reportOperation(record,errorText.request_uncertain+' 正在核查原请求…');void followOperation(record)}
  return null;
 }finally{busy=false;syncConnectionControls()}
}
async function discoverPendingSend(){
 if(!active||!connected)return;
 const target={...active},view=generation,key=operationKey('send',target);
 let record=pendingOperations.get(key);
 if(!record){
  try{
   const journal=await ensureJournal(),scope=await digestOperation(key),entry=await journal.read(scope);
   if(view!==generation||!connected||!entry||entry.method!=='send')return;
   record=pendingOperations.get(key);
   if(!record){
    record={key,method:'send',journal,scope,fingerprint:entry.fingerprint,params:null,requestId:entry.requestId,success:'原消息已确认',view,onLate:null,checking:false,phase:'unknown'};
    pendingOperations.set(key,record);
   }
  }catch{return}
 }
 if(view!==generation||!isCurrentOperation(record))return;
 record.view=view;syncConnectionControls();
 if(!record.checking){reportOperation(record,'发现上次待核查发送记录，正在查询原请求。');await followOperation(record,false)}
}
async function mutate(method,params,success,onLate){
 if(busy||preparing||!connected)return null;
 const key=operationKey(method,params),signature=JSON.stringify(params),view=generation;
 let prior=pendingOperations.get(key),created=false,hydrated=false,fingerprint,result,attempted=false;
 if(prior?.checking){notice('正在核查原请求，请稍后。');return null}
 preparing=true;syncConnectionControls();
 try{
  const journal=await ensureJournal(),scope=await digestOperation(key);
  fingerprint=await digestOperation(JSON.stringify([method,params]));
  if(!prior){
   const locked=await journal.exclusive(scope,async()=>{
    const claim=await journal.claim(scope,method,fingerprint);created=claim.created;hydrated=!created;
    prior={key,method,journal,scope,fingerprint:claim.entry.fingerprint,params:created?JSON.parse(signature):null,requestId:claim.entry.requestId,success,view,onLate:created?onLate:null,checking:false,phase:created?'sending':'unknown'};
    pendingOperations.set(key,prior);
    if(created){
     if(!connected){await forgetOperation(prior);reportOperation(prior,errorText.bridge_unavailable+' 未提交。');return null}
     attempted=true;return dispatchOperation(prior);
    }
    return null;
   });
   if(!locked.acquired){if(view===generation)notice('另一窗口正在处理此操作，请稍后核查。');return null}
   result=locked.value;
  }
 }catch{
  if(attempted){if(isCurrentOperation(prior)){prior.phase='unknown';void followOperation(prior)}reportOperation(prior,errorText.request_uncertain)}
  else if(view===generation)notice('无法确认节点或保存待核查记录，未提交。');
  return null
 }
 finally{preparing=false;syncConnectionControls()}
 if(created)return result;
 prior.view=view;
 if(hydrated){reportOperation(prior,'已找到上次待核查操作，正在核查原请求。');void followOperation(prior);return null}
 await followOperation(prior,false);
 if(view!==generation||!isCurrentOperation(prior))return null;
 if(prior.phase==='pending'){void followOperation(prior);return null}
 if(!['missing','failed_unverified'].includes(prior.phase))return null;
 // A second tab may still be transmitting the original. Acquire the exact scope
 // before offering release/retry, then recheck receipt and journal ownership.
 let retried=false;
 const legacyWarning=prior.journal.supportsLock===false?'当前浏览器不支持跨窗口操作保护，请先关闭其他 Multi AI 窗口。\n\n':'';
 try{
  const locked=await prior.journal.exclusive(prior.scope,async()=>{
   const current=await prior.journal.read(prior.scope);
   if(!current||current.requestId!==prior.requestId){
    if(isCurrentOperation(prior))pendingOperations.delete(prior.key);
    reportOperation(prior,'待核查记录已在其他窗口变化，请重新核查。');syncConnectionControls();return;
   }
   await followOperation(prior,false);
   if(view!==generation||!isCurrentOperation(prior))return;
   if(prior.phase==='failed_unverified'){
    if(confirm(legacyWarning+'模型操作失败，但原消息是否已记录仍未确认。确定已核对原会话并解除保护？此次不会发送。')){
     const cleared=await forgetOperation(prior);reportOperation(prior,cleared?'已解除待核查记录。本次未提交，请再次点击发送。':'待核查记录已变化或无法清除，请重新核查。');syncConnectionControls();
    }
   }else if(prior.phase==='missing'){
    if(prior.fingerprint===fingerprint){
     if(confirm(legacyWarning+'上次操作仍未确认。确定已核对原会话，使用原请求编号手动重试？')){
      prior.params=JSON.parse(signature);prior.onLate=onLate||prior.onLate;retried=true;await dispatchOperation(prior,true);
     }
    }else if(confirm(legacyWarning+'上次操作仍未确认，当前内容与原请求不同。确定已在本机核对原操作并解除保护？此次不会发送。')){
     const cleared=await forgetOperation(prior);reportOperation(prior,cleared?'已解除待核查记录。本次未提交，请再次点击发送。':'待核查记录已变化或无法清除，请重新核查。');syncConnectionControls();
    }
   }
  });
  if(!locked.acquired)reportOperation(prior,'另一窗口正在处理此操作，请稍后核查。');
 }catch{
  if(retried){if(isCurrentOperation(prior)){prior.phase='unknown';void followOperation(prior)}reportOperation(prior,errorText.request_uncertain)}
  else reportOperation(prior,'无法核实待确认记录；本次未发起新操作。')
 }
 return null;
}
$('composer').onsubmit=async e=>{
 e.preventDefault();if(!activeAvailable()||busy)return;
 storeDraft();const target={...active},key=draftKey(target),entry=drafts.get(key),text=entry?.text.trim()||'',prior=pendingOperations.get(operationKey('send',target));if(!groupLinkValid()){if(prior){prior.view=generation;void followOperation(prior,false)}else notice('项目关联异常，请在电脑核对。');return;}if(!text){if(prior){prior.view=generation;void followOperation(prior,false)}return;}
 const view=generation,complete=async r=>{if(r?.accepted===true){clearSentDraft(key,entry);if(view===generation){if(r.mentioned?.length===0&&target.kind==='group')notice('群聊消息已记录，@成员后才会回复。');await loadHistory(true)}}};
 const r=await mutate('send',{...target,content:text},'已发送',complete);if(r?.accepted===true&&!prior)await complete(r);
};
$('stop').onclick=async()=>{const view=generation,params=stopParams();if(!params)return;const result=await mutate('cancel',params,'已请求停止');if(result!==null&&view===generation)await loadHistory()};
async function approve(m,approved){
 if(!activeAvailable()||active.kind!=='group'||!groupLinkValid())return;let feedback=null;
 if(approved){if(!confirm('批准此计划并开始执行？现有工具权限及模型费用规则仍适用。'))return}
 else{feedback=prompt('填写修改意见');if(!feedback?.trim())return}
 const view=generation;if(await mutate('approve',{groupId:active.id,planMessageId:m.id,approved,feedback},approved?'已批准':'已退回')&&view===generation)await loadHistory();
}
let groupEpoch=0,groupRevision=0,taskEpoch=0,taskRevision=0;
$('groupForm').addEventListener('input',()=>groupRevision++);$('groupForm').addEventListener('change',()=>groupRevision++);
$('taskForm').addEventListener('input',()=>taskRevision++);
$('newGroup').onclick=()=>{groupEpoch++;const box=$('groupMembers');box.replaceChildren();$('groupName').value='';for(const f of directory.friends){const l=el('label',null,'ma-member');const c=el('input');c.type='checkbox';c.value=f.id;c.onchange=refreshLeaders;l.append(c,document.createTextNode(f.name));box.append(l)}refreshLeaders();$('groupDialog').showModal()};
function selectedMembers(){return [...$('groupMembers').querySelectorAll(':checked')].map(x=>x.value)}
function refreshLeaders(){const select=$('groupLeader'),old=select.value;select.replaceChildren();for(const id of selectedMembers()){const option=el('option',memberName(id));option.value=id;select.append(option)}if([...select.options].some(x=>x.value===old))select.value=old}
async function finishGroup(g,token){
 if(!g?.id)return;
 const dialog=$('groupDialog'),same=()=>generation===token.view&&groupEpoch===token.epoch&&groupRevision===token.revision;
 const autoSelect=dialog.open&&same();if(autoSelect)dialog.close();
 // Directory is shared, but only the original unedited form may navigate the current chat.
 await detect(true);
 if(autoSelect&&same()&&!dialog.open&&connected&&directory.groups.some(x=>x.id===g.id))await select('group',g);
}
$('groupForm').onsubmit=async e=>{
 e.preventDefault();const token={view:generation,epoch:groupEpoch,revision:groupRevision};
 const g=await mutate('create_group',{name:$('groupName').value.trim(),memberIds:selectedMembers(),leaderId:$('groupLeader').value},'群聊已创建',r=>finishGroup(r,token));
 if(g?.id)await finishGroup(g,token);
};
$('startTask').onclick=()=>{if(activeAvailable()&&active.kind==='group'&&groupLinkValid()){taskEpoch++;$('taskPrompt').value='';$('taskDialog').showModal()}};
async function finishTask(result,token){
 if(!result)return;
 if(generation!==token.view||active?.kind!=='group'||active.id!==token.groupId)return;
 if($('taskDialog').open&&taskEpoch===token.epoch&&taskRevision===token.revision)$('taskDialog').close();
 await loadHistory();
}
$('taskForm').onsubmit=async e=>{
 e.preventDefault();if(!activeAvailable()||active.kind!=='group'||!groupLinkValid())return;
 const token={view:generation,epoch:taskEpoch,revision:taskRevision,groupId:active.id};
 const r=await mutate('start',{groupId:token.groupId,prompt:$('taskPrompt').value.trim()},'已提交，等待组长计划',result=>finishTask(result,token));
 if(r)await finishTask(r,token);
};
async function downloadArtifact(view,card,runId,a,button,status,listButton){
 if(!a.downloadable||!currentRuns(view,card)||button.disabled)return;
 if(view.download){status.textContent='请等待当前成果读取完毕。';view.download.waiting.add(status);return;}
 const token={waiting:new Set()};view.download=token;button.disabled=listButton.disabled=true;button.setAttribute('aria-busy','true');
 const current=()=>currentRuns(view,card)&&button.isConnected&&view.download===token;
 const CHUNK=512*1024,MAX=32*1024*1024,total=a.bytes;
 try{
  if(!Number.isSafeInteger(total)||total<0||total>MAX)throw Error('成果大小无效，请刷新列表。');
  let offset=0,expected='',parts=[];status.textContent='读取 0% · 关闭或刷新将取消';
  do{const r=await readRun(view,'artifact_chunk',{groupId:view.gid,runId,artifactId:a.id,offset});if(!current())return;
   if(r.name!==a.name||r.offset!==offset||r.total!==total||typeof r.sha256!=='string'||!/^[a-f0-9]{64}$/.test(r.sha256)||(expected&&r.sha256!==expected)||typeof r.chunk!=='string')throw Error('成果校验不一致，请刷新列表。');
   expected=r.sha256;const part=Uint8Array.from(atob(r.chunk),c=>c.charCodeAt(0)),end=offset+part.length;
   if(part.length!==Math.min(CHUNK,total-offset)||(end<total?r.nextOffset!==end:r.nextOffset!==null))throw Error('成果分片不完整，请重试。');
   parts.push(part);offset=r.nextOffset;status.textContent='读取 '+(total?Math.floor(end*100/total):100)+'% · 关闭或刷新将取消';
  }while(offset!==null);
  const blob=new Blob(parts);if(blob.size!==total)throw Error('成果文件不完整');
  const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('');
  if(!current())return;if(actual!==expected)throw Error('成果校验失败');
  const url=URL.createObjectURL(blob),link=el('a');link.href=url;link.download=a.name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);status.textContent='已校验，已发起下载。';
 }catch(e){if(current())status.textContent=e.message;}
 finally{if(view.download===token){view.download=null;if(currentRuns(view,card)){button.disabled=false;listButton.disabled=false;button.removeAttribute('aria-busy');for(const other of token.waiting)if(other.textContent==='请等待当前成果读取完毕。')other.textContent='';}}}
}
let runsView=null;
function cancelRuns(){const old=runsView;runsView=null;if(old)for(const controller of old.reads)controller.abort();$('refreshRuns').disabled=false;}
function closeRuns(){cancelRuns();if($('runsDialog').open)$('runsDialog').close();}
function currentRuns(view,card){return activeAvailable()&&runsView===view&&view.generation===generation&&active?.kind==='group'&&active.id===view.gid&&$('runsDialog').open&&(!card||card.isConnected);}
async function readRun(view,method,params){const controller=new AbortController();view.reads.add(controller);const timer=setTimeout(()=>controller.abort(),12000);try{const d=await abortRace(controller,()=>call(method,params,false,controller.signal));if(method==='runs'||method==='tasks'||method==='artifacts'){if(!Array.isArray(d))throw Error('无法确认任务列表，请刷新重试。');const ids=new Set();for(const row of d){if(!row||typeof row.id!=='string'||!row.id.trim()||ids.has(row.id)||(method==='runs'&&Object.hasOwn(row,'groupId')&&row.groupId!==params.groupId))throw Error('任务列表内容未确认，请刷新重试。');ids.add(row.id);}}return d}catch(e){if(controller.signal.aborted)throw Error('任务读取超时，请重试。');throw e}finally{clearTimeout(timer);view.reads.delete(controller);}}
function detailButton(view,card,label,method,params,cls,render){
 const button=el('button',label),errorClass=method==='tasks'?'ma-task-error':'ma-artifact-error';button.type='button';
 button.onclick=async()=>{if(!currentRuns(view,card)||button.disabled)return;button.disabled=true;card.querySelector('.'+errorClass)?.remove();
  try{const data=await readRun(view,method,params);if(!currentRuns(view,card))return;const subtree=render(data,button);card.querySelector('.'+cls)?.remove();card.append(subtree);}
  catch(e){if(currentRuns(view,card))card.append(el('p',e.message,'ma-muted '+errorClass));}
  finally{if(currentRuns(view,card))button.disabled=false;}
 };return button;
}
async function showRuns(){
 if(!activeAvailable()||active.kind!=='group'||!$('runsDialog').open)return;cancelRuns();const gid=active.id,view={gid,generation,reads:new Set()};runsView=view;const box=$('runs');$('refreshRuns').disabled=true;box.replaceChildren(el('p','加载中…','ma-muted'));
 try{const rows=await readRun(view,'runs',{groupId:gid});if(!currentRuns(view))return;box.replaceChildren();if(!rows.length)box.append(el('p','暂无协作任务','ma-muted'));
  for(const r of rows){const card=el('article',null,'ma-card'),params={groupId:gid,runId:r.id};card.append(el('strong',stateLabel(r.status)),el('p',r.prompt||'协作任务'));const actions=el('div',null,'ma-actions');
   actions.append(detailButton(view,card,'任务详情','tasks',params,'ma-task-details',tasks=>{const list=el('div',null,'ma-task-details');for(const t of tasks){const row=el('div',null,'ma-task');row.append(el('strong',t.title||'任务'),el('small',memberName(t.assigneeId)+' · '+stateLabel(t.status)),el('p',t.output||t.review||t.description||''));list.append(row)}return list}));
   actions.append(detailButton(view,card,'成果','artifacts',params,'ma-artifacts',(files,listButton)=>{const list=el('div',null,'ma-artifacts');if(!files.length)list.append(el('small','暂无已交付成果。'));for(const a of files){const item=el('div',null,'ma-artifact-item'),b=el('button',a.name),status=el('small',null,'ma-download-status');status.setAttribute('role','status');b.type='button';b.disabled=!a.downloadable;b.onclick=()=>downloadArtifact(view,card,r.id,a,b,status,listButton);item.append(b,status);list.append(item)}return list}));
   if(['pending','planning','awaiting_approval','running'].includes(r.status)){const stop=el('button','取消任务');stop.type='button';stop.onclick=async()=>{if(!currentRuns(view,card)||stop.disabled||busy)return;if(!confirm('确认取消此协作任务？'))return;stop.disabled=true;try{const refresh=async result=>{if(typeof result==='boolean'&&currentRuns(view,card))await showRuns()};const result=await mutate('cancel_run',params,'已请求取消，正在核对任务状态。',refresh);await refresh(result);}finally{if(currentRuns(view,card))stop.disabled=false;}};actions.append(stop)}card.append(actions);box.append(card)
  }
 }catch(e){if(currentRuns(view))box.replaceChildren(el('p',e.message,'ma-muted'));}
 finally{if(currentRuns(view))$('refreshRuns').disabled=false;}
}
$('runList').onclick=()=>{if(active?.kind==='group'&&!$('runsDialog').open){$('runsDialog').showModal();showRuns()}};$('refreshRuns').onclick=()=>{if(!$('refreshRuns').disabled)showRuns()};
$('runsDialog').addEventListener('close',()=>{if(!$('runsDialog').open)cancelRuns()});
for(const b of document.querySelectorAll('[data-close]'))b.onclick=()=>$(b.dataset.close).close();
$('retry').onclick=()=>detect(true);$('search').oninput=renderDirectory;
let foregroundRefresh=null;
function suspendForegroundReads(){
 foregroundRefresh=null;const old=detectFlight;detectFlight=null;if(old){clearTimeout(old.timer);old.controller.abort();}
 cancelHistory(false);
}
function resumeForeground(){
 if(document.hidden||foregroundRefresh)return;
 const token={};foregroundRefresh=token;
 // Visibility, online and bfcache restoration can arrive as a burst; only refresh once.
 void (async()=>{try{await detect(true);if(foregroundRefresh===token&&!document.hidden&&activeAvailable())await loadHistory();}finally{if(foregroundRefresh===token)foregroundRefresh=null;}})();
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)suspendForegroundReads();else resumeForeground();});
window.addEventListener('online',resumeForeground);window.addEventListener('pagehide',suspendForegroundReads);window.addEventListener('pageshow',event=>{if(event.persisted)resumeForeground();});
setInterval(()=>{if(!document.hidden&&activeAvailable())loadHistory()},1800);setInterval(()=>{if(!document.hidden)detect()},10000);if(!document.hidden)detect();
