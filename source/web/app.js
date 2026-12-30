const $=id=>document.getElementById(id);
let active=null,cursor=null,olderCursor=null,older=[],latest=[],searchTimer,interval,loading=null,previousSignature='',sent=null,draft=false,creating=false;
async function api(url,opts={}){const res=await fetch(url,{cache:'no-store',...opts});if(res.status===401)location.replace('/');if(!res.headers.get('content-type')?.includes('application/json'))throw Error('登录已过期，请刷新页面重新登录');let d=await res.json();if(!res.ok)throw Error(d.error||'请求失败');return d}
let attachments=[];
const LIMIT=25*1024*1024;
function syncSend(){$('send').disabled=creating||(!$('prompt').value.trim()&&!attachments.length)}
$('prompt').addEventListener('input',syncSend);
function showFiles(){syncSend();const box=$('attachments');box.replaceChildren();for(const item of attachments){const chip=document.createElement('div');chip.className='attachment';const name=document.createElement('span');name.textContent=item.file.name+' · '+Math.max(1,Math.ceil(item.file.size/1024))+' KB';const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.setAttribute('aria-label','移除 '+item.file.name);remove.disabled=creating;remove.onclick=()=>{attachments=attachments.filter(x=>x!==item);showFiles()};if(/^(image\/(png|jpeg|webp|gif)|text\/plain)$/.test(item.file.type)){
 const preview=document.createElement('button');preview.type='button';preview.textContent='预览';
 preview.onclick=()=>previewFile(item.file);chip.append(preview);
}chip.append(name,remove);box.append(chip)}}
async function previewFile(file){
 const box=$('preview-body'),dialog=$('preview');
 const el=document.createElement(file.type==='text/plain'?'pre':'img');
 if(el.tagName==='IMG'){
  el.alt=file.name;el.src=URL.createObjectURL(file);
  dialog.onclose=()=>{URL.revokeObjectURL(el.src);box.replaceChildren()};
 }else{
  el.textContent=await file.slice(0,8192).text()+(file.size>8192?'…':'');
  dialog.onclose=()=>box.replaceChildren();
 }
 box.replaceChildren(el);dialog.showModal();
}
function clearFiles(){attachments=[];$('file-input').value='';showFiles()}
$('attach').onclick=()=>{if(!creating)$('file-input').click()};
$('file-input').onchange=()=>{let skipped=false;for(const file of $('file-input').files){if(attachments.length>=5||file.size>LIMIT||!file.size){skipped=true;continue}attachments.push({file,id:null})}$('file-input').value='';showFiles();if(skipped)$('receipt').textContent='最多5个文件，每个25 MB，不支持空文件。'};
async function uploadFiles(){for(let i=0;i<attachments.length;i++){const item=attachments[i];if(!item.id){$('receipt').textContent='上传中 '+(i+1)+'/'+attachments.length+'…';const r=await api('/api/uploads',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Pocket-Filename':encodeURIComponent(item.file.name)},body:item.file});item.id=r.id}}return attachments.map(x=>x.id)}
const exportsDialog=$('exports-dialog');
async function openExports(){if(!exportsDialog.open)exportsDialog.showModal();$('export-status').textContent='正在读取成果…';$('export-list').replaceChildren();try{const d=await api('/api/exports');$('export-path').textContent=d.folder;$('export-status').textContent=d.files.length?'':'暂时没有成果文件';for(const f of d.files){const row=document.createElement('div');row.className='export-row';const text=document.createElement('div'),name=document.createElement('strong'),meta=document.createElement('span');name.textContent=f.name;meta.textContent=(f.size>=1048576?(f.size/1048576).toFixed(1)+' MB':Math.max(1,Math.ceil(f.size/1024))+' KB')+' · '+date(f.updatedAt);text.append(name,meta);const link=document.createElement('a');link.className='download-link';link.textContent='下载';link.href='/api/exports/file?name='+encodeURIComponent(f.name);link.download=f.name;row.append(text,link);$('export-list').append(row)}}catch(e){$('export-status').textContent=e.message}}
$('open-exports').onclick=openExports;$('chat-exports').onclick=openExports;$('close-exports').onclick=()=>exportsDialog.close();
$('copy-export-path').onclick=async()=>{try{await navigator.clipboard.writeText($('export-path').textContent);$('export-status').textContent='导出目录已复制'}catch{$('export-status').textContent='无法自动复制，请长按目录手动复制'}};
function date(n){return n?new Date(n*1000).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):''}
function svgIcon(pathData){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');p.setAttribute('d',pathData);svg.append(p);return svg}
function syncSelection(){for(const b of $('list').querySelectorAll('.row')){const current=b.dataset.thread===active;b.classList.toggle('selected',current);if(current)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current')}}
function setStatus(text,tone='neutral'){$('status').textContent=text;$('status').dataset.tone=tone}
function listFeedback(text){const el=document.createElement('div');el.className='list-feedback';el.textContent=text;$('list').replaceChildren(el)}
function row(t){const b=document.createElement('button');b.className='row'+(t.id===active?' selected':'');b.dataset.thread=t.id;if(t.id===active)b.setAttribute('aria-current','true');const icon=document.createElement('span');icon.className='row-icon';icon.append(svgIcon('M6 5h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 3V7a2 2 0 0 1 2-2zM8 10h8m-8 4h5'));const a=document.createElement('strong'),s=document.createElement('span');a.textContent=t.title;s.className='row-meta';s.textContent=[t.folder,date(t.updatedAt)].filter(Boolean).join(' · ');b.append(icon,a,s);b.onclick=()=>{if(!creating)openThread(t)};return b}
let generation=0;
async function catalog(add=false){
 const seq=++generation,search=$('search').value.trim(),list=$('list');
 $('more').hidden=true;
 if(!add)listFeedback('正在加载本节点会话…');
 try{
  const query=new URLSearchParams({search});
  if(add&&cursor)query.set('cursor',cursor);
  const d=await api('/api/threads?'+query,{signal:AbortSignal.timeout(15000)});
  if(seq!==generation)return;
  if(!add)list.replaceChildren();
  list.querySelector('.list-feedback')?.remove();
  d.threads.forEach(t=>list.append(row(t)));
  cursor=d.nextCursor;$('more').hidden=!cursor;
  if(!list.children.length)listFeedback(cursor?'本页无可见会话，请加载更多':search?'本节点没有匹配的会话':'当前授权工作区暂无会话。其他设备的历史请在「设备与监控」中切换查看。');
 }catch(e){
  if(seq!==generation)return;
  listFeedback(navigator.onLine?'加载失败 · '+e.message:'当前离线，联网后重试');
  const retry=document.createElement('button');retry.textContent='重新加载';retry.onclick=()=>catalog();list.firstChild.append(retry);
 }
}
function inlineText(parent,text){const tokens=/(\*\*[^*\n]+\*\*|\x60[^\x60\n]+\x60)/g;let pos=0;for(const m of text.matchAll(tokens)){parent.append(document.createTextNode(text.slice(pos,m.index)));const el=document.createElement(m[0].startsWith('**')?'strong':'code');el.textContent=m[0].startsWith('**')?m[0].slice(2,-2):m[0].slice(1,-1);parent.append(el);pos=m.index+m[0].length}parent.append(document.createTextNode(text.slice(pos)))}
function codeBlock(lines){const box=document.createElement('div');box.className='code-box';const bar=document.createElement('div');bar.className='code-toolbar';const label=document.createElement('span');label.textContent='代码';const copy=document.createElement('button');copy.type='button';copy.textContent='复制';const pre=document.createElement('pre');pre.textContent=lines.join('\n');copy.onclick=async()=>{try{await navigator.clipboard.writeText(pre.textContent);copy.textContent='已复制';setTimeout(()=>copy.textContent='复制',1500)}catch{copy.textContent='请手动复制'}};bar.append(label,copy);box.append(bar,pre);return box}
function cells(line){return line.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(x=>x.trim())}
function addTable(div,headers,rows){const table=document.createElement('table');table.className='message-table';const head=document.createElement('thead'),body=document.createElement('tbody');function makeRow(values,tag){const tr=document.createElement('tr');for(const value of values){const cell=document.createElement(tag);inlineText(cell,value);tr.append(cell)}return tr}head.append(makeRow(headers,'th'));for(const values of rows)body.append(makeRow(values,'td'));table.append(head,body);div.append(table)}
function content(text){const div=document.createElement('div');div.className='message-text';const lines=text.split('\n');let code=null,plain=[];const flush=()=>{if(!plain.length)return;const chunk=document.createElement('div');chunk.className='text-chunk';plain.forEach((line,i)=>{if(i>0)chunk.append(document.createTextNode('\n'));const heading=line.match(/^#{1,4}\s+(.+)$/);if(heading){const h=document.createElement('span');h.className='md-heading';inlineText(h,heading[1]);chunk.append(h)}else inlineText(chunk,line)});div.append(chunk);plain=[]};
 for(let i=0;i<lines.length;i++){const line=lines[i];if(code!==null){if(/^ {0,3}\x60{3,}\s*$/.test(line)){div.append(codeBlock(code));code=null}else code.push(line);continue}if(/^ {0,3}\x60{3,}[^ \x60]*\s*$/.test(line)){flush();code=[];continue}if(line.includes('|')&&i+1<lines.length&&lines[i+1].includes('|')){const head=cells(line),sep=cells(lines[i+1]);if(head.length>=2&&head.length<=12&&head.length===sep.length&&sep.every(x=>/^:?-{3,}:?$/.test(x))){flush();const rows=[];i++;while(i+1<lines.length&&lines[i+1].includes('|')&&cells(lines[i+1]).length===head.length){rows.push(cells(lines[++i]))}addTable(div,head,rows);continue}}plain.push(line)}if(code!==null)div.append(codeBlock(code));flush();return div}
function render(all,scroll=false){const sig=JSON.stringify(all);if(sig===previousSignature)return;const box=$('messages'),near=box.scrollHeight-box.scrollTop-box.clientHeight<100,history=$('history');previousSignature=sig;$('chat-welcome').hidden=all.length>0;const existing=new Map([...history.children].map(e=>[e.dataset.messageId,e]));all.forEach((m,i)=>{let b=existing.get(m.id);if(!b){b=document.createElement('article');b.className='bubble '+m.role;b.dataset.messageId=m.id;const label=document.createElement('span');label.className='role';const mark=document.createElement('span');mark.className='role-mark';mark.setAttribute('aria-hidden','true');mark.textContent='C';label.append(mark,document.createTextNode(m.role==='user'?'你':'Codex'));b.append(label)}if(b.messageText!==m.text){b.querySelector('.message-text')?.remove();b.append(content(m.text));b.messageText=m.text}if(history.children[i]!==b)history.insertBefore(b,history.children[i]||null);existing.delete(m.id)});for(const b of existing.values())b.remove();if(scroll||near)box.scrollTop=box.scrollHeight}
let LAST='pocket.last.v1';const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
let restoring=false,saveTimer;
function saved(){try{return JSON.parse(localStorage.getItem(LAST)||'null')}catch{return null}}
function savePosition(){if(restoring||!active||draft)return;try{const el=$('messages');localStorage.setItem(LAST,JSON.stringify({id:active,top:Math.round(el.scrollTop),end:el.scrollHeight-el.scrollTop-el.clientHeight<100}))}catch{}}
function forgetPosition(){try{localStorage.removeItem(LAST)}catch{}}
$('messages').addEventListener('scroll',()=>{clearTimeout(saveTimer);saveTimer=setTimeout(savePosition,150)},{passive:true});
window.addEventListener('pagehide',savePosition);document.addEventListener('visibilitychange',()=>{if(document.hidden)savePosition()});
async function restoreLast(){const deep=new URL(location.href).searchParams.get('thread'),s=saved(),id=uuid.test(deep||'')?deep:s?.id;if(!uuid.test(id||''))return;const view=viewGeneration;try{const d=await api('/api/threads/'+id);if(active||draft||view!==viewGeneration)return;restoring=true;await openThread(d.thread,s?.id===id?s:null);if(deep)history.replaceState(null,'','/')}catch{if(view===viewGeneration)forgetPosition()}finally{restoring=false;savePosition()}}
let stream=null,streamHealthy=false,viewGeneration=0,connectionRevision=0,snapshotVersion=null,retiredEpochs=new Set(),hasApplied=false;
function resetView(){viewGeneration++;snapshotVersion=null;hasApplied=false;retiredEpochs.clear()}
function currentView(id,view){return active===id&&view===viewGeneration&&!draft}
function acceptSnapshot(d){
 const stamp=d?.snapshotVersion;
 if(d?.thread?.id!==active||!Array.isArray(d.messages)||!Array.isArray(d.queue)||!uuid.test(stamp?.epoch||'')||!Number.isSafeInteger(stamp.sequence)||stamp.sequence<1||retiredEpochs.has(stamp.epoch))return false;
 if(snapshotVersion?.epoch===stamp.epoch&&stamp.sequence<snapshotVersion.sequence)return false;
 if(snapshotVersion&&snapshotVersion.epoch!==stamp.epoch)retiredEpochs.add(snapshotVersion.epoch);
 snapshotVersion=stamp;return true;
}
function combinedMessages(){const ids=new Set(latest.map(m=>m.id));return [...older.filter(m=>!ids.has(m.id)),...latest].filter((m,i,a)=>a.findIndex(x=>x.id===m.id)===i)}
function stopLive(){connectionRevision++;clearInterval(interval);if(stream)stream.close();stream=null;streamHealthy=false}
function applySnapshot(d,first=false){first=first||!hasApplied;hasApplied=true;latest=d.messages;if(first)olderCursor=d.nextCursor;$('older').hidden=!olderCursor;$('title').textContent=d.thread.title;const status=d.thread.flags?.includes('waitingOnApproval')?'请在原生客户端确认授权':d.thread.flags?.includes('waitingOnUserInput')?'请在原生客户端输入':d.queue.length?'有 '+d.queue.length+' 条待处理消息':d.lastTurn==='inProgress'?'正在处理':d.lastTurn==='failed'?'上一轮失败':d.lastTurn==='interrupted'?'上一轮已中止':'已连接节点';setStatus(status,status==='已连接节点'?'ready':status.includes('失败')||status.includes('中止')?'error':'busy');const all=combinedMessages();render(all,first);if(sent&&d.messages.some(m=>m.clientId==='pocket:'+sent)){$('receipt').textContent='原会话已接收消息';sent=null}}
async function refresh(first=false){
 if(!active||draft||loading?.view===viewGeneration)return;
 const token={id:active,view:viewGeneration,connection:connectionRevision,version:snapshotVersion};loading=token;
 const current=()=>currentView(token.id,token.view)&&token.connection===connectionRevision;
 try{const d=await api('/api/threads/'+token.id);if(!current()||snapshotVersion!==token.version&&snapshotVersion?.epoch!==d?.snapshotVersion?.epoch||!acceptSnapshot(d))return;applySnapshot(d,first)}
 catch(e){if(current()&&snapshotVersion===token.version)setStatus(e.message,'error')}
 finally{if(loading===token)loading=null}
}
function startLive(id){
 stopLive();const view=viewGeneration;
 if(typeof EventSource!=='undefined'){
  const es=new EventSource('/api/threads/'+id+'/events');stream=es;
  const current=()=>currentView(id,view)&&stream===es;
  let broken=false;const disconnected=()=>{if(current()&&!broken){broken=true;connectionRevision++;streamHealthy=false;setStatus('连接恢复中…','busy')}};
  es.addEventListener('snapshot',e=>{if(!current())return;try{const d=JSON.parse(e.data);if(!acceptSnapshot(d))return;applySnapshot(d);broken=false;streamHealthy=true}catch{disconnected()}});
  es.onerror=disconnected;es.addEventListener('unavailable',disconnected);
 }
 interval=setInterval(()=>{if(!streamHealthy&&currentView(id,view))refresh()},4000);
}
async function openThread(t,position=null){if(active!==t.id)savePosition();resetView();const view=viewGeneration;clearFiles();draft=false;active=t.id;$('refresh').hidden=false;syncSend();syncSelection();$('chat-welcome').hidden=true;older=[];latest=[];olderCursor=null;previousSignature='';$('history').replaceChildren();$('title').textContent=t.title;setStatus('载入中…','busy');$('receipt').textContent='';$('chat').hidden=false;$('empty').hidden=true;document.body.classList.add('in-chat');stopLive();await refresh(true);if(currentView(t.id,view)){if(position&&!position.end)$('messages').scrollTop=position.top;startLive(t.id);savePosition()}}
$('new-chat').onclick=()=>{if(creating)return;resetView();forgetPosition();clearFiles();draft=true;active=null;syncSelection();$('chat-welcome').hidden=false;older=[];latest=[];olderCursor=null;previousSignature='';sent=null;stopLive();$('history').replaceChildren();$('older').hidden=true;$('title').textContent='新建聊天';$('refresh').hidden=true;setStatus('发送第一条消息后创建当前节点会话');$('receipt').textContent='';$('prompt').value='';syncSend();$('chat').hidden=false;$('empty').hidden=true;document.body.classList.add('in-chat');$('prompt').focus()};
$('back').onclick=()=>{if(creating)return;resetView();forgetPosition();clearFiles();draft=false;active=null;syncSelection();stopLive();document.body.classList.remove('in-chat');$('chat').hidden=true;$('empty').hidden=false;catalog()};$('refresh').onclick=()=>refresh();$('more').onclick=()=>catalog(true);$('search').oninput=()=>{generation++;$('more').hidden=true;clearTimeout(searchTimer);searchTimer=setTimeout(()=>catalog(),300)};
$('older').onclick=async()=>{if(!active||!olderCursor)return;const id=active,view=viewGeneration,requested=olderCursor;try{const d=await api('/api/threads/'+id+'?cursor='+encodeURIComponent(requested));if(!currentView(id,view)||olderCursor!==requested||d.thread?.id!==id)return;const box=$('messages'),height=box.scrollHeight,top=box.scrollTop;older=[...d.messages,...older];olderCursor=d.nextCursor;$('older').hidden=!olderCursor;render(combinedMessages());box.scrollTop=top+box.scrollHeight-height;savePosition()}catch(e){if(currentView(id,view))$('receipt').textContent=e.message}};
let journal=null,pendingKnown=null;
const pendingBox=document.createElement('div'),pendingNote=document.createElement('p'),pendingCheck=document.createElement('button'),pendingRelease=document.createElement('button');
pendingBox.hidden=true;pendingNote.setAttribute('role','status');
pendingCheck.type=pendingRelease.type='button';pendingCheck.textContent='核查上次发送';pendingRelease.textContent='已核对，继续';
pendingBox.append(pendingNote,pendingCheck,pendingRelease);$('receipt').after(pendingBox);
const knownJobStates=new Set(['queued','paused','submitted','running','waiting_approval','waiting_quota','succeeded','failed','cancelled','interrupted']);
function confirmedReceipt(d){return d?.jobState?knownJobStates.has(d.jobState):d?.state==='queued'}
function pendingRecord(){
 if(!journal)throw Error('本地发送记录不可用，未发送消息；请恢复浏览器存储后刷新');
 return journal.read();
}
function showPending(message){
 try{
  const record=pendingRecord();pendingBox.hidden=!record;
  if(record){pendingNote.textContent=message||(pendingKnown?.id===record.requestId&&pendingKnown.confirmed?'服务器已记录上次发送，请核对任务中心或原会话，再确认继续。':'上次发送尚待核查。相同内容可使用原请求重试，不要另建重复请求。');pendingCheck.disabled=pendingRelease.disabled=creating}
 }catch{pendingBox.hidden=false;pendingNote.textContent='本地发送记录不可读取。为避免重复提交，暂不可发送；请先核对原会话。';pendingCheck.disabled=pendingRelease.disabled=true}
}
async function checkPending(){
 let record;
 try{
  record=pendingRecord();if(!record){showPending();return}
  const d=await api('/api/submissions/'+record.requestId);
  if(pendingRecord()?.requestId!==record.requestId)return;
  pendingKnown={id:record.requestId,confirmed:d.found===true&&confirmedReceipt(d)};
  showPending(pendingKnown.confirmed?'服务器已记录上次发送，请核对任务中心或原会话，再确认继续。':'上次发送结果仍未确认。可用相同内容重试原请求 ID，或核对后明确继续。');
 }catch{showPending('暂无法核查上次发送。为避免重复，请核对原会话或重试相同内容。')}
}
pendingCheck.onclick=checkPending;
pendingRelease.onclick=()=>{
 try{
  const record=pendingRecord();if(!record)return;
  const known=pendingKnown?.id===record.requestId&&pendingKnown.confirmed;
  if(!confirm(known?'确认已核对上次发送结果，并继续新消息？':'上次发送尚未确认。解除保护将允许新请求 ID，可能造成重复执行。只有在核对原会话后才继续，确定？'))return;
  if(!journal.settle(record.requestId))throw Error('上次发送记录已变更');
  pendingKnown=null;showPending();$('receipt').textContent='已明确解除上次发送保护。';
 }catch(e){$('receipt').textContent=e.message;showPending()}
};
async function payloadFingerprint(id,text,ids){
 const bytes=new TextEncoder().encode(JSON.stringify([id,text,ids]));
 const digest=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}
$('compose').onsubmit=async e=>{
 e.preventDefault();if((!active&&!draft)||creating||(!$('prompt').value.trim()&&!attachments.length))return;
 const btn=$('send'),text=$('prompt').value,id=active,isNew=draft;creating=true;btn.disabled=$('new-chat').disabled=$('attach').disabled=true;$('prompt').readOnly=true;showFiles();showPending();let attempted=false;
 try{
  const previous=pendingRecord();
  if(previous&&(previous.target!==id||attachments.some(x=>!x.id)))throw Error('上次发送尚待核查，不能以不同会话或新附件创建请求；请先核对');
  const ids=await uploadFiles(),fingerprint=await payloadFingerprint(id,text,ids);
  const requestId=journal.claim(id,fingerprint);pendingKnown=null;showPending();
  $('receipt').textContent='正在发送…';attempted=true;
  const d=await api(isNew?'/api/threads/new':'/api/threads/'+id+'/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,requestId,attachments:ids,enqueue:true})});
  if(d.requestId!==requestId||!confirmedReceipt(d)){
   $('receipt').textContent=d.reason||'发送结果尚未确认，请核对原会话或任务中心。';
   showPending();return;
  }
  if(!journal.settle(requestId))throw Error('发送已记录，但本地发送记录已改变；请核对原会话');
  pendingKnown=null;showPending();
  if(['waiting_quota','failed','cancelled','interrupted'].includes(d.jobState)){
   $('prompt').value='';clearFiles();$('receipt').textContent=d.reason||'任务已记录，请在任务中心核对，不要重复发送。';$('show-jobs').click();return;
  }
  if(['queued','paused'].includes(d.jobState)&&!d.thread){$('prompt').value='';clearFiles();$('receipt').textContent='已排队，请在任务中心查看';$('show-jobs').click();return}
  if(isNew&&d.thread){$('prompt').value='';await openThread(d.thread);sent=requestId;catalog()}
  else if(!isNew&&active===id){$('prompt').value='';clearFiles();sent=requestId;refresh()}
  $('receipt').textContent=isNew?'新会话已创建，等待回复':'已加入原会话队列，等待回复';
 }catch(e){$('receipt').textContent=e.message+(attempted?'。请先核对，或用完全相同内容重试原请求。':'。消息未提交。');showPending()}
 finally{creating=false;btn.disabled=$('new-chat').disabled=$('attach').disabled=false;$('prompt').readOnly=false;showFiles();showPending()}
};
if(/iPhone|iPad|iPod/.test(navigator.userAgent)&&!navigator.standalone&&!matchMedia('(display-mode: standalone)').matches)$('install-tip').hidden=false;
let pushRegistration=null,pushKey=null,pushSubscription=null;
function notifyLabel(message){$('notify-label').textContent=message}
function pushKeyBytes(value){const decoded=atob(value.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(value.length/4)*4,'='));return Uint8Array.from(decoded,c=>c.charCodeAt(0))}
async function preparePush(){if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)){notifyLabel('开启通知');return}try{await navigator.serviceWorker.register('/sw.js');pushRegistration=await navigator.serviceWorker.ready;const config=await api('/api/push/key');pushKey=pushKeyBytes(config.key);pushSubscription=await pushRegistration.pushManager.getSubscription();if(pushSubscription)notifyLabel('通知已开启')}catch{}}
$('notify-toggle').onclick=async()=>{
 const status=$('notify-status');
 if(!('Notification' in window)||!('PushManager' in window)||!('serviceWorker' in navigator)){status.textContent='iPhone 请先将 Codex Pocket 添加到主屏幕，再从主屏幕打开开启通知。';return}
 if(pushSubscription){try{await api('/api/push/unsubscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({endpoint:pushSubscription.endpoint})});await pushSubscription.unsubscribe();pushSubscription=null;notifyLabel('开启通知');status.textContent='通知已关闭'}catch(e){status.textContent=e.message}return}
 if(Notification.permission==='denied'){status.textContent='通知权限已关闭，请从系统设置允许 Codex Pocket 通知。';return}
 if(!pushRegistration||!pushKey){status.textContent='正在准备通知服务，稍后再点一次。';preparePush();return}
 try{
  const subscription=await pushRegistration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:pushKey});
  await api('/api/push/subscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(subscription.toJSON())});pushSubscription=subscription;notifyLabel('通知已开启');status.textContent='任务完成或等待电脑端确认时，将发送通知。'
 }catch(e){status.textContent=Notification.permission==='denied'?'通知权限未开启，请在系统设置中允许。':'无法开启通知：'+e.message}
};
function startCatalog(id){
 LAST+=':'+id;
 try{journal=createSubmissionJournal(localStorage,'pocket.pending.v1:'+id,()=>crypto.randomUUID())}catch{journal=null}
 showPending();checkPending();
 document.querySelector('main').inert=false;
 preparePush();catalog();restoreLast();
}
