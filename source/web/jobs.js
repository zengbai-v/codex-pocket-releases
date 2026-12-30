'use strict';
(()=>{
 const panel=$('jobs'),filter=$('job-filter'),list=$('job-list'),notice=$('jobs-notice');
 const labels={submitting:'提交中',paused:'已暂停',submitted:'已提交',waiting_quota:'等待额度',queued:'排队中',running:'执行中',waiting_approval:'等待审批',succeeded:'已完成',failed:'失败',cancelled:'已取消',interrupted:'已中断',unknown:'待核实'};
 const time=t=>new Date(t).toLocaleString();
 let timer,loading=false,last='';
 for(const [value,text] of Object.entries(labels))filter.add(new Option(text,value));
 function add(parent,tag,text){
  const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;
 }
 function draw(job){
  const {jobId,state,threadId,turnId,goal,createdAt,updatedAt,events,files,reason}=job;
  const key='job-'+jobId;
  const row=document.createElement('details');row.id=key;
  const title=add(row,'summary','');
  add(title,'span',goal||'附件任务');add(title,'strong',labels[state]);
  title.dataset.state=state;
  if(reason)add(row,'p',reason);
  if(goal.length>14)add(row,'p',goal);
  add(row,'p',job.workspace+' · '+time(createdAt));
  add(row,'p','最近核验 · '+(job.verifiedAt?time(job.verifiedAt):'暂无执行证据'));
  if(job.recovery)add(row,'p','恢复结果 · '+job.recovery);
  if(state==='waiting_quota')add(row,'p','续跑未确认。标准版 Auto Resume 可能需要打开原生会话，额度重置不代表已恢复。');
  function action(text,name){
   add(row,'button',text).onclick=async e=>{
    e.currentTarget.disabled=true;
    try{
     await api('/api/jobs/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jobId})});
     last='';await refresh();
    }catch(error){notice.textContent=error.message}
    finally{if(e.target.isConnected)e.target.disabled=false}
   };
  }
  if(state==='queued')action('暂停排队','pause');
  if(state==='paused')action('恢复排队','resume');
  if(job.canVerify&&['unknown','waiting_quota'].includes(state))action('核验原轮次','verify');
  if(threadId)add(row,'button','打开会话').onclick=async()=>{
   try{const d=await api('/api/threads/'+threadId);panel.close();await openThread(d.thread)}
   catch(e){notice.textContent=e.message}
  };
  if(['queued','paused','submitted','running','waiting_approval'].includes(state)&&!job.cancelRequested){
   add(row,'button','取消任务').onclick=async()=>{
    if(!confirm('确认取消？已完成的文件修改会保留。'))return;
    try{
     await api('/api/jobs/cancel',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jobId})});
     await refresh();
    }catch(e){notice.textContent=e.message}
   };
  }
  if(['failed','interrupted','cancelled'].includes(state)&&goal)add(row,'button','重新编辑').onclick=()=>{
   panel.close();$('new-chat').click();$('prompt').value=goal;syncSend();$('receipt').textContent='请核对内容并重新添加所需附件';
  };
  for(const file of files){
   const a=add(row,'a',file.name+' · '+file.size+' B');
   a.href='/api/exports/file?name='+encodeURIComponent(file.name);a.download=file.name;
  }
  const log=add(row,'details','');add(log,'summary','执行记录');
  add(log,'p','任务 '+jobId);if(turnId)add(log,'p','轮次 '+turnId);
  for(const e of events)add(log,'p',time(e.at)+' · '+labels[e.state]+' '+e.reason);
  add(log,'button','导出记录').onclick=()=>{
   const a=document.createElement('a');
   a.href=URL.createObjectURL(new Blob([JSON.stringify({jobId,threadId,turnId,createdAt,updatedAt,state,events,files},null,2)],{type:'application/json'}));
   a.download=jobId+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  return row;
 }
 async function refresh(){
  if(loading||!panel.open||document.hidden)return;loading=true;
  try{
   const data=(await api('/api/jobs')).filter(j=>!filter.value||j.state===filter.value);
   const key=JSON.stringify(data.map(j=>[j.jobId,j.state,j.updatedAt]));
   if(key===last)return;
   last=key;
   const opened=new Set([...list.querySelectorAll('details[open]')].map(e=>e.id));
   list.replaceChildren(...data.map(draw));
   for(const row of list.children)row.open=opened.has(row.id);
   notice.textContent=data.length?'':'暂无对应任务';
  }catch(e){notice.textContent=e.message}
  finally{loading=false}
 }
 async function readQuota(){
  $('quota').textContent='正在核验五小时额度…';
  try{
   const q=await api('/api/quota');
   $('quota').textContent='5 小时剩余 '+q.remaining+'% · '+time(q.sampledAt)+' 核验'+(q.resetsAt>Date.now()?' · 下次重置 '+time(q.resetsAt):' · 重置时间未知');
  }catch{$('quota').textContent='本节点暂无五小时额度信号'}
 }
 $('show-jobs').onclick=()=>{panel.showModal();readQuota();last='';refresh();timer=setInterval(refresh,4000)};
 filter.onchange=refresh;$('close-jobs').onclick=()=>panel.close();panel.onclose=()=>clearInterval(timer);
})();
