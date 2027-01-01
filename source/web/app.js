const $=id=>document.getElementById(id);

// Use the visual viewport only at normal zoom; shrinking the keyboard must
// not hide the composer, and pinch zoom remains under browser control.
function layoutCompactChat(){
 const v=window.visualViewport, h=Math.floor(v?.height??window.innerHeight);
 const mobile=window.innerWidth<=700&&(!v||Math.abs(v.scale-1)<.01)&&h>0;
 const compact=mobile&&h<=400,bounded=mobile&&(compact||h<window.innerHeight-1);
 document.body.classList.toggle('viewport-chat',bounded);
 document.body.classList.toggle('short-chat',compact);
 const style=document.body.style;
 if(bounded){style.setProperty('--pocket-visible-height',h+'px');style.setProperty('--pocket-visible-top',Math.max(0,Math.round(v?.offsetTop??0))+'px')}
 else{style.removeProperty('--pocket-visible-height');style.removeProperty('--pocket-visible-top')}
}
window.addEventListener('resize',layoutCompactChat);
window.visualViewport?.addEventListener('resize',layoutCompactChat);
window.visualViewport?.addEventListener('scroll',layoutCompactChat);
layoutCompactChat();

let active=null,cursor=null,olderCursor=null,older=[],latest=[],searchTimer,interval,loading=null,previousSignature='',sent=null,draft=false,creating=false;
async function api(url,opts={}){const res=await fetch(url,{cache:'no-store',...opts});if(opts.signal?.aborted)throw Error('读取已取消');if(res.status===401)location.replace('/');if(!res.headers.get('content-type')?.includes('application/json'))throw Error('登录已过期，请刷新页面重新登录');let d=await res.json();if(opts.signal?.aborted)throw Error('读取已取消');if(!res.ok)throw Object.assign(Error(d.error||'请求失败'),{status:res.status});return d}
async function ownerRead(url,signal){
 let cancel;
 try{
  if(signal.aborted)throw Error('读取超时或取消');
  const stopped=new Promise((_,reject)=>{cancel=()=>reject(Error('读取超时或取消'));signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)cancel()});
  const result=await Promise.race([api(url,{signal}),stopped]);
  if(signal.aborted)throw Error('读取超时或取消');
  return result;
 }finally{if(cancel)signal.removeEventListener('abort',cancel)}
}
async function submissionRequest(url,options,timeout,message){
 const signal=AbortSignal.timeout(timeout);
 let cancel;
 try{
  if(signal.aborted)throw Error(message);
  const deadline=new Promise((_,reject)=>{cancel=()=>reject(Error(message));signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)cancel()});
  const result=await Promise.race([api(url,{...options,signal}),deadline]);
  if(signal.aborted)throw Error(message);
  return result;
 }catch(e){if(signal.aborted)throw Error(message);throw e}
 finally{if(cancel)signal.removeEventListener('abort',cancel)}
}
let attachments=[];
const LIMIT=(globalThis.POCKET_RELAY_MODE?7:25)*1024*1024;
const fileLimitLabel=(LIMIT/1024/1024)+' MB';
const relayLimitHint='中继单文件上限 '+fileLimitLabel+'，较大文件请使用原 Tunnel 入口。';
function relayDownloadTooLarge(size){return !!globalThis.POCKET_RELAY_MODE&&Number.isFinite(size)&&size>LIMIT}
function formatFileSize(size){return !Number.isFinite(size)||size<0?'大小未知':size>=1048576?(size/1048576).toFixed(1)+' MB':size>=1024?Math.ceil(size/1024)+' KB':size+' B'}
function knownExportSize(size){return Number.isSafeInteger(size)&&size>=0}
function validExportFile(file){return !!file&&typeof file.name==='string'&&!!file.name&&(file.size==null||knownExportSize(file.size))&&(file.updatedAt==null||Number.isSafeInteger(file.updatedAt))&&(file.revision==null||typeof file.revision==='string'&&/^[0-9a-f]{64}$/.test(file.revision))}
function exportDownloadUrl(file){
 const query=new URLSearchParams({name:file.name});
 if(file.revision)query.set('revision',file.revision);
 if(knownExportSize(file.size))query.set('size',String(file.size));
 if(Number.isSafeInteger(file.updatedAt))query.set('updatedAt',String(file.updatedAt));
 return '/api/exports/file?'+query;
}
function fileSelectionWarning(){return '最多5个文件，每个'+fileLimitLabel+'，不支持空文件。'+(globalThis.POCKET_RELAY_MODE?'较大文件请使用原 Tunnel 入口。':'')}
const relayDownloads=new Map();
async function fetchRelayDownload(url,file){
 const name=file.name;
 let signal,cancelled;
 try{
  signal=AbortSignal.timeout(60000);
  if(signal.aborted)throw Error('下载超时');
  const stopped=new Promise((_,reject)=>{cancelled=()=>reject(Error('Download timeout'));signal.addEventListener('abort',cancelled,{once:true});if(signal.aborted)cancelled()});
  const request=(async()=>{
   const res=await fetch(url,{cache:'no-store',signal});if(signal.aborted)throw Error('下载超时');
   if(res.status===401)return null;
  if(res.status===409)throw Error('文件已更新，请重新打开成果文件');
  if(res.status===404)throw Error('文件已不可访问');
  if(!res.ok||!res.headers.get('content-type')?.startsWith('application/octet-stream'))throw Error('下载未完成。'+relayLimitHint);
   if(file.revision&&res.headers.get('x-pocket-file-revision')!==file.revision)throw Error('文件版本未确认，请刷新后重试');
   return res.blob();
  })();
  const blob=await Promise.race([request,stopped]);if(signal.aborted)throw Error('下载超时');
  if(blob===null){location.replace('/');return ''}
  if(blob.size>LIMIT)throw Error(relayLimitHint);
  if(knownExportSize(file.size)&&blob.size!==file.size)throw Error('文件大小不一致，请刷新后重试');
  const object=URL.createObjectURL(blob),link=document.createElement('a');link.href=object;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(object),30000);
  return '已开始下载 '+name;
 }catch(e){return !signal?'当前浏览器无法开启下载，请更新浏览器后重试。':signal.aborted?'下载超时，请手动重试。':e.message||'下载未完成，请重试。'}
 finally{if(cancelled)signal.removeEventListener('abort',cancelled)}
}
async function relayDownload(url,file,status){
 let flight=relayDownloads.get(url);
 if(!flight){
  flight=Promise.resolve().then(()=>fetchRelayDownload(url,file)).finally(()=>{if(relayDownloads.get(url)===flight)relayDownloads.delete(url)});
  relayDownloads.set(url,flight);
 }
 status('正在下载…');
 const result=await flight;if(result)status(result);
}
function syncSend(){$('send').disabled=creating||(!$('prompt').value.trim()&&!attachments.length)}
$('prompt').addEventListener('input',syncSend);
function showFiles(){syncSend();const box=$('attachments');box.replaceChildren();for(const item of attachments){const chip=document.createElement('div');chip.className='attachment';const name=document.createElement('span');name.textContent=item.file.name+' · '+Math.max(1,Math.ceil(item.file.size/1024))+' KB';const remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.setAttribute('aria-label','移除 '+item.file.name);remove.disabled=creating;remove.onclick=()=>{if(creating)return;attachments=attachments.filter(x=>x!==item);showFiles()};if(/^(image\/(png|jpeg|webp|gif)|text\/plain)$/.test(item.file.type)){
 const preview=document.createElement('button');preview.type='button';preview.textContent='预览';
 preview.onclick=()=>previewFile(item.file);chip.append(preview);
}chip.append(name,remove);box.append(chip)}}
const previewDialog=$('preview'),previewBody=$('preview-body');
let previewEpoch=0,previewUrl=null;
function releasePreview(){
 if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null}
 previewBody.replaceChildren();
}
previewDialog.addEventListener('close',()=>{if(!previewDialog.open){previewEpoch++;releasePreview()}});
async function previewFile(file){
 const epoch=++previewEpoch,current=()=>epoch===previewEpoch&&previewDialog.open;
 releasePreview();
 const status=document.createElement('p');status.setAttribute('role','status');status.textContent='正在加载预览…';previewBody.append(status);
 if(!previewDialog.open)previewDialog.showModal();
 try{
  const el=document.createElement(file.type==='text/plain'?'pre':'img');
  if(el.tagName==='IMG'){
   el.alt=file.name;previewUrl=URL.createObjectURL(file);el.src=previewUrl;
   el.onerror=()=>{if(current()){releasePreview();status.textContent='无法预览此图片，仍可作为附件发送。';previewBody.append(status)}};
  }else el.textContent=await file.slice(0,8192).text()+(file.size>8192?'…':'');
  if(current())previewBody.replaceChildren(el);
 }catch{if(current()){releasePreview();status.textContent='无法读取文件预览，仍可作为附件发送。';previewBody.append(status)}}
}
function clearFiles(){attachments=[];$('file-input').value='';showFiles()}
// Drafts live only in the current authenticated page; never persist message/file content.
const composerDrafts=new Map(),newDraftKey=Symbol('new chat');
function composerKey(){return draft?newDraftKey:active}
function newComposerHasContent(){const saved=composerDrafts.get(newDraftKey);return draft?!!($('prompt').value||attachments.length):!!(saved?.text||saved?.files?.length)}
function saveComposer(){
 const key=composerKey();if(creating||key===null)return;
 const text=$('prompt').value;
 if(text||attachments.length)composerDrafts.set(key,{text,files:attachments.slice()});else composerDrafts.delete(key);
}
function restoreComposer(){
 const key=composerKey(),saved=key===null?null:composerDrafts.get(key);
 if(key!==null)composerDrafts.delete(key);
 $('prompt').value=saved?.text||'';attachments=saved?.files||[];$('file-input').value='';showFiles();
}
let pickerScope=null;
function bindPicker(input,scope){
 input.onchange=()=>{
  if(pickerScope===scope)pickerScope=null;
  if(creating||input!==$('file-input')||scope&&(scope.consumed||scope.cancelled||scope.key!==composerKey()||scope.view!==viewGeneration)){
   input.value='';if(!creating&&input===$('file-input'))$('receipt').textContent='文件选择已过期，请在当前会话重新添加。';if(scope)scope.consumed=true;return;
  }
  if(scope)scope.consumed=true;
  let skipped=false;for(const file of input.files){if(attachments.length>=5||file.size>LIMIT||!file.size){skipped=true;continue}attachments.push({file,id:null})}
  input.value='';showFiles();if(skipped)$('receipt').textContent=fileSelectionWarning()
 };
}
bindPicker($('file-input'),null);
$('attach').onclick=()=>{
 if(creating)return;
 const old=$('file-input'),input=old.cloneNode(false),scope={key:composerKey(),view:viewGeneration,cancelled:false,consumed:false};
 pickerScope=scope;old.replaceWith(input);bindPicker(input,scope);input.click()
};
async function uploadFiles(){if(attachments.length>5||attachments.some(x=>!x.file.size||x.file.size>LIMIT))throw Error(fileSelectionWarning());for(let i=0;i<attachments.length;i++){const item=attachments[i];if(!item.id){$('receipt').textContent='上传中 '+(i+1)+'/'+attachments.length+'…';item.uploadId??=crypto.randomUUID();const r=await submissionRequest('/api/uploads',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Pocket-Filename':encodeURIComponent(item.file.name),'X-Pocket-Upload-Id':item.uploadId},body:item.file},120000,'附件上传等待超时，请手动重试未确认的附件');if(r?.id!==item.uploadId||r.size!==item.file.size)throw Error('上传回执未确认，请重试同一附件');item.id=r.id}}return attachments.map(x=>x.id)}
const exportsDialog=$('exports-dialog');let exportsRevision=0,exportDownloadRevision=0,exportsFlight=null,exportsRetry=false;
function cancelExportRead(){const token=exportsFlight;exportsFlight=null;if(token){exportsRevision++;clearTimeout(token.timer);token.controller.abort()}}
function suspendExportRead(){if(exportsFlight){cancelExportRead();exportsRetry=true;if(!document.hidden&&!navigator.onLine)$('export-status').textContent='当前离线，联网后继续读取'}}
function resumeExportRead(){if(exportsDialog.open&&exportsRetry&&!document.hidden&&navigator.onLine)readExports()}
function openExports(){if(exportsDialog.open)return;cancelExportRead();exportsDialog.showModal();return readExports()}
async function readExports(){
 if(!exportsDialog.open||exportsFlight)return;exportsRetry=false;
 const controller=new AbortController(),token={controller,timer:setTimeout(()=>controller.abort(),15000)};exportsFlight=token;
 const rev=++exportsRevision,current=()=>exportsDialog.open&&rev===exportsRevision;
 $('export-status').textContent='正在读取成果…';$('export-retry').hidden=true;$('export-list').replaceChildren();$('export-path').textContent='';$('copy-export-path').disabled=true;
 try{
  const d=await ownerRead('/api/exports',controller.signal);if(!current())return;
  if(!Array.isArray(d.files)||d.files.some(f=>!validExportFile(f)))throw Error('成果列表格式无效');
  $('export-path').textContent=typeof d.folder==='string'?d.folder:'';$('copy-export-path').disabled=!$('export-path').textContent;
  $('export-status').textContent=d.files.length?'':'暂时没有成果文件';
  const fragment=document.createDocumentFragment();
  for(const f of d.files){
   const row=document.createElement('div');row.className='export-row';
   const text=document.createElement('div'),name=document.createElement('strong'),meta=document.createElement('span');name.textContent=f.name;meta.textContent=formatFileSize(f.size)+' · '+date(f.updatedAt);text.append(name,meta);
   const blocked=relayDownloadTooLarge(f.size),link=document.createElement(blocked?'span':'a');link.className='download-link'+(blocked?' blocked':'');link.textContent=blocked?'超过 7 MB · 需 Tunnel':'下载';
   if(blocked)link.title=relayLimitHint;else{link.href=exportDownloadUrl(f);link.download=f.name;if(globalThis.POCKET_RELAY_MODE){
    const progress=document.createElement('span');progress.className='export-download-status';progress.setAttribute('role','status');text.append(progress);
    link.onclick=async e=>{
    e.preventDefault();if(link.getAttribute('aria-disabled')==='true')return;
    const attempt=++exportDownloadRevision;
    link.setAttribute('aria-disabled','true');link.textContent='下载中…';
    try{await relayDownload(link.href,f,msg=>{if(current()){progress.textContent=msg.startsWith('已开始下载 ')?'已开始下载':msg;if(attempt===exportDownloadRevision)$('export-status').textContent=msg}})}
    finally{link.removeAttribute('aria-disabled');link.textContent='下载'}
   }}}
   row.append(text,link);fragment.append(row)
  }
  $('export-list').replaceChildren(fragment);
 }catch(e){if(current()){exportsRetry=true;$('export-status').textContent=controller.signal.aborted?'成果读取超时，请重试':e.message;$('export-retry').hidden=false}}
 finally{clearTimeout(token.timer);if(exportsFlight===token)exportsFlight=null}
}
$('open-exports').onclick=openExports;$('chat-exports').onclick=openExports;$('close-exports').onclick=()=>exportsDialog.close();$('export-retry').onclick=readExports;
exportsDialog.addEventListener('close',()=>{if(!exportsDialog.open){cancelExportRead();exportsRetry=false;exportsRevision++}});
document.addEventListener('visibilitychange',()=>document.hidden?suspendExportRead():resumeExportRead());window.addEventListener('offline',suspendExportRead);window.addEventListener('online',resumeExportRead);window.addEventListener('pagehide',suspendExportRead);window.addEventListener('pageshow',e=>{if(e.persisted)resumeExportRead()});
$('copy-export-path').onclick=async()=>{
 const rev=exportsRevision,value=$('export-path').textContent;if(!exportsDialog.open||!value||$('copy-export-path').disabled)return;
 const current=()=>exportsDialog.open&&rev===exportsRevision;
 try{await navigator.clipboard.writeText(value);if(current())$('export-status').textContent='导出目录已复制'}
 catch{if(current())$('export-status').textContent='无法自动复制，请长按目录手动复制'}
};
function date(n){return n?new Date(n*1000).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):''}
function svgIcon(pathData){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');p.setAttribute('d',pathData);svg.append(p);return svg}
function syncSelection(){for(const b of $('list').querySelectorAll('.row')){const current=b.dataset.thread===active;b.classList.toggle('selected',current);if(current)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current')}}
function setStatus(text,tone='neutral'){$('status').textContent=text;$('status').dataset.tone=tone}
function listFeedback(text){const el=document.createElement('div');el.className='list-feedback';el.textContent=text;$('list').replaceChildren(el);return el}
function catalogAction(el,label,fn){const button=document.createElement('button');button.type='button';button.textContent=label;button.onclick=fn;el.append(button)}
function catalogStale(text){const list=$('list');let el=list.querySelector('.list-feedback');if(!el){el=document.createElement('div');el.className='list-feedback';list.prepend(el)}el.dataset.stale='true';el.textContent=text}
function row(t){const b=document.createElement('button');b.className='row'+(t.id===active?' selected':'');b.dataset.thread=t.id;if(t.id===active)b.setAttribute('aria-current','true');const icon=document.createElement('span');icon.className='row-icon';icon.append(svgIcon('M6 5h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 3V7a2 2 0 0 1 2-2zM8 10h8m-8 4h5'));const a=document.createElement('strong'),s=document.createElement('span');a.textContent=t.title;s.className='row-meta';s.textContent=[t.folder,date(t.updatedAt)].filter(Boolean).join(' · ');b.append(icon,a,s);b.onclick=()=>{if(!creating)openThread(t)};return b}
let generation=0,catalogLoading=false,catalogSearch=null,catalogFlight=null,catalogRetry=null;
function cancelCatalog(){
 const flight=catalogFlight;catalogFlight=null;catalogLoading=false;
 if(flight){clearTimeout(flight.timer);flight.controller.abort()}
}
function moreState(show,text='加载更多',disabled=false,detail=''){
 const more=$('more');more.hidden=!show;more.disabled=disabled;more.title=detail;more.firstChild.textContent=text;
}
function catalogFeedback(add,e){
  const detail=navigator.onLine?'加载失败 · '+e.message:'当前离线，联网后重试';
  if(add){moreState(true,navigator.onLine?'加载失败 · 重试':'当前离线 · 重试',false,detail);return}
  listFeedback(detail);
  catalogAction($('list').firstChild,'重新加载',()=>catalog());
}
let catalogWasOffline=false;
function suspendCatalog(){
 const flight=catalogFlight;
 if(flight){catalogRetry={search:flight.search,add:flight.add};cancelCatalog()}
 if(!navigator.onLine&&catalogSearch!==null){
  catalogWasOffline=true;
  const hasRows=!!$('list').querySelector('.row');
  if(!catalogRetry&&!hasRows)catalogRetry={search:catalogSearch,add:false};
  catalogStale(hasRows?'当前离线 · 仅显示上次读取的会话':'当前离线 · 暂无法确认会话');
  if(flight?.add)moreState(true,'当前离线 · 重试');
 }
}
function resumeCatalog(){
 if(document.hidden||!navigator.onLine||catalogLoading)return;
 const retry=catalogRetry;catalogRetry=null;
 if(retry&&retry.search===$('search').value.trim()){catalogWasOffline=false;catalog(retry.add);return}
 if(catalogWasOffline&&$('list').querySelector('.row'))catalogStale('网络已恢复 · 请刷新会话');
 catalogWasOffline=false;
}
async function catalog(add=false){
 const search=$('search').value.trim(),list=$('list');
 if(add&&(!cursor||catalogLoading||search!==catalogSearch))return;
 clearTimeout(searchTimer);cancelCatalog();catalogRetry=null;catalogWasOffline=false;
 const seq=++generation,requested=add?cursor:null,controller=new AbortController(),flight={controller,search,add,timer:setTimeout(()=>controller.abort(),15000)};
 catalogFlight=flight;catalogLoading=true;
 const current=()=>seq===generation&&catalogFlight===flight;
 if(add)moreState(true,'正在加载…',true);
 else{cursor=null;catalogSearch=search;moreState(false);listFeedback('正在加载本节点会话…')}
 try{
  const query=new URLSearchParams({search});if(requested)query.set('cursor',requested);
  const d=await ownerRead('/api/threads?'+query,controller.signal);
  if(!current())return;
  if(!Array.isArray(d.threads))throw Error('会话列表格式无效');
  // Preserve the existing rows and scroll on pagination; never append the same ID twice.
  if(!add)list.replaceChildren();
  list.querySelector('.list-feedback')?.remove();
  const seen=new Set([...list.querySelectorAll('.row')].map(el=>el.dataset.thread));
  for(const t of d.threads){if(!seen.has(t.id)){list.append(row(t));seen.add(t.id)}}
  cursor=d.nextCursor&&d.nextCursor!==requested?d.nextCursor:null;moreState(!!cursor);
  if(!list.children.length){
   const feedback=listFeedback(cursor?'本页无可见会话，请加载更多':search?'没有匹配的会话':'当前授权工作区暂无会话');
   if(search&&!cursor)catalogAction(feedback,'清除搜索',()=>{$('search').value='';catalog()});
  }
 }catch(e){
  if(!current())return;
  catalogRetry={search,add};catalogFeedback(add,e);
 }finally{clearTimeout(flight.timer);if(current()){catalogFlight=null;catalogLoading=false}}
}
function inlineText(parent,text,images){const tokens=/((?<![\\!])!\[[^\]\n]{0,200}\]\([^()\n]{1,512}\)|\*\*[^*\n]+\*\*|\x60[^\x60\n]+\x60)/g;let pos=0;for(const m of text.matchAll(tokens)){parent.append(document.createTextNode(text.slice(pos,m.index)));if(m[0].startsWith('![')){const item=images?.find(x=>x.markdown===m[0]);parent.append(item?messageImage(item,'span'):document.createTextNode(m[0]));pos=m.index+m[0].length;continue}const el=document.createElement(m[0].startsWith('**')?'strong':'code');el.textContent=m[0].startsWith('**')?m[0].slice(2,-2):m[0].slice(1,-1);parent.append(el);pos=m.index+m[0].length}parent.append(document.createTextNode(text.slice(pos)))}
function codeBlock(lines){const box=document.createElement('div');box.className='code-box';const bar=document.createElement('div');bar.className='code-toolbar';const label=document.createElement('span');label.textContent='代码';const copy=document.createElement('button');copy.type='button';copy.textContent='复制';const pre=document.createElement('pre');pre.textContent=lines.join('\n');copy.onclick=async()=>{try{await navigator.clipboard.writeText(pre.textContent);copy.textContent='已复制';setTimeout(()=>copy.textContent='复制',1500)}catch{copy.textContent='请手动复制'}};bar.append(label,copy);box.append(bar,pre);return box}
function cells(line){return line.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(x=>x.trim())}
function addTable(div,headers,rows){const table=document.createElement('table');table.className='message-table';const head=document.createElement('thead'),body=document.createElement('tbody');function makeRow(values,tag){const tr=document.createElement('tr');for(const value of values){const cell=document.createElement(tag);inlineText(cell,value);tr.append(cell)}return tr}head.append(makeRow(headers,'th'));for(const values of rows)body.append(makeRow(values,'td'));table.append(head,body);div.append(table)}
function content(text,images){const div=document.createElement('div');div.className='message-text';const lines=text.split('\n');let code=null,plain=[];const flush=()=>{if(!plain.length)return;const chunk=document.createElement('div');chunk.className='text-chunk';plain.forEach((line,i)=>{if(i>0)chunk.append(document.createTextNode('\n'));const heading=line.match(/^#{1,4}\s+(.+)$/);if(heading){const h=document.createElement('span');h.className='md-heading';inlineText(h,heading[1],images);chunk.append(h)}else inlineText(chunk,line,images)});div.append(chunk);plain=[]};
 for(let i=0;i<lines.length;i++){const line=lines[i];if(code!==null){if(/^ {0,3}\x60{3,}\s*$/.test(line)){div.append(codeBlock(code));code=null}else code.push(line);continue}if(/^ {0,3}\x60{3,}[^ \x60]*\s*$/.test(line)){flush();code=[];continue}if(line.includes('|')&&i+1<lines.length&&lines[i+1].includes('|')){const head=cells(line),sep=cells(lines[i+1]);if(head.length>=2&&head.length<=12&&head.length===sep.length&&sep.every(x=>/^:?-{3,}:?$/.test(x))){flush();const rows=[];i++;while(i+1<lines.length&&lines[i+1].includes('|')&&cells(lines[i+1]).length===head.length){rows.push(cells(lines[++i]))}addTable(div,head,rows);continue}}plain.push(line)}if(code!==null)div.append(codeBlock(code));flush();return div}
function imageSignature(m){return JSON.stringify(Array.isArray(m.images)?m.images.map(x=>[typeof x?.id==='string'?x.id:null,x?.markdown||null]):[])}
function messageImage(item,tag='figure'){
  const figure=document.createElement(tag);figure.className='message-image';
  const note=document.createElement('span');note.className='image-status';note.textContent='图片暂不可用';
  const valid=uuid.test(active||'')&&/^[a-f0-9]{64}$/.test(item?.id||'');
  if(!valid){figure.append(note);return figure}
  const link='/api/threads/'+active+'/images/'+item.id;
  const img=document.createElement('img');img.alt=item.markdown?.match(/^!\[([^\]]*)\]/)?.[1]||'会话图片';img.loading='lazy';img.decoding='async';
  const retry=document.createElement('button');retry.type='button';retry.textContent='重试';retry.hidden=true;
  img.onload=()=>{note.hidden=true;retry.hidden=true;img.hidden=false};
  img.onerror=()=>{img.hidden=true;note.textContent='图片加载失败';note.hidden=false;retry.hidden=false};
  retry.onclick=()=>{retry.hidden=true;note.textContent='正在加载图片';note.hidden=false;img.hidden=false;img.removeAttribute('src');img.src=link};
  note.textContent='正在加载图片';img.src=link;figure.append(img,note,retry);return figure;
}
function updateMessageText(b,text,images,signature){
 const refs=Array.isArray(images)?images:[],markdown=refs.filter(x=>x?.markdown);
 if(b.messageText!==text||b.markdownSignature!==JSON.stringify(markdown)){
  b.querySelector('.message-text')?.remove();b.insertBefore(content(text,markdown),b.querySelector('.message-images'));b.messageText=text;b.markdownSignature=JSON.stringify(markdown);
 }
 if(b.imageSignature===signature)return;
 b.querySelector('.message-images')?.remove();b.imageSignature=signature;
 const attachments=refs.filter(x=>!x?.markdown);if(!attachments.length)return;
 const group=document.createElement('div');group.className='message-images';
 for(const item of attachments)group.append(messageImage(item));
 b.append(group);
}
function render(all,scroll=false){
 const history=$('history'),prior=previousSignature,changed=[];let sameOrder=Array.isArray(prior)&&prior.length===all.length&&history.children.length===all.length;
 // Compare only fields actually rendered. Keep exact values, not a lossy hash or a full JSON copy.
 if(sameOrder)for(let i=0;i<all.length;i++){const m=all[i],old=prior[i];if(m.id!==old.id||m.role!==old.role){sameOrder=false;break}if(m.text!==old.text||imageSignature(m)!==old.images)changed.push(i);}
 if(sameOrder&&!changed.length)return;
 const box=$('messages'),near=box.scrollHeight-box.scrollTop-box.clientHeight<100;$('chat-welcome').hidden=all.length>0;
 if(sameOrder){for(const i of changed){updateMessageText(history.children[i],all[i].text,all[i].images,imageSignature(all[i]));prior[i].text=all[i].text;prior[i].images=imageSignature(all[i]);}}
 else{
  const existing=new Map([...history.children].map(e=>[e.dataset.messageId,e]));
  all.forEach((m,i)=>{let b=existing.get(m.id);if(!b){b=document.createElement('article');b.className='bubble '+m.role;b.dataset.messageId=m.id;const label=document.createElement('span');label.className='role';const mark=document.createElement('span');mark.className='role-mark';mark.setAttribute('aria-hidden','true');mark.textContent='C';label.append(mark,document.createTextNode(m.role==='user'?'你':'Codex'));b.append(label)}else if(b.className!=='bubble '+m.role){b.className='bubble '+m.role;b.querySelector('.role').lastChild.textContent=m.role==='user'?'你':'Codex';}
   updateMessageText(b,m.text,m.images,imageSignature(m));if(history.children[i]!==b)history.insertBefore(b,history.children[i]||null);existing.delete(m.id)});
  for(const b of existing.values())b.remove();previousSignature=all.map(m=>({id:m.id,role:m.role,text:m.text,images:imageSignature(m)}));
 }
 if(scroll||near)box.scrollTop=box.scrollHeight;
}
let LAST='pocket.last.v1';const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
let restoring=false,restorePending=null,restoreRetry=null,restoreAttempts=0,saveTimer,pendingReadingPosition=null;
const readingPositions=new Map();
function saved(){try{return JSON.parse(localStorage.getItem(LAST)||'null')}catch{return null}}
function savePosition(){
 if(restoring||!active||draft||!hasApplied)return;
 const el=$('messages'),position={id:active,top:Math.round(el.scrollTop),end:el.scrollHeight-el.scrollTop-el.clientHeight<100};
 readingPositions.delete(active);readingPositions.set(active,position);
 if(readingPositions.size>64)readingPositions.delete(readingPositions.keys().next().value);
 try{localStorage.setItem(LAST,JSON.stringify(position))}catch{}
}
function forgetPosition(){try{localStorage.removeItem(LAST)}catch{}}
$('messages').addEventListener('scroll',()=>{clearTimeout(saveTimer);saveTimer=setTimeout(savePosition,150)},{passive:true});
window.addEventListener('pagehide',savePosition);document.addEventListener('visibilitychange',()=>{if(document.hidden)savePosition()});
function clearRestoreLink(raw){const url=new URL(location.href);if(raw!=null&&url.searchParams.get('thread')===raw){url.searchParams.delete('thread');history.replaceState(null,'',url.pathname+url.search+url.hash);}}
function cancelRestore(clearLink=false){clearTimeout(restoreRetry);restoreRetry=null;restoreAttempts=0;const token=restorePending;restorePending=null;if(token){clearTimeout(token.timer);token.controller.abort()}if(clearLink)clearRestoreLink(new URL(location.href).searchParams.get('thread'));}
async function restoreLast(){
 if(active||draft||creating||document.hidden||!navigator.onLine)return;
 const deep=new URL(location.href).searchParams.get('thread'),s=saved(),id=uuid.test(deep||'')?deep:s?.id;if(!uuid.test(id||''))return;
 if(restorePending){if(restorePending.deep===deep)return;cancelRestore();}
 clearTimeout(restoreRetry);restoreRetry=null;restoreAttempts++;
 const controller=new AbortController(),token={view:viewGeneration,deep,controller,timer:setTimeout(()=>controller.abort(),12000)};restorePending=token;
 const current=()=>restorePending===token&&token.view===viewGeneration&&!active&&!draft&&!creating&&!document.hidden&&navigator.onLine&&new URL(location.href).searchParams.get('thread')===deep;
 try{const d=await ownerRead('/api/threads/'+id,controller.signal);if(!current())return;
  if(d?.thread?.id!==id||!Array.isArray(d.messages)||!Array.isArray(d.queue)||!uuid.test(d.snapshotVersion?.epoch||'')||!Number.isSafeInteger(d.snapshotVersion?.sequence)||d.snapshotVersion.sequence<1)throw Error('无法核验会话快照');
  clearTimeout(token.timer);restorePending=null;restoring=true;
  try{await openThread(d.thread,s?.id===id?s:null,false,d);}finally{restoring=false;if(active===id&&!draft)savePosition();}
 }catch(e){if(current()){
  if([403,404].includes(e.status)){if(s?.id===id)forgetPosition();clearRestoreLink(deep);}
  else if((!e.status||e.status>=500||e.status===408)&&restoreAttempts<3)restoreRetry=setTimeout(()=>{restoreRetry=null;void restoreLast()},4000*restoreAttempts);
 }}finally{clearTimeout(token.timer);if(restorePending===token)restorePending=null;}
}
let stream=null,streamHealthy=false,viewGeneration=0,connectionRevision=0,snapshotVersion=null,retiredEpochs=new Set(),hasApplied=false,liveBusy=false,pollFailures=0,pollGeneration=0,pollKick=null;
let olderLoading=null,olderRetry=null;const seenOlderCursors=new Set();
function olderFeedback(text='加载更早的消息',detail='') {const button=$('older');button.textContent=text;button.title=detail;}
function cancelOlder(){olderRetry=null;const token=olderLoading;olderLoading=null;if(token){clearTimeout(token.timer);token.controller.abort()}$('older').disabled=false;olderFeedback();}
function suspendOlder(){
 const token=olderLoading;if(!token)return;cancelOlder();olderRetry={id:token.id,view:token.view,requested:token.requested};
 if(!document.hidden&&!navigator.onLine)olderFeedback('当前离线 · 重试','联网后继续加载');
}
function resumeOlder(){
 const retry=olderRetry;olderRetry=null;
 if(retry&&currentView(retry.id,retry.view)&&olderCursor===retry.requested&&!olderLoading)$('older').onclick();
}
function resetView(){viewGeneration++;cancelRestore(true);snapshotVersion=null;hasApplied=false;pendingReadingPosition=null;liveBusy=false;pollFailures=0;retiredEpochs.clear();cancelOlder();seenOlderCursors.clear();$('older').hidden=true}
function currentView(id,view){return active===id&&view===viewGeneration&&!draft}
function acceptSnapshot(d){
 const stamp=d?.snapshotVersion;
 if(d?.thread?.id!==active||!Array.isArray(d.messages)||!Array.isArray(d.queue)||!uuid.test(stamp?.epoch||'')||!Number.isSafeInteger(stamp.sequence)||stamp.sequence<1||retiredEpochs.has(stamp.epoch))return false;
 if(snapshotVersion?.epoch===stamp.epoch&&stamp.sequence<snapshotVersion.sequence)return false;
 if(snapshotVersion&&snapshotVersion.epoch!==stamp.epoch)retiredEpochs.add(snapshotVersion.epoch);
 snapshotVersion=stamp;return true;
}
function uniqueMessages(messages){const seen=new Set();return messages.filter(m=>{if(seen.has(m.id))return false;seen.add(m.id);return true})}
function combinedMessages(){const fresh=new Set(latest.map(m=>m.id));return uniqueMessages([...older.filter(m=>!fresh.has(m.id)),...latest])}
function cancelSnapshot(){const token=loading;loading=null;if(token){clearTimeout(token.timer);token.controller.abort()}}
function stopLive(){cancelSnapshot();connectionRevision++;pollGeneration++;clearTimeout(interval);pollKick=null;if(stream)stream.close();stream=null;streamHealthy=false}
let latestWindowEpoch=null;
function preserveRollingPrefix(next,epoch,hasOlder){
 // A moving bounded window must not discard already displayed messages between older pages and its new first item.
 // Carry only a proven forward roll: same server epoch, nonempty older cursor, contiguous previous suffix and new tail.
 if(!hasOlder||epoch!==latestWindowEpoch||!next.length||!latest.length)return;
 const shift=latest.findIndex(m=>m.id===next[0].id);
 if(shift<=0||next.length<=latest.length-shift)return;
 if(!latest.slice(shift).every((m,i)=>m.id===next[i].id))return;
 const prefix=latest.slice(0,shift),ids=new Set(prefix.map(m=>m.id));
 older=uniqueMessages([...older.filter(m=>!ids.has(m.id)),...prefix]);
}
function applySnapshot(d,first=false){pollFailures=0;liveBusy=d.lastTurn==='inProgress'||d.queue.length>0;first=first||!hasApplied;if(!first)preserveRollingPrefix(d.messages,d.snapshotVersion?.epoch,typeof d.nextCursor==='string'&&!!d.nextCursor);latestWindowEpoch=d.snapshotVersion?.epoch;hasApplied=true;latest=d.messages;if(first){cancelOlder();olderCursor=d.nextCursor;seenOlderCursors.clear();if(olderCursor)seenOlderCursors.add(olderCursor)}$('older').hidden=!olderCursor;$('title').textContent=d.thread.title;const status=d.thread.flags?.includes('waitingOnApproval')?'请在原生客户端确认授权':d.thread.flags?.includes('waitingOnUserInput')?'请在原生客户端输入':d.queue.length?'有 '+d.queue.length+' 条待处理消息':d.lastTurn==='inProgress'?'正在处理':d.lastTurn==='failed'?'上一轮失败':d.lastTurn==='interrupted'?'上一轮已中止':'已连接节点';setStatus(status,status==='已连接节点'?'ready':status.includes('失败')||status.includes('中止')?'error':'busy');const all=combinedMessages();render(all,first);if(first&&pendingReadingPosition){const saved=pendingReadingPosition;pendingReadingPosition=null;if(!saved.end&&Number.isFinite(saved.top))$('messages').scrollTop=Math.max(0,saved.top)}if(first)savePosition();if(sent&&d.messages.some(m=>m.clientId==='pocket:'+sent)){$('receipt').textContent='原会话已接收消息';sent=null}}
let liveSuspended=document.hidden||!navigator.onLine;
async function refresh(first=false){
 if(liveSuspended||!active||draft||loading?.view===viewGeneration)return;
 const controller=new AbortController(),token={id:active,view:viewGeneration,connection:connectionRevision,version:snapshotVersion,controller,timer:setTimeout(()=>controller.abort(),12000)};loading=token;
 const current=()=>loading===token&&currentView(token.id,token.view)&&token.connection===connectionRevision;
 try{const d=await ownerRead('/api/threads/'+token.id,controller.signal);if(!current()||snapshotVersion!==token.version&&snapshotVersion?.epoch!==d?.snapshotVersion?.epoch||!acceptSnapshot(d))return;applySnapshot(d,first)}
 catch(e){if(current()&&snapshotVersion===token.version){pollFailures=Math.min(4,pollFailures+1);setStatus(controller.signal.aborted?'读取超时，正在等待重连。':e.message,'error')}}
 finally{clearTimeout(token.timer);if(loading===token)loading=null}
}
// Use completion-driven timers: slow requests never accumulate or overlap.
function nextPollDelay(){
 if(!globalThis.POCKET_RELAY_MODE)return 4000;
 if(pollFailures)return Math.min(30000,4000*2**(pollFailures-1));
 return liveBusy?1800:8000;
}
function startLive(id){
 stopLive();const view=viewGeneration,poll=pollGeneration;
 if(!globalThis.POCKET_RELAY_MODE&&typeof EventSource!=='undefined'){
  const es=new EventSource('/api/threads/'+id+'/events');stream=es;
  const current=()=>currentView(id,view)&&stream===es;
  let broken=false;const disconnected=()=>{if(current()&&!broken){broken=true;cancelSnapshot();connectionRevision++;streamHealthy=false;setStatus('连接恢复中…','busy')}};
  es.addEventListener('snapshot',e=>{if(!current())return;try{const d=JSON.parse(e.data);if(!acceptSnapshot(d))return;applySnapshot(d);broken=false;streamHealthy=true}catch{disconnected()}});
  es.onerror=disconnected;es.addEventListener('unavailable',disconnected);
 }
 let pumping=false;const pump=async()=>{if(pumping||poll!==pollGeneration||!currentView(id,view))return;clearTimeout(interval);pumping=true;try{if(!streamHealthy&&!document.hidden&&navigator.onLine)await refresh()}finally{pumping=false;if(poll===pollGeneration&&currentView(id,view))interval=setTimeout(pump,nextPollDelay())}};
 pollKick=pump;interval=setTimeout(pump,nextPollDelay());
}
function suspendLive(){liveSuspended=true;cancelRestore();suspendOlder();stopLive()}
function resumeLive(){
 if(document.hidden||!navigator.onLine)return;
 const restart=liveSuspended;liveSuspended=false;
 if(active&&!draft){if(restart){startLive(active);pollKick();resumeOlder()}}
 else if(!draft&&!creating)restoreLast();
}
document.addEventListener('visibilitychange',()=>document.hidden?suspendLive():resumeLive());
window.addEventListener('online',resumeLive);window.addEventListener('offline',suspendLive);
window.addEventListener('pagehide',suspendLive);window.addEventListener('pageshow',e=>{if(e.persisted)resumeLive()});
document.addEventListener('visibilitychange',()=>document.hidden?suspendCatalog():resumeCatalog());window.addEventListener('offline',suspendCatalog);window.addEventListener('online',resumeCatalog);window.addEventListener('pagehide',suspendCatalog);window.addEventListener('pageshow',e=>{if(e.persisted)resumeCatalog()});
async function openThread(t,position=null,fromSubmission=false,initialSnapshot=null){if(creating&&!fromSubmission)return;if(!fromSubmission&&active===t.id&&!draft&&hasApplied)return;if(active!==t.id)savePosition();position=position||(!fromSubmission?readingPositions.get(t.id):null);saveComposer();resetView();pendingReadingPosition=position;const view=viewGeneration;draft=false;active=t.id;restoreComposer();$('refresh').hidden=false;syncSend();syncSelection();$('chat-welcome').hidden=true;older=[];latest=[];olderCursor=null;previousSignature='';$('history').replaceChildren();$('title').textContent=t.title;setStatus('载入中…','busy');$('receipt').textContent='';$('chat').hidden=false;$('empty').hidden=true;document.body.classList.add('in-chat');stopLive();const poll=pollGeneration;if(initialSnapshot&&acceptSnapshot(initialSnapshot))applySnapshot(initialSnapshot,true);else await refresh(true);if(poll===pollGeneration&&!liveSuspended&&currentView(t.id,view)){startLive(t.id);savePosition()}}
$('new-chat').onclick=()=>{if(creating)return;savePosition();saveComposer();resetView();forgetPosition();draft=true;active=null;restoreComposer();syncSelection();$('chat-welcome').hidden=false;older=[];latest=[];olderCursor=null;previousSignature='';sent=null;stopLive();$('history').replaceChildren();$('older').hidden=true;$('title').textContent='新建聊天';$('refresh').hidden=true;setStatus('发送第一条消息后创建当前节点会话');$('receipt').textContent='';syncSend();$('chat').hidden=false;$('empty').hidden=true;document.body.classList.add('in-chat');$('prompt').focus()};
$('back').onclick=()=>{if(creating)return;savePosition();saveComposer();resetView();forgetPosition();draft=false;active=null;restoreComposer();syncSelection();stopLive();document.body.classList.remove('in-chat');$('chat').hidden=true;$('empty').hidden=false;catalog()};$('refresh').onclick=()=>refresh();$('refresh-catalog').onclick=()=>catalog();$('more').onclick=()=>catalog(true);$('search').oninput=()=>{generation++;cancelCatalog();catalogRetry=null;cursor=null;catalogSearch=null;moreState(false);listFeedback('正在搜索会话…');clearTimeout(searchTimer);searchTimer=setTimeout(()=>catalog(),300)};
$('older').onclick=async()=>{
 if(!active||!olderCursor||olderLoading)return;
 if(!navigator.onLine){olderRetry={id:active,view:viewGeneration,requested:olderCursor};olderFeedback('当前离线 · 重试','联网后继续加载');return}
 olderRetry=null;
 const controller=new AbortController(),token={id:active,view:viewGeneration,requested:olderCursor,controller,timer:setTimeout(()=>controller.abort(),12000)},button=$('older');olderLoading=token;button.disabled=true;olderFeedback('正在加载…');
 const current=()=>olderLoading===token&&currentView(token.id,token.view)&&olderCursor===token.requested;
 try{
  const d=await ownerRead('/api/threads/'+token.id+'?cursor='+encodeURIComponent(token.requested),controller.signal);
  if(!current())return;
  if(d.thread?.id!==token.id||!Array.isArray(d.messages))throw Error('历史消息格式无效');
  const box=$('messages'),height=box.scrollHeight,top=box.scrollTop;
  seenOlderCursors.add(token.requested);
  older=uniqueMessages([...d.messages,...older]);const next=d.nextCursor;
  olderCursor=typeof next==='string'&&next&&!seenOlderCursors.has(next)?next:null;if(olderCursor)seenOlderCursors.add(olderCursor);
  button.hidden=!olderCursor;olderFeedback();render(combinedMessages());box.scrollTop=top+box.scrollHeight-height;savePosition();
 }catch(e){if(current())olderFeedback(controller.signal.aborted?'读取超时 · 重试':navigator.onLine?'读取失败 · 重试':'当前离线 · 重试',controller.signal.aborted?'历史读取超时，请重试。':e.message)}
 finally{clearTimeout(token.timer);if(olderLoading===token){olderLoading=null;button.disabled=false}}
};
let journal=null,pendingKnown=null,pendingRead=null;
const pendingBox=document.createElement('div'),pendingNote=document.createElement('p'),pendingCheck=document.createElement('button'),pendingRelease=document.createElement('button');
pendingBox.hidden=true;pendingNote.setAttribute('role','status');
pendingCheck.type=pendingRelease.type='button';pendingCheck.textContent='核查上次发送';pendingRelease.textContent='已核对，继续';
pendingBox.append(pendingNote,pendingCheck,pendingRelease);$('receipt').after(pendingBox);
const knownJobStates=new Set(['queued','paused','submitted','running','waiting_approval','waiting_quota','succeeded','failed','cancelled','interrupted']);
function confirmedReceipt(d,requestId){
 if(!d||typeof d!=='object'||d.requestId!==requestId||('jobId' in d&&d.jobId!==requestId))return false;
 return 'jobState' in d?knownJobStates.has(d.jobState):d.state==='queued';
}
function confirmedSubmission(d,requestId,target,isNew){
 if(!confirmedReceipt(d,requestId))return false;
 if(d.thread!=null){
  const t=d.thread;
  if(typeof t.id!=='string'||!uuid.test(t.id)||typeof t.title!=='string'||(!isNew&&t.id!==target))return false;
 }
 // Legacy new-chat acknowledgements must contain a conversation. Modern job
 // receipts may be confirmed before the conversation exists; use task center.
 return !isNew||d.thread!=null||knownJobStates.has(d.jobState);
}
function pendingRecord(){
 if(!journal)throw Error('本地发送记录不可用，未发送消息；请恢复浏览器存储后刷新');
 return journal.read();
}
function samePendingRecord(a,b){return !!a&&!!b&&a.requestId===b.requestId&&a.target===b.target&&a.fingerprint===b.fingerprint}
function showPending(message){
 try{
  const record=pendingRecord();pendingBox.hidden=!record;
  if(record){pendingNote.textContent=message||(samePendingRecord(pendingKnown?.record,record)&&pendingKnown.confirmed?'服务器已记录上次发送，请核对任务中心或原会话，再确认继续。':'上次发送尚待核查。相同内容可使用原请求重试，不要另建重复请求。');pendingCheck.disabled=creating;pendingRelease.disabled=creating||!!pendingRead}
 }catch{pendingBox.hidden=false;pendingNote.textContent='本地发送记录不可读取。为避免重复提交，暂不可发送；请先核对原会话。';pendingCheck.disabled=pendingRelease.disabled=true}
}
function cancelPendingCheck(){const token=pendingRead;pendingRead=null;if(token){clearTimeout(token.timer);token.controller.abort()}}
function currentPendingCheck(token){
 if(pendingRead!==token)return false;
 try{return samePendingRecord(pendingRecord(),token.record)}catch{return false}
}
async function checkPending(){
 cancelPendingCheck();if(creating){showPending();return}
 let record;try{record=pendingRecord()}catch{showPending();return}
 if(!record){pendingKnown=null;showPending();return}
 pendingKnown=null;
 const controller=new AbortController(),token={record,controller,timer:null};pendingRead=token;
 let cancel,message;
 try{
  showPending('正在核查上次发送…');
  const deadline=new Promise((_,reject)=>{cancel=()=>reject(Error('核查超时'));controller.signal.addEventListener('abort',cancel,{once:true});token.timer=setTimeout(()=>controller.abort(),10000)});
  const d=await Promise.race([api('/api/submissions/'+record.requestId,{signal:controller.signal}),deadline]);
  if(!currentPendingCheck(token)||controller.signal.aborted)return;
  pendingKnown={record,confirmed:d?.found===true&&confirmedReceipt(d,record.requestId)};
  message=pendingKnown.confirmed?'服务器已记录上次发送，请核对任务中心或原会话，再确认继续。':'上次发送结果仍未确认。可用相同内容重试原请求 ID，或核对后明确继续。';
 }catch{
  if(currentPendingCheck(token))message=controller.signal.aborted?'核查超时，请手动重试或核对原会话。':'暂无法核查上次发送。为避免重复，请核对原会话或重试相同内容。';
 }finally{
  clearTimeout(token.timer);if(cancel)controller.signal.removeEventListener('abort',cancel);
  if(pendingRead===token){const current=currentPendingCheck(token);pendingRead=null;if(!current)pendingKnown=null;showPending(current?message:undefined)}
 }
}
pendingCheck.onclick=checkPending;
pendingRelease.onclick=async()=>{
 if(creating||pendingRead)return;
 try{
  if(!journal)pendingRecord();
  await journal.exclusive(async()=>{
  const record=pendingRecord();if(!record)return;
  const known=samePendingRecord(pendingKnown?.record,record)&&pendingKnown.confirmed;
  if(!confirm(known?'确认已核对上次发送结果，并继续新消息？':'上次发送尚未确认。解除保护将允许新请求 ID，可能造成重复执行。只有在核对原会话后才继续，确定？'))return;
  if(!journal.settle(record.requestId))throw Error('上次发送记录已变更');
  pendingKnown=null;showPending();$('receipt').textContent='已明确解除上次发送保护。';
 });
 }catch(e){$('receipt').textContent=e.message;showPending()}
};
async function payloadFingerprint(id,text,ids){
 const bytes=new TextEncoder().encode(JSON.stringify([id,text,ids]));
 const digest=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}
$('compose').onsubmit=async e=>{
 e.preventDefault();if((!active&&!draft)||creating||(!$('prompt').value.trim()&&!attachments.length))return;
 const btn=$('send'),text=$('prompt').value,id=active,isNew=draft;cancelPendingCheck();if(pickerScope)pickerScope.cancelled=true;creating=true;btn.disabled=$('new-chat').disabled=$('attach').disabled=true;$('prompt').readOnly=true;showFiles();showPending();let attempted=false;
 try{
  if(!journal)pendingRecord();
  await journal.exclusive(async()=>{
  const previous=pendingRecord();
  if(previous&&(previous.target!==id||attachments.some(x=>!x.id)))throw Error('上次发送尚待核查，不能以不同会话或新附件创建请求；请先核对');
  const ids=await uploadFiles(),fingerprint=await payloadFingerprint(id,text,ids);
  const requestId=journal.claim(id,fingerprint);pendingKnown=null;showPending();
  $('receipt').textContent='正在发送…';attempted=true;
  const d=await submissionRequest(isNew?'/api/threads/new':'/api/threads/'+id+'/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,requestId,attachments:ids,enqueue:true})},60000,'发送等待超时，结果尚未确认');
  if(!confirmedSubmission(d,requestId,id,isNew)){
   $('receipt').textContent='发送回执未确认，请核对原会话或任务中心。';
   showPending();return;
  }
  if(!journal.settle(requestId))throw Error('发送已记录，但本地发送记录已改变；请核对原会话');
  pendingKnown=null;showPending();
  if(['waiting_quota','failed','cancelled','interrupted'].includes(d.jobState)){
   $('prompt').value='';clearFiles();$('receipt').textContent=d.reason||'任务已记录，请在任务中心核对，不要重复发送。';$('show-jobs').click();return;
  }
  if(!d.thread&&(isNew||['queued','paused'].includes(d.jobState))){$('prompt').value='';clearFiles();$('receipt').textContent=['queued','paused'].includes(d.jobState)?'已排队，请在任务中心查看':'已提交，在任务中心查看';$('show-jobs').click();return}
  if(isNew&&d.thread){$('prompt').value='';clearFiles();await openThread(d.thread,null,true);sent=requestId;catalog()}
  else if(!isNew&&active===id){$('prompt').value='';clearFiles();sent=requestId;refresh()}
  $('receipt').textContent=isNew?'新会话已创建，等待回复':'已加入原会话队列，等待回复';
 });
 }catch(e){$('receipt').textContent=e.message+(attempted?'。请先核对，或用完全相同内容重试原请求。':'。消息未提交。');showPending()}
 finally{creating=false;btn.disabled=$('new-chat').disabled=$('attach').disabled=false;$('prompt').readOnly=false;showFiles();showPending()}
};
if(/iPhone|iPad|iPod/.test(navigator.userAgent)&&!navigator.standalone&&!matchMedia('(display-mode: standalone)').matches)$('install-tip').hidden=false;
// A browser subscription is not evidence that the station registered it.
let pushRegistration=null,pushKey=null,pushSubscription=null,pushVerified=null,pushBusy=false,pushRead=null,pushRetry=false;
function notifyLabel(message){$('notify-label').textContent=message}
function pushSupported(){return 'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window}
function pushKeyMatches(sub){
 const actual=sub?.options?.applicationServerKey;
 if(!actual||!pushKey)return null;
 try{const bytes=new Uint8Array(actual);return bytes.length===pushKey.length&&bytes.every((v,i)=>v===pushKey[i])}catch{return null}
}
function renderPushLabel(){notifyLabel(!pushSubscription?'开启通知':pushKeyMatches(pushSubscription)===false?'重新绑定通知':pushVerified===true?'通知已开启':pushVerified===false?'同步通知':'核验通知')}
function setPushBusy(value){pushBusy=value;$('notify-toggle').disabled=value}
function pushKeyBytes(value){const decoded=atob(value.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(value.length/4)*4,'='));return Uint8Array.from(decoded,c=>c.charCodeAt(0))}
function pushRequest(route,data,signal){const url='/api/push/'+route,options={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)};return signal?api(url,{...options,signal}):submissionRequest(url,options,15000,'通知请求等待超时，结果尚未确认')}
function currentPushRead(token){return pushRead===token&&!token.controller.signal.aborted}
async function boundedPushRead(token,operation){
 const signal=token.controller.signal;let abort;const timer=setTimeout(()=>token.controller.abort(),15000);
 const cancelled=new Promise((_,reject)=>{abort=()=>reject(Error('通知读取已超时或取消'));if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true})});
 try{return await Promise.race([Promise.resolve().then(()=>{if(!currentPushRead(token))throw Error('通知读取已取消');return operation(signal)}),cancelled])}
 finally{clearTimeout(timer);signal.removeEventListener('abort',abort)}
}
function suspendPushRead(){const token=pushRead;if(!token)return;pushRead=null;pushRetry=true;token.controller.abort();setPushBusy(false)}
function resumePushRead(){if(pushRetry&&!document.hidden&&navigator.onLine&&!pushBusy)preparePush()}
async function readyPushRegistration(){let timer;try{return await Promise.race([(async()=>{await navigator.serviceWorker.register('/sw.js');return navigator.serviceWorker.ready})(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('通知准备超时')),12000)})])}finally{clearTimeout(timer)}}
async function verifyPushRegistration(token=null){
 const status=$('notify-status'),current=()=>!token||currentPushRead(token);if(!current())return;
 if(!pushSubscription){pushVerified=false;renderPushLabel();return}
 pushVerified=null;
 if(pushKeyMatches(pushSubscription)===false){status.textContent='浏览器通知订阅使用其他节点或旧密钥，请点击重新绑定通知。';renderPushLabel();return}
 try{
  const data=pushSubscription.toJSON(),d=token?await boundedPushRead(token,signal=>pushRequest('status',data,signal)):await pushRequest('status',data);if(!current())return;if(typeof d.enabled!=='boolean')throw Error('通知状态未确认');
  pushVerified=d.enabled;status.textContent=d.enabled?'通知已在当前节点登记。':'浏览器订阅尚未在节点登记，点击同步通知即可。';
 }catch(e){if(token&&pushRead===token){pushRetry=true;if(token.controller.signal.aborted){status.textContent='通知状态读取超时，请稍后重试。';renderPushLabel();return}}if(!current())return;status.textContent=e.status===404?'当前节点版本暂不支持通知核验，请更新节点。':'通知状态暂无法核验，请稍后重试。'}
 renderPushLabel();
}
async function preparePush(){
 if(!pushSupported()||pushBusy)return;
 if(document.hidden||!navigator.onLine){pushRetry=true;return}
 const token={controller:new AbortController()};pushRead=token;pushRetry=false;setPushBusy(true);pushKey=null;
 try{
  const reg=await boundedPushRead(token,()=>readyPushRegistration());if(!currentPushRead(token))return;
  const sub=await boundedPushRead(token,()=>reg.pushManager.getSubscription());if(!currentPushRead(token))return;
  pushRegistration=reg;pushSubscription=sub;pushVerified=sub?null:false;renderPushLabel();
  const config=await boundedPushRead(token,signal=>api('/api/push/key',{signal}));if(!currentPushRead(token))return;pushKey=pushKeyBytes(config.key);
  if(pushSubscription)await verifyPushRegistration(token);
 }catch{if(pushRead===token){pushRetry=true;$('notify-status').textContent='通知服务暂不可用，请稍后重试。';renderPushLabel()}}
 finally{if(pushRead===token){pushRead=null;setPushBusy(false)}}
}
document.addEventListener('visibilitychange',()=>document.hidden?suspendPushRead():resumePushRead());window.addEventListener('offline',suspendPushRead);window.addEventListener('online',resumePushRead);window.addEventListener('pagehide',suspendPushRead);window.addEventListener('pageshow',e=>{if(e.persisted)resumePushRead()});
$('notify-toggle').onclick=async()=>{
 const status=$('notify-status');if(pushBusy)return;
 if(!pushSupported()){status.textContent='iPhone 请先将 Codex Pocket 添加到主屏幕，再从主屏幕打开开启通知。';return}
 if(!pushRegistration||!pushKey){await preparePush();return}
 pushRetry=false;setPushBusy(true);
 try{
  if(pushSubscription&&pushKeyMatches(pushSubscription)===false){
   if(Notification.permission==='denied'){status.textContent='通知权限已关闭，请从系统设置允许 Codex Pocket 通知。';return}
   const old=pushSubscription;pushVerified=null;status.textContent='正在重新绑定通知…';
   // Rebind is user-initiated. Never register an incompatible old browser subscription.
   try{await old.unsubscribe()}catch{}
   pushSubscription=await pushRegistration.pushManager.getSubscription();
   if(pushSubscription&&pushKeyMatches(pushSubscription)!==true){status.textContent='旧订阅尚未清理，请稍后重新绑定。';return}
   pushVerified=false;
  }
  if(pushSubscription&&pushVerified===null){await verifyPushRegistration();return}
  if(pushSubscription&&pushVerified===true){
   const sub=pushSubscription;pushVerified=null;
   const d=await pushRequest('unsubscribe',{endpoint:sub.endpoint});if(d.enabled!==false)throw Error('服务端尚未确认关闭通知');
   pushVerified=false;
   try{await sub.unsubscribe();pushSubscription=await pushRegistration.pushManager.getSubscription();status.textContent=pushSubscription?'节点通知已关闭，浏览器订阅尚未清理。':'通知已关闭'}
   catch{status.textContent='节点通知已关闭，浏览器订阅尚未清理。'}
   return
  }
  if(Notification.permission==='denied'){status.textContent='通知权限已关闭，请从系统设置允许 Codex Pocket 通知。';return}
  if(!pushSubscription)pushSubscription=await pushRegistration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:pushKey});
  if(pushKeyMatches(pushSubscription)===false){pushVerified=null;status.textContent='浏览器订阅密钥尚未匹配，请重新绑定通知。';return}
  pushVerified=null;
  const d=await pushRequest('subscribe',pushSubscription.toJSON());if(d.enabled!==true)throw Error('服务端尚未确认登记通知');
  pushVerified=true;status.textContent='任务完成或等待电脑端确认时，将发送通知。';
 }catch(e){status.textContent=Notification.permission==='denied'?'通知权限未开启，请在系统设置中允许。':'通知设置暂未确认：'+e.message}
 finally{renderPushLabel();setPushBusy(false)}
};
function startCatalog(id){
 LAST+=':'+id;
 const journalKey='pocket.pending.v1:'+id;
 try{journal=createSubmissionJournal(localStorage,journalKey,()=>crypto.randomUUID())}catch{journal=null}
 window.addEventListener('storage',e=>{if(e.key===journalKey||e.key===null){cancelPendingCheck();pendingKnown=null;showPending()}});
 showPending();checkPending();
 document.querySelector('main').inert=false;
 preparePush();catalog();restoreLast();
}
