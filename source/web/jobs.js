'use strict';
(()=>{
 const panel=$('jobs'),filter=$('job-filter'),list=$('job-list'),notice=$('jobs-notice');
 const labels={submitting:'提交中',paused:'已暂停',submitted:'已提交',waiting_quota:'等待额度',queued:'排队中',running:'执行中',waiting_approval:'等待审批',succeeded:'已完成',failed:'失败',cancelled:'已取消',interrupted:'已中断',unknown:'待核实'};
 const time=t=>new Date(t).toLocaleString();
 let timer,quotaTimer,quotaLast=null,jobsRead=null,quotaRead=null,navigationRead=null,navigationMessage='',navigation=0,panelEpoch=0,readSeq=0,offlineShown=false,lastJobs=null,jobsTrusted=false;
 const mutations=new Set(),rechecks=new Map(),feedback=new Map(),fileStatus=new Map();
 function syncJobActions(){
  for(const button of list.querySelectorAll('button[data-job-operation]')){
   const id=button.dataset.jobOperation;
   button.disabled=!jobsTrusted||!navigator.onLine||mutations.has(id)||rechecks.has(id);
  }
 }
 function setJobsTrusted(value){jobsTrusted=value;syncJobActions()}
 function validateJobs(raw){
  if(!Array.isArray(raw))throw Error('任务列表格式无效');
  const seen=new Set();
  for(const j of raw){
   if(!j||typeof j!=='object'||Array.isArray(j)||typeof j.jobId!=='string'||!j.jobId||seen.has(j.jobId)||
      typeof j.state!=='string'||!Object.hasOwn(labels,j.state)||typeof j.goal!=='string'||!Array.isArray(j.events)||!Array.isArray(j.files)||
      (j.canVerify!=null&&typeof j.canVerify!=='boolean')||(j.cancelRequested!=null&&typeof j.cancelRequested!=='boolean')||
      j.events.some(e=>!e||typeof e!=='object'||Array.isArray(e))||j.files.some(f=>!validExportFile(f)))throw Error('任务列表无法确认');
   seen.add(j.jobId);
  }
 }
 function stopRead(token){if(token){clearTimeout(token.timer);token.controller.abort()}}
 function beginRead(){const controller=new AbortController();return {controller,epoch:panelEpoch,seq:++readSeq,timer:setTimeout(()=>controller.abort(),15000)}}
 async function readApi(url,token,options={}){
  const signal=token.controller.signal;if(signal.aborted)throw Error('Request cancelled');
  let cancelled;const stopped=new Promise((_,reject)=>{cancelled=()=>reject(Error('Read cancelled'));signal.addEventListener('abort',cancelled,{once:true});if(signal.aborted)cancelled()});
  try{return await Promise.race([api(url,{...options,signal}),stopped])}
  finally{signal.removeEventListener('abort',cancelled)}
 }
 const owns=(token,current)=>panel.open&&token===current&&token.epoch===panelEpoch;
 function available(job,name){
  return name==='pause'?job.state==='queued':name==='resume'?job.state==='paused':
   name==='verify'?job.canVerify&&['unknown','waiting_quota'].includes(job.state):
   ['queued','paused','submitted','running','waiting_approval'].includes(job.state)&&!job.cancelRequested;
 }
 function renderNotice(extra=''){
  notice.textContent=[...Array.from(feedback.values(),f=>f.label+'：'+f.message),navigationMessage,!navigator.onLine?'当前离线，任务列表可能已过时，联网后自动刷新。':extra].filter(Boolean).join('  ');
 }
 function settleRechecks(token,raw){
  for(const [id,seq] of rechecks)if(token.seq>=seq){
   rechecks.delete(id);const f=feedback.get(id);if(f)f.message=f.uncertain?'已读取最新状态，但上次操作结果仍未确认。再次操作前请核查原任务。':f.reason+'；已刷新任务状态。';
  }
  for(const [id,f] of feedback)if(!rechecks.has(id)){
   const job=raw.find(j=>j.jobId===id);
   if(!job||f.uncertain&&(!available(job,f.name)||f.name==='verify'&&job.verifiedAt!==f.verifiedAt))feedback.delete(id);
  }
 }
 function cancelNavigation(){const token=navigationRead;navigationRead=null;navigationMessage='';stopRead(token)}
 function resetReads(){lastJobs=null;setJobsTrusted(false);offlineShown=false;filter.disabled=false;clearInterval(timer);clearInterval(quotaTimer);quotaLast=null;stopRead(jobsRead);stopRead(quotaRead);cancelNavigation();fileStatus.clear();jobsRead=quotaRead=null}
 for(const [value,text] of Object.entries(labels))filter.add(new Option(text,value));
 function add(parent,tag,text){
  const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;
 }
 const jobFileKey=(id,file)=>JSON.stringify([id,file.name,file.size,file.updatedAt,file.revision]);
 function pruneFileStatus(raw){
  const keep=new Set(raw.flatMap(job=>(job.files||[]).map(file=>jobFileKey(job.jobId,file))));
  for(const key of fileStatus.keys())if(!keep.has(key))fileStatus.delete(key);
 }
 function draw(job){
  const {jobId,state,threadId,turnId,goal,createdAt,updatedAt,events,files,reason}=job;
  const key='job-'+jobId;
  const row=document.createElement('details');row.id=key;
  const title=add(row,'summary','');
  add(title,'span',goal||'附件任务');add(title,'strong',labels[state]);
  title.dataset.state=state;
  if(reason)add(row,'p',reason);
  if(goal.length>80){row.className='job-long-goal';add(row,'p',goal).className='job-goal'}
  add(row,'p',job.workspace+' · '+time(createdAt));
  add(row,'p','最近核验 · '+(job.verifiedAt?time(job.verifiedAt):'暂无执行证据'));
  if(job.recovery)add(row,'p','恢复结果 · '+job.recovery);
  if(state==='waiting_quota')add(row,'p','续跑未确认。标准版 Auto Resume 可能需要打开原生会话，额度重置不代表已恢复。');
  function action(text,name,confirmation){
   const button=add(row,'button',text);button.dataset.jobOperation=jobId;button.className='job-action'+(name==='cancel'?' job-destructive':name==='verify'?' job-primary':'');
   button.onclick=async()=>{
    if(!jobsTrusted||!navigator.onLine){renderNotice('任务状态待刷新');return}
    if(mutations.has(jobId)||rechecks.has(jobId)){renderNotice('正在处理或核查该任务，请稍后。');return}
    const prior=feedback.get(jobId);
    if(prior?.uncertain){if(!confirm('上次操作结果仍未确认。确定已核查原任务并再次操作？'+(confirmation?' '+confirmation:'')))return}
    else if(confirmation&&!confirm(confirmation))return;
    const epoch=panelEpoch;mutations.add(jobId);syncJobActions();feedback.delete(jobId);renderNotice();
    try{
     const controller=new AbortController(),token={controller},deadline=setTimeout(()=>controller.abort(),45000);
     let failed=false,error;
     try{
      const ack=await readApi('/api/jobs/'+name,token,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jobId})});
      if(controller.signal.aborted||!ack||typeof ack!=='object'||Array.isArray(ack)||Object.keys(ack).length)failed=true;
     }catch(e){failed=true;error=e}
     finally{clearTimeout(deadline)}
     rechecks.set(jobId,readSeq+1);
     if(failed){
      const uncertain=controller.signal.aborted||error?.status===408||!(error?.status>=400&&error.status<500);
      const reason=uncertain?(controller.signal.aborted?'操作等待超时，结果未确认。':'操作结果未确认。'):error.message;
      feedback.set(jobId,{label:String(goal||jobId).slice(0,28)+' · '+text,name,reason,uncertain,verifiedAt:job.verifiedAt,message:reason+' 请核对最新任务状态。'});
     }
     if(panel.open&&epoch===panelEpoch){
      renderNotice();await refresh(true);
     }
    }finally{mutations.delete(jobId);syncJobActions()}
   };
  }
  if(state==='queued')action('暂停排队','pause');
  if(state==='paused')action('恢复排队','resume');
  if(job.canVerify&&['unknown','waiting_quota'].includes(state))action('核验原轮次','verify');
  if(threadId){const open=add(row,'button','打开会话');open.className='job-action'+(job.canVerify&&['unknown','waiting_quota'].includes(state)?'':' job-primary');open.onclick=async()=>{
   if(creating){notice.textContent='消息正在发送，请稍后再打开会话。';return}
   if(!navigator.onLine){navigationMessage='请再次打开会话。';renderNotice();return}
   cancelNavigation();
   const request=++navigation,view=viewGeneration,controller=new AbortController(),token={controller,timer:setTimeout(()=>controller.abort(),12000)};
   navigationRead=token;
   const current=()=>navigationRead===token&&request===navigation&&view===viewGeneration&&panel.open;
   navigationMessage='正在打开会话…';renderNotice();
   try{
    const d=await readApi('/api/threads/'+threadId,token);
    if(!current())return;
    if(controller.signal.aborted)throw Error('读取超时');
    if(d?.thread?.id!==threadId)throw Error('无法确认原会话');
    if(creating){navigationMessage='消息正在发送，请稍后再次打开会话。';renderNotice();return}
    clearTimeout(token.timer);navigationRead=null;navigationMessage='';panel.close();await openThread(d.thread,null,false,d);
   }catch(e){if(current()){navigationMessage=controller.signal.aborted?'打开会话超时，请重试。':e.message;renderNotice()}}
   finally{clearTimeout(token.timer);if(navigationRead===token)navigationRead=null}

  };}
  if(['queued','paused','submitted','running','waiting_approval'].includes(state)&&!job.cancelRequested)
   action('取消任务','cancel','确认取消？已完成的文件修改会保留。');
  if(['failed','interrupted','cancelled'].includes(state)&&goal){const retry=add(row,'button','重新编辑');retry.dataset.jobOperation=jobId;retry.className='job-action'+(!threadId?' job-primary':'');retry.onclick=()=>{
   if(!jobsTrusted||!navigator.onLine){renderNotice('任务状态待刷新');return}
   if(creating){notice.textContent='消息正在发送，请稍后再重新编辑。';return}
   if(newComposerHasContent()){notice.textContent='已有未发送的新建任务草稿，请先处理草稿，避免覆盖。';return}
   navigation++;cancelNavigation();panel.close();$('new-chat').click();$('prompt').value=goal;syncSend();$('receipt').textContent='请核对内容并重新添加所需附件';
  };}
  for(const file of files){
   const blocked=relayDownloadTooLarge(file.size),a=add(row,blocked?'p':'a',file.name+' · '+formatFileSize(file.size)+(blocked?' · 超过 7 MB，需 Tunnel':''));
   if(!blocked){a.href=exportDownloadUrl(file);a.download=file.name;if(globalThis.POCKET_RELAY_MODE){
    const progress=add(row,'p','');progress.className='job-download-status';progress.setAttribute('role','status');
    const key=jobFileKey(jobId,file),epoch=panelEpoch;
    let item=fileStatus.get(key);
    if(!item){item={busy:false,message:'',view:null};fileStatus.set(key,item)}
    item.view={link:a,progress};
    const current=()=>panel.open&&epoch===panelEpoch&&fileStatus.get(key)===item;
    const paint=()=>{if(!current()||!item.view.link.isConnected)return;const {link,progress}=item.view;
     if(item.busy)link.setAttribute('aria-disabled','true');else link.removeAttribute('aria-disabled');
     progress.textContent=item.message;
    };
    // The new row reattaches to a same-panel transfer; paint once when inserted
    // by assigning its state directly here (it is still detached during draw).
    if(item.busy)a.setAttribute('aria-disabled','true');progress.textContent=item.message;
    a.onclick=async e=>{
     e.preventDefault();if(!current()||!a.isConnected||item.busy)return;
     item.busy=true;item.message='正在下载…';paint();
     try{await relayDownload(a.href,file,msg=>{if(current()){item.message=msg;paint()}})}
     finally{if(current()){item.busy=false;paint()}}
    };

   }}
  }
  const log=add(row,'details','');row.executionLog=log;add(log,'summary','执行记录');
  add(log,'p','任务 '+jobId);if(turnId)add(log,'p','轮次 '+turnId);
  for(const e of events)add(log,'p',time(e.at)+' · '+labels[e.state]+' '+e.reason);
  add(log,'button','导出记录').onclick=()=>{
   const a=document.createElement('a');
   a.href=URL.createObjectURL(new Blob([JSON.stringify({jobId,threadId,turnId,createdAt,updatedAt,state,events,files},null,2)],{type:'application/json'}));
   a.download=jobId+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  return row;
 }
 function jobSignature(j){
  return JSON.stringify([j.jobId,j.state,j.threadId,j.turnId,j.goal,j.createdAt,j.updatedAt,j.events,j.files,j.reason,j.workspace,j.verifiedAt,j.recovery,j.canVerify,j.cancelRequested]);
 }
 function reconcileJobs(data){
  const existing=new Map([...list.children].map(row=>[row.id,row])),desired=[],seen=new Set();
  for(const job of data){
   const id='job-'+job.jobId;if(seen.has(id))continue;seen.add(id);
   const signature=jobSignature(job),old=existing.get(id);
   if(old?.jobSignature===signature){desired.push(old);continue}
   const row=draw(job);row.jobSignature=signature;
   if(old){row.open=old.open;row.executionLog.open=!!old.executionLog?.open}
   desired.push(row);
  }
  const keep=new Set(desired);
  for(const row of [...list.children])if(!keep.has(row))list.removeChild(row);
  desired.forEach((row,i)=>{if(list.children[i]!==row)list.insertBefore(row,list.children[i]||null)});
 }
 async function refresh(force=false){
  if(!panel.open||document.hidden||!navigator.onLine||jobsRead&&!force)return;
  stopRead(jobsRead);const token=jobsRead=beginRead();
  try{
   const raw=await readApi('/api/jobs',token);
   if(!owns(token,jobsRead)||token.controller.signal.aborted)return;
   validateJobs(raw);
   const data=raw.filter(j=>!filter.value||j.state===filter.value);
   pruneFileStatus(raw);reconcileJobs(data);lastJobs=raw;settleRechecks(token,raw);setJobsTrusted(true);
   renderNotice(data.length?'':'暂无对应任务');
  }catch(e){if(owns(token,jobsRead)){setJobsTrusted(false);renderNotice((lastJobs!==null?'显示上次核实的筛选结果；':'')+(token.controller.signal.aborted?'读取任务超时，稍后自动重试。':e.message))}}
  finally{clearTimeout(token.timer);if(jobsRead===token)jobsRead=null}
 }
 async function readQuota(){
  if(!panel.open||document.hidden||!navigator.onLine||quotaRead)return;
  const token=quotaRead=beginRead();
  if(!quotaLast)$('quota').textContent='正在核实五小时额度…';
  try{
   const q=await readApi('/api/quota',token);
   if(!owns(token,quotaRead)||token.controller.signal.aborted)return;
   if(!Number.isFinite(q?.remaining)||q.remaining<0||q.remaining>100||!Number.isFinite(q.sampledAt)||q.sampledAt<0||quotaLast&&q.sampledAt<quotaLast.sampledAt)throw Error('invalid or stale quota');
   const label='5 小时剩余 '+q.remaining+'% · '+time(q.sampledAt)+' 核实'+(Number.isFinite(q.resetsAt)&&q.resetsAt>Date.now()?' · 下次恢复 '+time(q.resetsAt):' · 恢复时间未知');
   quotaLast={sampledAt:q.sampledAt,label};$('quota').textContent=label;
  }catch{if(owns(token,quotaRead))$('quota').textContent=quotaLast?'上次核实：'+quotaLast.label+' · 当前刷新失败，非实时额度':'当前无法核实五小时额度信号'}
  finally{clearTimeout(token.timer);if(quotaRead===token)quotaRead=null}
 }

 $('show-jobs').onclick=()=>{
  if(panel.open)return;
  resetReads();navigation++;panelEpoch++;panel.showModal();list.replaceChildren();renderNotice('正在读取任务…');
  if(navigator.onLine){readQuota();refresh()}else networkLost();quotaTimer=setInterval(readQuota,60000);timer=setInterval(refresh,4000);
 };
 function suspendPanelReads(){
  if(!panel.open)return;
  setJobsTrusted(false);
  const oldJobs=jobsRead,oldQuota=quotaRead;jobsRead=quotaRead=null;stopRead(oldJobs);stopRead(oldQuota);
 }
 function networkLost(){
  if(!panel.open)return;
  offlineShown=true;filter.disabled=true;suspendPanelReads();
  if(navigationRead){cancelNavigation();navigationMessage='打开会话已中断，请再次打开。'}
  $('quota').textContent=quotaLast?'上次核实：'+quotaLast.label+' · 当前离线，非实时额度':'当前离线，暂无法核实五小时额度';
  renderNotice();
 }
 function resumePanelReads(){
  if(!panel.open||document.hidden)return;
  if(!navigator.onLine){networkLost();return}
  if(offlineShown){offlineShown=false;filter.disabled=false;if(quotaLast)$('quota').textContent='上次核实：'+quotaLast.label+' · 正在重新核实，非实时额度';renderNotice('正在刷新任务…')}
  if(!jobsTrusted&&lastJobs!==null)renderNotice('正在刷新任务');
  void readQuota();void refresh();
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)suspendPanelReads();else resumePanelReads();});
 window.addEventListener('offline',networkLost);window.addEventListener('online',resumePanelReads);window.addEventListener('pagehide',suspendPanelReads);window.addEventListener('pageshow',event=>{if(event.persisted)resumePanelReads();});
 filter.onchange=()=>{
  if(!panel.open||!navigator.onLine)return;
  setJobsTrusted(false);
  if(lastJobs!==null){const data=lastJobs.filter(j=>!filter.value||j.state===filter.value);reconcileJobs(data);syncJobActions();renderNotice('正在刷新，显示上次核实的筛选结果。')}
  else renderNotice('正在按筛选读取任务…');
  return refresh(true);
 };$('close-jobs').onclick=()=>panel.close();
 panel.onclose=()=>{if(panel.open)return;navigation++;panelEpoch++;resetReads()};
})();
