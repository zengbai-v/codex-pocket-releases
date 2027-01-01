'use strict';
const os=require('node:os');const http=require('node:http');const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');const {execFile}=require('node:child_process');
const {Rpc}=require('./rpc.cjs');const {listExports,download}=require('./exports.cjs');const {makeVerifier,HOST,ORIGIN}=require('./access.cjs');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const {isEligibleThread:allowed}=require('./history-roots.cjs');
const trim=(s,n=240)=>typeof s==='string'?s.slice(0,n):'';
class HttpError extends Error{constructor(status,message){super(message);this.status=status}}
let clientPromise;async function getClient(){if(!clientPromise)clientPromise=new Rpc().init().catch(e=>{clientPromise=null;throw e});const client=await clientPromise;if(client.closed){clientPromise=null;return getClient()}return client}
function info(t){return{id:t.id,title:trim(t.name||t.preview||'未命名会话'),folder:trim(path.win32.basename(t.cwd||''),100),updatedAt:t.updatedAt,status:t.status?.type||'unknown',flags:t.status?.activeFlags||[]}}
// Image refs are minted solely from authorized thread snapshots; RPC images use only the official image reader.
const MAX_CHAT_IMAGE=7*1024*1024;
const refString=x=>typeof x==='string'&&x.length>0&&x.length<=512&&!/[\x00-\x1f]/.test(x);
// Only assistant-authored, observed ordinary relative image references are eligible.
function relativeImage(raw){
 if(typeof raw!=='string'||raw.length>512||/%(?:2f|5c|00|25)/i.test(raw))return null;
 let v;try{v=decodeURIComponent(raw)}catch{return null}
 if(v.startsWith('./'))v=v.slice(2);
 if(!v||/[\\/:*?"<>|#%\x00-\x1f]/.test(v.replaceAll('/',''))||/[\\:#?%]/.test(v))return null;
 const parts=v.split('/');
 if(parts.some(x=>!x||x==='.'||x==='..'||/[. ]$/.test(x)||/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(x)))return null;
 return /\.(?:png|jpe?g|gif|webp)$/i.test(v)?parts:null;
}
function markdownRefs(text){
 const found=[];let fenced=false;
 for(const line of text.split('\n')){
  if(/^ {0,3}(?:`{3,}|~{3,})/.test(line)){fenced=!fenced;continue}
  if(fenced||/^ {4}|^\t/.test(line))continue;
  for(const m of line.replace(/`+[^`\n]*`+/g,m=>' '.repeat(m.length)).matchAll(/(?<![\\!])!\[([^\]\n]{0,200})\]\(([^()\n]{1,512})\)/g)){
   const parts=relativeImage(m[2]);if(parts)found.push({markdown:m[0],parts});if(found.length>=32)return found;
  }
 }
 return found;
}
function msgs(turns,registerImage){
 const image=(t,i,index,source)=>{
  const r=source?.imageRef;
  if(!registerImage||!refString(t.id)||!refString(i.id)||index>1000||r&&(r.turnId!==t.id||r.itemId!==i.id||r.index!==index||r.sourceKey!=null&&!refString(r.sourceKey)))return {unavailable:true};
  return registerImage({turnId:t.id,itemId:i.id,index,...(r?.sourceKey?{sourceKey:r.sourceKey}:{})});
 };
 return turns.flatMap(t=>(t.items||[]).flatMap(i=>{
  if(i.type==='userMessage'){
   const text=[],images=[];
   (i.content||[]).forEach((x,index)=>{
    if(x.type==='text')text.push(x.text.split('\n\nAttached local files (user-provided;')[0]);
    else if(x.type==='image'||x.type==='localImage')images.push(image(t,i,index,x));
    else text.push('[附件]');
   });
   return [{id:i.id,role:'user',text:text.join('\n'),clientId:i.clientId||null,...(images.length?{images}:{})}];
  }
  if(i.type==='agentMessage'){
   const text=trim(i.text,200000),images=registerImage&&refString(t.id)&&refString(i.id)?markdownRefs(text).map(r=>({...registerImage({turnId:t.id,itemId:i.id,markdown:r.markdown,parts:r.parts}),markdown:r.markdown})):[];
   return [{id:i.id,role:'assistant',text,...(images.length?{images}:{})}];
  }
  if(i.type==='imageGeneration'&&i.status==='completed')return [{id:i.id,role:'assistant',text:'',images:[image(t,i,0,i)]}];
  return [];
 }));
}
function imageBytes(result){
 const value=result?.url??result?.result;
 if(typeof value!=='string'||value.length>Math.ceil(MAX_CHAT_IMAGE/3)*4+64)throw new HttpError(413,'图片超过显示上限');
 const data=value.match(/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
 const raw=data?data[2]:value;
 if(!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)||raw.length%4===1)throw new HttpError(415,'图片格式不支持');
 const bytes=Buffer.from(raw,'base64');
 if(!bytes.length||bytes.length>MAX_CHAT_IMAGE||bytes.toString('base64').replace(/=+$/,'')!==raw.replace(/=+$/,''))throw new HttpError(415,'图片数据无效');
 return rasterBytes(bytes,data?.[1]);
}
function rasterBytes(bytes,declared){
 const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 const webp=bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
 const gif=['GIF87a','GIF89a'].includes(bytes.toString('ascii',0,6));
 const mime=png?'image/png':jpeg?'image/jpeg':webp?'image/webp':gif?'image/gif':null;
 if(!mime||declared&&declared!==mime)throw new HttpError(415,'图片格式不支持');
 return {bytes,mime};
}
const diskKey=p=>process.platform==='win32'?p.toLowerCase():p;
function localRaster(cwd,parts){
 const fail=()=>new HttpError(404,'图片文件不可访问');
 if(typeof cwd!=='string'||!path.isAbsolute(cwd)||/^[/\\]{2}/.test(cwd)||process.platform==='win32'&&!/^[a-z]:[\\/]/i.test(cwd))throw fail();
 const root=fs.realpathSync.native(cwd);
 if(diskKey(root)!==diskKey(path.resolve(cwd)))throw fail();
 const resolveFile=()=>{
  let target=root;
  for(const [i,part] of parts.entries()){
   target=path.join(target,part);
   const st=fs.lstatSync(target);
   if(st.isSymbolicLink()||i<parts.length-1&&!st.isDirectory()||i===parts.length-1&&(!st.isFile()||st.nlink!==1))throw fail();
  }
  const real=fs.realpathSync.native(target),rel=path.relative(root,real);
  if(!rel||rel==='..'||rel.startsWith('..'+path.sep)||path.isAbsolute(rel)||diskKey(real)!==diskKey(target))throw fail();
  return {real,stat:fs.statSync(real,{bigint:true})};
 };
 const before=resolveFile();
 const same=(a,b)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.nlink===1n&&b.nlink===1n;
 const fd=fs.openSync(before.real,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
 try{
  const st=fs.fstatSync(fd,{bigint:true}),now=resolveFile();
  if(!st.isFile()||!same(st,before.stat)||!same(st,now.stat))throw fail();
  if(st.size<1n||st.size>BigInt(MAX_CHAT_IMAGE))throw new HttpError(413,'图片超过显示上限');
  const bytes=Buffer.alloc(Number(st.size));let n=0;
  while(n<bytes.length){const read=fs.readSync(fd,bytes,n,bytes.length-n,n);if(!read)throw fail();n+=read}
  if(!same(st,fs.fstatSync(fd,{bigint:true}))||!same(st,resolveFile().stat))throw fail();
  return rasterBytes(bytes);
 }finally{fs.closeSync(fd)}
}
function json(res,status,value){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value))}
async function body(req,limit=65536){if(!String(req.headers['content-type']||'').startsWith('application/json'))throw new HttpError(415,'仅支持 JSON');req.setEncoding('utf8');let s='';for await(const c of req){s+=c;if(Buffer.byteLength(s)>limit)throw new HttpError(413,'消息过长')}try{return JSON.parse(s)}catch{throw new HttpError(400,'无效请求')}}
function scoped(t,root){const key=p=>process.platform==="win32"?path.resolve(p).toLowerCase():path.resolve(p);return allowed(t)&&(!root||t.cwd&&path.isAbsolute(t.cwd)&&[root].flat().some(r=>key(r)===key(t.cwd)))}
async function list(rpc,cursor,search,root){const x=await rpc.request('thread/list',{currentAccountOnly:true,...(root?{cwd:root}:{}),limit:40,sortKey:'updated_at',sourceKinds:['appServer','cli','vscode'],archived:false,...(cursor?{cursor}:{}),...(search?{searchTerm:search}:{})});return{threads:x.data.filter(t=>scoped(t,root)).map(info),nextCursor:x.nextCursor}}
async function permitted(rpc,id,root){if(!UUID.test(id))throw new HttpError(400,'Invalid conversation ID');const x=await rpc.request('thread/list',{currentAccountOnly:true,includedThreadIds:[id],limit:1,sourceKinds:['appServer','cli','vscode']});const t=x.data.find(t=>t.id===id&&scoped(t,root));if(!t)throw new HttpError(404,'会话不可访问');return root?path.resolve(t.cwd):t.cwd}
async function detail(rpc,id,cursor,alreadyAllowed=false,root,registerImage){if(!alreadyAllowed)await permitted(rpc,id,root);const meta=await rpc.request('thread/read',{threadId:id,includeTurns:false});
 if(meta.thread.id!==id||root&&!scoped(meta.thread,root))throw new HttpError(404,'会话不可访问');
 let turns,nextCursor=null;
 try{let x=await rpc.request('thread/turns/list',{threadId:id,limit:30,sortDirection:'desc',itemsView:'full',deferImages:true,...(cursor?{cursor}:{})});turns=x.data.reverse();nextCursor=x.nextCursor}
 catch(e){if(cursor||root)throw e;let x=await rpc.request('thread/read',{threadId:id,includeTurns:true});turns=x.thread.turns||[]}
 const q=await rpc.request('thread/queue/list',{threadId:id,limit:100});
 return{thread:info(meta.thread),messages:msgs(turns,registerImage?ref=>registerImage(ref,meta.thread.cwd):undefined),lastTurn:turns.at(-1)?.status??null,turnStates:turns.map(t=>({id:t.id,status:t.status,clientIds:(t.items||[]).filter(i=>i.type==='userMessage'&&i.clientId).map(i=>i.clientId)})),queue:q.data.map(x=>({id:x.clientUserMessageId})),nextCursor}
}
function wake(id){if(process.platform!=="win32")return;if(!UUID.test(id))return;execFile('powershell.exe',['-NoProfile','-Command',"Start-Process -FilePath 'codex://threads/wake/"+id+"'"],{windowsHide:true},()=>{})}
const MAX_UPLOAD=25*1024*1024;
function safeName(value){
 let name;try{name=decodeURIComponent(String(value||''))}catch{throw new HttpError(400,'Invalid filename')}
 if(!name||name.length>180||/[<>:"/\\|?*\x00-\x1f]/u.test(name)||/[. ]$/.test(name)||/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name))throw new HttpError(400,'Invalid filename');
 return name;
}
function attachmentPath(root,id){
 if(typeof id!=='string'||!UUID.test(id))throw new HttpError(400,'Invalid attachment ID');
 const directory=path.join(root,id);try{
  if(fs.lstatSync(root).isSymbolicLink()||fs.lstatSync(directory).isSymbolicLink()||fs.realpathSync(directory)!==path.join(fs.realpathSync(root),id))throw Error('unsafe directory');
  const names=fs.readdirSync(directory);if(names.length!==1)throw Error('missing file');
  const name=safeName(encodeURIComponent(names[0])),file=path.join(directory,name);
  const st=fs.lstatSync(file);if(!st.isFile()||st.nlink!==1||st.isSymbolicLink()||fs.realpathSync(file)!==path.join(fs.realpathSync(directory),name))throw Error('unsafe file');
  return file;
 }catch{throw new HttpError(400,'Attachment not available')}
}
async function upload(req,root,max){
 if(req.headers['content-type']!=='application/octet-stream')throw new HttpError(415,'Upload requires binary data');
 const name=safeName(req.headers['x-pocket-filename']),requested=req.headers['x-pocket-upload-id'];
 if(requested!==undefined&&(typeof requested!=='string'||!UUID.test(requested)))throw new HttpError(400,'Invalid upload ID');
 if(Number(req.headers['content-length'])>max)throw new HttpError(413,'File exceeds limit');
 const chunks=[];let bytes=0;
 for await(const chunk of req){bytes+=chunk.length;if(bytes>max)throw new HttpError(413,'File exceeds limit');chunks.push(chunk)}
 if(!bytes)throw new HttpError(400,'Empty file');
 const id=(requested??crypto.randomUUID()).toLowerCase(),directory=path.join(root,id),data=Buffer.concat(chunks);
 fs.mkdirSync(root,{recursive:true});if(fs.lstatSync(root).isSymbolicLink())throw new HttpError(403,'附件目录不可用');
 function existing(){
  try{fs.lstatSync(directory)}catch(e){if(e.code==='ENOENT')return false;throw e}
  try{
   const file=attachmentPath(root,id);
   if(path.basename(file)!==name||fs.statSync(file).size!==bytes||!fs.readFileSync(file).equals(data))throw Error('different upload');
   return true;
  }catch{throw new HttpError(409,'附件上传编号已使用，但文件名或内容不一致')}
 }
 // A lost reply can be retried with the original ID; an unrelated file is never replaced.
 if(existing())return {id,name,size:bytes};
 const stage=fs.mkdtempSync(path.join(root,'.upload-')),stagedFile=path.join(stage,name);
 try{
  fs.writeFileSync(stagedFile,data,{flag:'wx'});
  try{fs.renameSync(stage,directory)}catch(e){if(!existing())throw e}
 }finally{
  // Only remove the transient file and directory created by this request.
  if(fs.existsSync(stage)){try{fs.unlinkSync(stagedFile)}catch(e){if(e.code!=='ENOENT')throw e}fs.rmdirSync(stage)}
 }
 return {id,name,size:bytes};
}
function messageInput(d,root){
 if(!d||typeof d!=='object')throw new HttpError(400,'Invalid message');
 const ids=d.attachments??[];
 if(!Array.isArray(ids)||ids.length>5||new Set(ids).size!==ids.length||!UUID.test(d.requestId||'')||typeof d.text!=='string'||d.text.length>20000||(!d.text.trim()&&!ids.length))throw new HttpError(400,'Invalid message or attachments');
 const files=ids.map(id=>attachmentPath(root,id)),digest=crypto.createHash('sha256').update(ids.length?JSON.stringify([d.text,ids]):d.text).digest('hex');
 const content=d.text+(files.length?'\n\nAttached local files (user-provided; read only as requested, do not execute):\n'+files.map(f=>JSON.stringify(f)).join('\n'):'');
 const input=[{type:'text',text:content,text_elements:[]}];
 for(const f of files){const ext=path.extname(f).toLowerCase();if(!['.png','.jpg','.jpeg','.webp'].includes(ext))continue;const b=Buffer.alloc(12),fd=fs.openSync(f,'r');try{fs.readSync(fd,b,0,b.length,0)}finally{fs.closeSync(fd)}const png=b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),jpeg=b[0]===255&&b[1]===216&&b[2]===255,webp=b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP';if((ext==='.png'&&png)||(['.jpg','.jpeg'].includes(ext)&&jpeg)||(ext==='.webp'&&webp))input.push({type:'localImage',path:f})}
 return {digest,input};
}
function createServer({verify,client=getClient,wakeThread=wake,receiptDir=path.join(__dirname,'data'),newClient=()=>new Rpc().init(),newChatCwd=path.join(os.homedir(),'Documents','Codex','CodexPocket Chats'),host=HOST,origin=ORIGIN,uploadDir=path.join(newChatCwd,'Attachments'),uploadMaxBytes=MAX_UPLOAD,exportDir=path.join(newChatCwd,'Exports'),pushEnabled=false,pushFactory=null,auth,station,admin,tls,updates,historyRoots=[],hudHome=null,phoneKey=null}={}){
 if(!verify||!host||!origin)throw Error('Verifier and hostname are required');fs.mkdirSync(receiptDir,{recursive:true});
 const root=station?newChatCwd:null;
 const roots=station?[...new Set([root,...historyRoots].map(p=>path.resolve(p)))]:null;
 const sample=require('./metrics.cjs').sampler(newChatCwd,client);
 function running(){return queue?.running()?1:0}
 async function capacity(){
  const {disk,memory}=await require('./metrics.cjs').resources(root);
  if(disk.total-disk.used<256*1024**2||memory.total-memory.used<128*1024**2)throw new HttpError(503,'磁盘或内存不足，请先释放资源');
 }
 const lastSend=new Map();let lastNew=0;
 const push=pushEnabled?(pushFactory||require('./push.cjs').createPush)({dir:receiptDir,nodeId:station?.nodeId,detail:(id,requestId)=>{
  if(!station)return snapshot(id,null);
  const j=queue.get(requestId);
  if(!j?.turnId||j.threadId!==id)return {};
  const status={succeeded:'completed',failed:'failed',cancelled:'interrupted',waiting_quota:'failed',interrupted:'interrupted'}[j.state];
  return {thread:{flags:j.state==='waiting_approval'?['waitingOnApproval']:[]},turnStates:[{status,clientIds:['pocket:'+requestId]}]};
 },subject:origin.startsWith('https://')?origin:'mailto:owner@example.com'}):null;
 function follow(id,requestId){try{push?.track(id,requestId)}catch{}}
 const live=new Map(),snapshotInflight=new Map(),snapshotEpoch=crypto.randomUUID();let streams=0,snapshotSequence=0;
 const imageRefs=new Map(),imageSecret=crypto.randomBytes(32);let pictureReads=0;
 function registerImage(threadId,ref,cwd){
  const key=crypto.createHmac('sha256',imageSecret).update(JSON.stringify([threadId,ref,ref.markdown?cwd:null])).digest('hex');
  imageRefs.delete(key);imageRefs.set(key,{threadId,ref,cwd});
  if(imageRefs.size>4096)imageRefs.delete(imageRefs.keys().next().value);
  return {id:key};
 }
 async function readImage(req,res,id,key){
  const entry=imageRefs.get(key);
  if(!entry||entry.threadId!==id)throw new HttpError(404,'图片已失效，请刷新原会话');
  if(pictureReads>=4)throw new HttpError(429,'图片正在加载，请重试');
  pictureReads++;
  try{
   const rpc=await client();const cwd=await permitted(rpc,id,roots);
   let picture;
   if(entry.ref.markdown){
    if(typeof cwd!=='string'||typeof entry.cwd!=='string'||diskKey(path.resolve(cwd))!==diskKey(path.resolve(entry.cwd)))throw new HttpError(404,'图片工作区已变更');
    try{picture=localRaster(cwd,entry.ref.parts)}catch(e){if(e instanceof HttpError)throw e;throw new HttpError(404,'图片文件不可访问')}
   }else picture=imageBytes(await rpc.request('thread/images/read',{threadId:id,...entry.ref},15000));
   if(auth&&!auth.session(req))throw new HttpError(401,'请重新登录');
   const currentCwd=await permitted(rpc,id,roots);if(entry.ref.markdown&&(!currentCwd||diskKey(path.resolve(currentCwd))!==diskKey(path.resolve(cwd))))throw new HttpError(404,'图片工作区已变更');if(auth&&!auth.session(req))throw new HttpError(401,'请重新登录');
   const {bytes,mime}=picture;
   res.writeHead(200,{'Content-Type':mime,'Content-Length':bytes.length});res.end(bytes);
  }finally{pictureReads--}
 }
 const queue=station&&!admin?require('./jobs.cjs').jobs({file:path.join(receiptDir,'jobs.sqlite'),nodeId:station.nodeId,launch,inspect,findDispatched}):null;
 async function inspect(threadId,turnId){
  const rpc=await client();
  await permitted(rpc,threadId,roots);
  const {data}=await rpc.request('thread/turns/list',{threadId,itemsView:'notLoaded',limit:50,sortDirection:'desc'});
  return data.find(t=>t.id===turnId);
 }
 async function findDispatched(threadId,jobId){
  const rpc=await client();
  await permitted(rpc,threadId,roots);
  const page=await rpc.request('thread/turns/list',{threadId,itemsView:'full',deferImages:true,limit:50,sortDirection:'desc'});
  // A bounded complete page only: no prompt text matching, scanning other conversations or guessing from timestamps.
  const data=page?.data;
  if(!Array.isArray(data)||data.length>50||page.nextCursor!=null||data.length===50&&page.nextCursor!==null||data.some(t=>typeof t?.id!=='string'||!t.id||!Array.isArray(t.items)||t.itemsView&&t.itemsView!=='full')||new Set(data.map(t=>t.id)).size!==data.length)
   return {reason:'原会话记录不完整，无法安全绑定原执行；队列保持暂停'};
  const matches=data.flatMap(t=>t.items.filter(i=>i?.type==='userMessage'&&i.clientId==='pocket:'+jobId).map(()=>t));
  if(matches.length!==1)return {reason:matches.length?'原提交标识出现多次，无法安全绑定；队列保持暂停':'尚未找到原提交标识；请稍后重新核查，队列保持暂停'};
  const {id,status,error}=matches[0];
  return {turn:{id,status,error:{codexErrorInfo:error?.codexErrorInfo}}};
 }
 async function quota(){
  const result=await (await client()).request('account/rateLimits/read',{},5000);
  const limits=result.rateLimitsByLimitId?.codex??result.rateLimits;
  const w=[limits?.primary,limits?.secondary].find(x=>x?.windowDurationMins===300);
  if(!Number.isFinite(w?.usedPercent)||w.usedPercent<0||w.usedPercent>100)throw new HttpError(503,'暂无五小时额度信号');
  const reset=Number.isFinite(w.resetsAt)&&w.resetsAt>0&&Number.isSafeInteger(w.resetsAt*1000)?w.resetsAt*1000:null;
  return {remaining:100-w.usedPercent,resetsAt:reset,sampledAt:Date.now()};
 }
 // HUD: current-account metadata only, from exact already-authorized workspace roots.
 async function hudQuota(){
  const result=await (await client()).request('account/rateLimits/read',{},5000);
  const limits=result.rateLimitsByLimitId?.codex??result.rateLimits;
  const at=Date.now();function window(minutes){const w=[limits?.primary,limits?.secondary].find(x=>x?.windowDurationMins===minutes);return Number.isFinite(w?.usedPercent)&&w.usedPercent>=0&&w.usedPercent<=100&&Number.isFinite(w.resetsAt)?{remaining:100-w.usedPercent,resetsAt:w.resetsAt*1000,sampledAt:at}:null;}
  return {quota:window(300),weeklyQuota:window(10080)};
 }
 async function hudCodex(){
  const rpc=await client(),seen=new Set();let running=0,approval=0,input=0,unknown=0,complete=true,pages=0;
  for(const cwd of roots){let cursor,visited=new Set();do {
   if(++pages>8){complete=false;break;}
   const page=await rpc.request('thread/list',{currentAccountOnly:true,cwd,limit:40,sortKey:'updated_at',sourceKinds:['appServer','cli','vscode'],archived:false,...(cursor?{cursor}:{})},5000);
   if(!Array.isArray(page?.data))throw Error('status metadata unavailable');
   for(const t of page.data){if(!scoped(t,cwd)||seen.has(t.id))continue;seen.add(t.id);
    if(t.status?.type==='active'){const f=t.status.activeFlags;if(!Array.isArray(f)){unknown++;continue;}if(f.includes('waitingOnApproval'))approval++;else if(f.includes('waitingOnUserInput'))input++;else if(f.every(x=>['waitingOnApproval','waitingOnUserInput'].includes(x)))running++;else unknown++;}
    else if(t.status?.type!=='idle')unknown++;
   }
   cursor=page.nextCursor;if(cursor!=null&&(typeof cursor!=='string'||visited.has(cursor))){complete=false;break;}if(cursor)visited.add(cursor);
  }while(cursor);if(pages>8)break;}
  return {running,approval,input,unknown,complete,sampledAt:Date.now()};
 }
 const recovered=queue?.recover();
 let hudReady=false;if(recovered)recovered.then(()=>{hudReady=true},()=>{});
 async function launch(j,d,task){
  await capacity();
  const {input}=messageInput(d,uploadDir);
  const before=listExports(exportDir).files;
  const cwd=j.target?await permitted(await client(),j.target,roots):root;
  const rpc=await newClient();
  task.bind(rpc);
  const opts={cwd,runtimeWorkspaceRoots:[cwd],sandbox:'workspace-write',approvalPolicy:'on-request',approvalsReviewer:'user'};
  const {thread}=j.target?await rpc.request('thread/resume',{...opts,threadId:j.target,excludeTurns:true}):await rpc.request('thread/start',{...opts,ephemeral:false,threadSource:'user'});
  if(!scoped(thread,cwd)||j.target&&thread.id!==j.target)throw new HttpError(403,'会话超出工作区');
  if(thread.status?.type==='active'||thread.turns?.at(-1)?.status==='inProgress')throw new HttpError(409,'原会话正在执行');
  const id=j.threadId=thread.id;
  j.thread=info(thread);j.workspace=j.thread.folder||j.workspace;
  observe(rpc,id,thread);
  let ended=false;
  function finish(turn){
   if(ended||turn.id!==j.turnId)return;
   ended=true;
   let reason='';
   try{
    j.files=listExports(exportDir).files.filter(f=>!before.some(b=>b.name===f.name&&b.revision===f.revision));
   }catch{reason='成果目录不可用'}
   const state=require('./jobs.cjs').outcome(turn,j)||'unknown';
   j.verifiedAt=Date.now();
   task.finish(state,reason||({waiting_quota:'额度已用尽，尚未核实续跑',failed:'执行失败，请查看原会话',interrupted:'执行已中断',cancelled:'执行器确认停止'})[state]);
   rpc.close();wakeThread(id);
  }
  let early,started;
  rpc.on('notification',m=>{
   if(ended||m.params?.threadId!==id)return;
   if(m.method==='turn/started'){
    started=m.params.turn?.id;
    if(j.turnId&&started===j.turnId&&task.observed().state==='submitted'){j.verifiedAt=Date.now();task.observe('running')}
   }
   if(m.method==='turn/completed'){
    if(!j.turnId)early=m.params.turn;else finish(m.params.turn);
   }
   if(m.method==='thread/status/changed'&&j.turnId&&m.params.status?.type==='active'){
    const waiting=m.params.status.activeFlags?.some(x=>['waitingOnApproval','waitingOnUserInput'].includes(x));
    j.verifiedAt=Date.now();
    if(waiting)task.observe('waiting_approval','请在原生客户端核对操作和权限');
    else if(task.observed().state==='waiting_approval')task.observe('running');
   }
  });
  rpc.on('serverRequest',m=>{
   if(!ended&&m.params?.threadId===id&&(!j.turnId||j.turnId===m.params.turnId)&&m.method.endsWith('requestApproval')){
    j.verifiedAt=Date.now();task.observe('waiting_approval','Pocket 不代批，请在原生客户端核对权限');
   }
  });
  rpc.proc?.once('exit',()=>{if(!ended)task.finish(j.dispatched?'unknown':'failed',j.dispatched?'执行器连接中断，请核对原会话':'执行器在提交前退出')});
  if(rpc.closed)throw new HttpError(503,'执行器在提交前退出');
  j.dispatched=true;try{task.save('submitting','正在提交')}catch(e){j.dispatched=false;throw e}
  const {turn}=await rpc.request('turn/start',{threadId:id,input,clientUserMessageId:'pocket:'+j.jobId});
  if(!turn.id)throw Error('Missing turn ID');
  j.turnId=turn.id;
  if(ended)return;
  follow(id,j.jobId);
  if(early?.id===turn.id)return finish(early);
  if(require('./jobs.cjs').outcome(turn,j))return finish(turn);
  const observed=task.observed();
  if(started===turn.id||turn.status==='inProgress'){
   j.verifiedAt=Date.now();
   if(observed.state==='waiting_approval')task.observe(observed.state,observed.reason);else task.observe('running');
  }else if(observed.state==='waiting_approval')task.observe(observed.state,observed.reason);
  else task.observe('submitted','已提交，等待执行确认');

 }
 async function schedule(d,id,digest,res){
  await recovered;
  if(id&&!queue.get(d.requestId)){
   if(queue.busy()&&d.enqueue!==true)throw new HttpError(409,'已有任务执行中');
   await permitted(await client(),id,roots);
  }
  const j=await queue.submit(d,id,digest);
  return json(res,202,{state:['queued','submitted','running','waiting_approval','succeeded'].includes(j.state)?'queued':'uncertain',jobState:j.state,thread:j.thread,jobId:j.jobId,requestId:j.jobId,reason:j.reason});
 }
 async function readSnapshot(id,cursor){const local=live.get(id);let d;try{d=await detail(local?.running&&!local.rpc.closed?local.rpc:await client(),id,cursor,!!local&&!station,roots,(ref,cwd)=>registerImage(id,ref,cwd))}catch(e){if(station||!local||cursor)throw e;d={thread:info(local.thread),messages:[],turnStates:[],lastTurn:local.running?'inProgress':local.status||null,queue:[],nextCursor:null}}if(!cursor){if(local){for(const [itemId,text] of local.items){const m=d.messages.find(x=>x.id===itemId);if(m&&m.role==='assistant'){if(text.length>m.text.length&&text.startsWith(m.text))m.text=text}else if(!m)d.messages.push({id:itemId,role:'assistant',text})}if(local.running)d.lastTurn='inProgress'}}return d}
 function snapshot(id,cursor){
  if(cursor)return readSnapshot(id,cursor);
  if(snapshotInflight.has(id))return snapshotInflight.get(id);
  const snapshotVersion={epoch:snapshotEpoch,sequence:++snapshotSequence};
  const promise=readSnapshot(id,cursor).then(data=>({...data,snapshotVersion}));snapshotInflight.set(id,promise);
  const cleanup=()=>{if(snapshotInflight.get(id)===promise)snapshotInflight.delete(id)};promise.then(cleanup,cleanup);
  return promise;
 }
 function observe(rpc,id,thread){const local={items:new Map(),running:true,rpc,thread};live.set(id,local);const expiry=setTimeout(()=>{if(live.get(id)===local)live.delete(id)},2*60*60*1000);expiry.unref();rpc.proc?.once('exit',()=>{local.running=false;const cleanup=setTimeout(()=>{if(live.get(id)===local)live.delete(id)},15000);cleanup.unref()});
  function receive(m){const p=m.params;if(p?.threadId!==id)return;
   if(m.method==='item/agentMessage/delta'&&typeof p.delta==='string'&&typeof p.itemId==='string')local.items.set(p.itemId,trim((local.items.get(p.itemId)||'')+p.delta,200000));
   if(m.method==='item/completed'&&p.item?.type==='agentMessage')local.items.set(p.item.id,trim(p.item.text,200000));
   if(m.method==='turn/completed'){clearTimeout(expiry);local.running=false;local.status=p.turn?.status;rpc.off('notification',receive);const timer=setTimeout(()=>{if(live.get(id)===local)live.delete(id)},15000);timer.unref()}
  }rpc.on('notification',receive)
 }
 async function events(req,res,id){if(streams>=6)throw new HttpError(429,'Too many live streams');if(station||!live.has(id))await permitted(await client(),id,roots);streams++;let closed=false,last='',lastBeat=0;res.on('close',()=>{closed=true;streams--});
  res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Connection':'keep-alive','X-Accel-Buffering':'no','Cache-Control':'no-store, no-transform'});res.flushHeaders();res.write('retry: 2500\n\n');
  let lastAuth=Date.now();while(!closed){let delay=1400;try{
   if(Date.now()-lastAuth>30000){if(!await verify(req.headers['cf-access-jwt-assertion']))break;lastAuth=Date.now()}
   const d=await snapshot(id,null);if(closed||auth&&!auth.session(req))break;const {snapshotVersion,...content}=d,data=JSON.stringify(content);if(data!==last){if(res.writableLength>1024*1024)break;res.write('event: snapshot\ndata: '+JSON.stringify(d)+'\n\n');last=data;lastBeat=Date.now()}
   if(Date.now()-lastBeat>15000){res.write(': keepalive\n\n');lastBeat=Date.now()}delay=d.lastTurn==='inProgress'||d.queue.length?800:2500;
  }catch(e){if(!closed)res.write('event: unavailable\ndata: {}\n\n');break}
  await new Promise(r=>setTimeout(r,delay))}
  if(!closed)res.end()
 }

 const clients=new Map();
 let windowEnd=0,total=0;
 function throttle(req,apply){
  const now=Date.now();
  if(now>=windowEnd){windowEnd=now+60000;total=0;clients.clear()}
  const ip=req.headers['cf-connecting-ip']||req.socket.remoteAddress;
  if(++total>1200)throw new HttpError(429,'请稍后重试');
  const hits=clients.get(ip)||{all:0,apply:0};
  clients.set(ip,hits);
  if(++hits.all>60||(apply&&++hits.apply>6))throw new HttpError(429,'请稍后重试');
 }
 const handler=async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  try{
   if(req.headers.host!==host||!await verify(req.headers['cf-access-jwt-assertion']))throw new HttpError(403,'请使用已授权邮箱通过 Cloudflare Access 登录');
   const u=new URL(req.url,origin),route=u.pathname;
   if(auth){
    if(!tls&&req.headers['x-forwarded-proto']!=='https')throw new HttpError(403,'需要 HTTPS');
    if(['/claim','/channel','/relay/lease'].includes(route)||admin&&require('./control.cjs').requestRoutes.has(route)){
     if(!admin||req.method!=='POST'||req.headers.origin||u.search)throw new HttpError(403,'客户端不支持');
     if(route!=='/channel')throttle(req,route==='/request/apply');
     return json(res,200,await admin('POST',route,await body(req,1024)));
    }
    if(req.method!=='GET'&&req.headers.origin!==origin)throw new HttpError(403,'来源不匹配');
    const file=name=>{
     res.setHeader('Content-Type',({'html':'text/html; charset=utf-8','css':'text/css; charset=utf-8','js':'text/javascript; charset=utf-8','png':'image/png','webmanifest':'application/manifest+json'})[name.split('.').pop()]);
     res.end(fs.readFileSync(path.join(__dirname,'web',name)));
    };
    if(req.method==='GET'&&['/login.js','/recovery.js','/style.css','/station.css','/apple-touch-icon.png','/icon-192.png','/icon-512.png','/app.webmanifest'].includes(route))return file(route.slice(1));
    if(route.startsWith('/auth/'))return json(res,200,await auth.handle(req,res,route.slice(6),req.method==='POST'?await body(req):null));
    if(!auth.session(req)){
     // A fresh proof on a denied request binds the HTTPS route to this local profile.
     const probe=req.headers['x-pocket-probe'];
     if(phoneKey?.length===32&&req.method==='GET'&&route==='/api/node'&&/^[a-f0-9]{48}$/.test(probe))
      res.setHeader('X-Pocket-Proof',crypto.createHmac('sha256',phoneKey).update(probe).digest('hex'));
     if(req.method==='GET'&&route==='/')return file('login.html');
     throw new HttpError(401,'请重新登录');
    }
    if(admin){
     if(req.method==='GET'&&route==='/')return file('console.html');
     if(req.method==='GET'&&route==='/console.js')return file('console.js');
     return json(res,200,await admin(req.method,route,req.method==='POST'?await body(req):null));
    }
    if(req.method==='GET'&&route==='/jobs.js')return file('jobs.js');
    if(req.method==='GET'&&route==='/api/jobs'){
     await recovered;
     return json(res,200,queue.list().map(({digest,thread,target,dispatched,...job})=>({...job,canVerify:!job.persistencePending&&!!(job.turnId||job.threadId&&dispatched)})));
    }
    if(req.method==='GET'&&route==='/api/quota')return json(res,200,await quota());
    if(req.method==='POST'&&['/api/jobs/pause','/api/jobs/resume','/api/jobs/verify'].includes(route)){
     await recovered;
     const {jobId}=await body(req);
     if(route.endsWith('/verify'))await queue.verify(jobId);
     else queue.pause(jobId,route.endsWith('/pause'));
     return json(res,200,{});
    }
    if(req.method==='POST'&&route==='/api/jobs/cancel'){
     const {jobId}=await body(req);await queue.cancel(jobId);return json(res,200,{});
    }
    if(req.method==='GET'&&route==='/station.js')return file('station.js');
    if(station&&!admin&&req.method==='GET'&&route==='/multi-ai'){const file=path.join(__dirname,'web','multi-ai.html');res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(fs.readFileSync(file))}
   if(station&&!admin&&req.method==='GET'&&['/multi-ai.js','/multi-ai.css'].includes(route)){res.setHeader('Content-Type',route.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8');return res.end(fs.readFileSync(path.join(__dirname,'web',route.slice(1))))}
   if(station&&!admin&&req.method==='GET'&&route==='/api/multi-ai/status')return json(res,200,await require('./multi-ai-bridge.cjs').available());
   if(station&&!admin&&req.method==='POST'&&route==='/api/multi-ai'){
    const d=await body(req,65536),bridge=require('./multi-ai-bridge.cjs');
    if(!d||!bridge.METHODS.has(d.method)||d.method==='status')throw new HttpError(400,'invalid_input');
    try{return json(res,200,await bridge.call(d.method,d.params))}
    catch(e){const code=e.message;throw new HttpError(code==='bridge_unavailable'?503:code==='request_uncertain'||code==='conversation_busy'?409:400,code)}
   }
   if(req.method==='GET'&&route==='/api/node')return json(res,200,{...station,workspaceCount:roots.length,build:'3.5.0',version:require('./package.json').version,platform:process.platform,update:updates?.latest});
    if(req.method==='GET'&&route==='/api/metrics')return json(res,200,{...await sample(),nodeId:station.nodeId,running:running()});
   }
   if(req.method==='GET'&&['/','/submission-journal.js','/app.js','/style.css','/app.webmanifest','/sw.js','/icon-192.png','/icon-512.png','/apple-touch-icon.png'].includes(route)){let file=route==='/'?'index.html':route.slice(1);let type={'index.html':'text/html; charset=utf-8','app.js':'text/javascript; charset=utf-8','submission-journal.js':'text/javascript; charset=utf-8','sw.js':'text/javascript; charset=utf-8','style.css':'text/css; charset=utf-8','app.webmanifest':'application/manifest+json'}[file]||'image/png';res.writeHead(200,{'Content-Type':type});res.end(fs.readFileSync(path.join(__dirname,'web',file)));return}
   const submission=route.match(/^\/api\/submissions\/([0-9a-f-]+)$/i);
   if(req.method==='GET'&&submission){
    const requestId=submission[1];if(!UUID.test(requestId))throw new HttpError(400,'Invalid request ID');
    if(queue){await recovered;const job=queue.get(requestId);if(job)return json(res,200,{requestId,found:true,jobState:job.state})}
    const filename=path.join(receiptDir,requestId+'.json');
    if(fs.existsSync(filename)){const prior=JSON.parse(fs.readFileSync(filename,'utf8'));return json(res,200,{requestId,found:true,state:prior.state==='queued'?'queued':'uncertain'})}
    return json(res,200,{requestId,found:false});
   }
   if(req.method==='POST'&&route==='/api/uploads'){if(station)await capacity();
    if(req.headers.origin!==origin)throw new HttpError(403,'Origin mismatch');return json(res,201,await upload(req,uploadDir,uploadMaxBytes))}
   if(req.method==='GET'&&route==='/api/push/key'){if(!push)throw new HttpError(503,'通知服务不可用');return json(res,200,{key:push.publicKey})}
   if(req.method==='POST'&&['/api/push/subscribe','/api/push/unsubscribe','/api/push/status'].includes(route)){if(!push)throw new HttpError(503,'通知服务不可用');if(req.headers.origin!==origin)throw new HttpError(403,'来源不匹配');const d=await body(req);if(route.endsWith('/status'))return json(res,200,push.status(d));return json(res,200,route.endsWith('/subscribe')?push.subscribe(d):push.unsubscribe(d?.endpoint))}
   if(req.method==='GET'&&route==='/api/exports')return json(res,200,{...listExports(exportDir),folder:'Exports'});
   if(req.method==='GET'&&route==='/api/exports/file')return download(exportDir,u.searchParams.get('name'),res,{revision:u.searchParams.get('revision'),size:u.searchParams.get('size'),updatedAt:u.searchParams.get('updatedAt')});
   if(req.method==='GET'&&route==='/api/threads'){let rpc=await client();return json(res,200,await list(rpc,u.searchParams.get('cursor'),trim(u.searchParams.get('search'),150),roots))}
   if(req.method==='POST'&&route==='/api/threads/new'){
    if(req.headers.origin!==origin)throw new HttpError(403,'来源不匹配');
    const d=await body(req);const {digest,input}=messageInput(d,uploadDir);
    const filename=path.join(receiptDir,d.requestId+'.json');
    if(fs.existsSync(filename)){const old=JSON.parse(fs.readFileSync(filename,'utf8'));if(old.kind!=='create'||old.digest!==digest)throw new HttpError(409,'请求 ID 已使用');return json(res,200,{state:old.state,thread:old.thread||null,requestId:d.requestId})}
    if(queue)return await schedule(d,null,digest,res);
    if(Date.now()-lastNew<1000)throw new HttpError(429,'操作过快，请稍候');lastNew=Date.now();
    const receipt={kind:'create',digest,state:'uncertain',threadId:null};try{fs.writeFileSync(filename,JSON.stringify(receipt),{flag:'wx'})}catch(e){if(e.code==='EEXIST')throw new HttpError(409,'请求正在处理，请勿重复发送');throw e}
    let rpc;try{
     fs.mkdirSync(newChatCwd,{recursive:true});rpc=await newClient();
     const made=await rpc.request('thread/start',{cwd:newChatCwd,runtimeWorkspaceRoots:[newChatCwd],sandbox:'workspace-write',approvalPolicy:'on-request',ephemeral:false,threadSource:'user'});
     if(!allowed(made.thread))throw Error('Unexpected new conversation');const id=made.thread.id;receipt.threadId=id;receipt.thread=info(made.thread);fs.writeFileSync(filename,JSON.stringify(receipt));
     observe(rpc,id,made.thread);rpc.on('notification',function completed(m){if(m.method!=='turn/completed'||m.params.threadId!==id)return;rpc.off('notification',completed);rpc.request('thread/unsubscribe',{threadId:id},10000).catch(()=>{}).finally(()=>{rpc.close();wakeThread(id)})});
     await rpc.request('thread/queue/add',{threadId:id,input,clientUserMessageId:'pocket:'+d.requestId});
     receipt.state='queued';fs.writeFileSync(filename,JSON.stringify(receipt));follow(id,d.requestId);return json(res,202,{state:'queued',thread:receipt.thread,requestId:d.requestId})
    }catch{rpc?.close();return json(res,202,{state:'uncertain',thread:receipt.thread||null,requestId:d.requestId})}
   }
   const imageMatch=route.match(/^\/api\/threads\/([0-9a-f-]+)\/images\/([a-f0-9]{64})$/i);
   if(req.method==='GET'&&imageMatch){if(!UUID.test(imageMatch[1])||u.search)throw new HttpError(400,'Invalid image request');return await readImage(req,res,imageMatch[1],imageMatch[2])}
   const eventMatch=route.match(/^\/api\/threads\/([0-9a-f-]+)\/events$/i);if(req.method==='GET'&&eventMatch){if(!UUID.test(eventMatch[1]))throw new HttpError(400,'Invalid conversation ID');return await events(req,res,eventMatch[1])}
   const match=route.match(/^\/api\/threads\/([0-9a-f-]+)(\/send)?$/i);
   if(!match)throw new HttpError(404,'未找到页面');
   const id=match[1];if(!UUID.test(id))throw new HttpError(400,'无效会话');
   if(req.method==='GET'&&!match[2]){const d=await snapshot(id,u.searchParams.get('cursor'));if(auth&&!auth.session(req))throw new HttpError(401,'请重新登录');return json(res,200,d)}
   if(req.method==='POST'&&match[2]){
    if(req.headers.origin!==origin)throw new HttpError(403,'来源不匹配');
    const d=await body(req);const {digest,input}=messageInput(d,uploadDir);
    let filename=path.join(receiptDir,d.requestId+'.json');
    if(fs.existsSync(filename)){let old=JSON.parse(fs.readFileSync(filename,'utf8'));if(old.kind==='create'||old.threadId!==id||old.digest!==digest)throw new HttpError(409,'请求 ID 已使用');return json(res,200,{state:old.state,requestId:d.requestId})}
    if(queue)return await schedule(d,id,digest,res);
    if(Date.now()-(lastSend.get(id)||0)<1000)throw new HttpError(429,'操作过快，请稍候');lastSend.set(id,Date.now());
    const rpc=await client();await permitted(rpc,id,roots);
    const receipt={threadId:id,digest,state:'uncertain'};try{fs.writeFileSync(filename,JSON.stringify(receipt),{flag:'wx'})}catch(e){if(e.code==='EEXIST')throw new HttpError(409,'请求正在处理，请勿重复发送');throw e}
    try{await rpc.request('thread/queue/add',{threadId:id,input,clientUserMessageId:'pocket:'+d.requestId});receipt.state='queued';fs.writeFileSync(filename,JSON.stringify(receipt));follow(id,d.requestId);wakeThread(id);return json(res,202,{state:'queued',requestId:d.requestId})}
    catch{return json(res,202,{state:'uncertain',requestId:d.requestId})}
   }
   throw new HttpError(405,'不支持该操作');
  }catch(e){if(res.headersSent){res.destroy();return}json(res,e.status||503,{error:e.status?e.message:'本机服务暂不可用，请稍后重试。'})}
 };
 const server=tls?require('node:https').createServer(tls,handler):http.createServer(handler);
 const hud=hudHome&&station&&!admin?require('./hud-publisher.cjs').createHudPublisher({home:hudHome,counts:()=>hudReady?queue.hudCounts():null,quota,hudQuota,codex:hudCodex}):null;
 if(hud)server.once('listening',()=>hud.start());
 server.on('close',()=>{hud?.stop();queue?.close();push?.close();if(client===getClient&&clientPromise){const p=clientPromise;clientPromise=null;p.then(c=>c.close()).catch(()=>{})}});return server
}
if(require.main===module)require('./station.cjs').start(createServer);
module.exports={createServer,allowed,msgs,list,detail};
