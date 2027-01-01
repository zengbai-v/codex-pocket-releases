'use strict';
const {DatabaseSync}=require('node:sqlite');
const {fail}=require('./auth.cjs');
const states={completed:'succeeded',failed:'failed',interrupted:'interrupted'};
function outcome(turn,j){
 if(turn.status==='failed'&&turn.error?.codexErrorInfo==='usageLimitExceeded')return 'waiting_quota';
 if(turn.status==='interrupted'&&j.cancelRequested)return 'cancelled';
 return states[turn.status];
}
function jobs({file,nodeId,launch,inspect,findDispatched,persistRetryMs=5000}){
 const db=new DatabaseSync(file);
 db.exec('CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,node TEXT,created INTEGER,state TEXT,data TEXT)');
 function decode(row){
  if(!row)return null;
  let j;try{j=JSON.parse(row.data)}catch{fail(503,'任务记录无法验证，请检查本地数据库')}
  if(!j||j.jobId!==row.id||j.nodeId!==nodeId||j.state!==row.state)fail(503,'任务记录身份或状态不一致，请检查本地数据库');
  return j;
 }
 function visible(j){
  if(!j||active?.j.jobId!==j.jobId||!active.terminal&&!active.observation)return j;
  return {...j,state:'unknown',persistencePending:true,reason:active.terminal?'已收到原任务结果，但本地状态尚未保存。队列暂未恢复。':'已收到新的任务状态，但本地记录尚未保存。请核查原会话。'};
 }
 const get=id=>visible(decode(db.prepare('SELECT id,state,data FROM jobs WHERE id=? AND node=?').get(id,nodeId)));
 const list=()=>db.prepare('SELECT id,state,data FROM jobs WHERE node=? ORDER BY created DESC LIMIT 100').all(nodeId).map(row=>visible(decode(row)));
 const invalidActive=db.prepare("SELECT 1 FROM jobs WHERE node=? AND state IN ('running','queued','paused','submitted','submitting','waiting_approval','waiting_quota','unknown') AND CASE WHEN json_valid(data) THEN json_extract(data,'$.nodeId') IS NOT node OR json_extract(data,'$.jobId') IS NOT id OR json_extract(data,'$.state') IS NOT state ELSE 1 END LIMIT 1");
 const hudCounts=()=>{if(active?.terminal||active?.observation||invalidActive.get(nodeId))return null;const counts={running:0,queued:0,waiting_approval:0,waiting_quota:0};
  for(const row of db.prepare("SELECT state,COUNT(*) AS n FROM jobs WHERE node=? AND state IN ('running','queued','submitted','submitting','waiting_approval','waiting_quota','unknown') GROUP BY state").all(nodeId)){
   if(row.state==='unknown')return null;
   counts[row.state==='submitted'||row.state==='submitting'?'queued':row.state]+=row.n;
  }
  return counts;};
 const pending=[],verifying=new Set();
 let active,closed=false;
 const unresolved=db.prepare("SELECT 1 FROM jobs WHERE node=? AND state='unknown' AND CASE WHEN json_valid(data) THEN (json_extract(data,'$.dispatched')=1 OR json_extract(data,'$.turnId') IS NOT NULL) ELSE 1 END LIMIT 1");
 const blocked=()=>!!invalidActive.get(nodeId)||!!unresolved.get(nodeId);
 function save(j,state,reason=''){
  if(j.nodeId!==nodeId)fail(503,'任务记录身份不一致，请检查本地数据库');
  const at=Date.now(),updated={...j,updatedAt:at,state,reason};
  if(state!==j.state||reason!==j.reason)updated.events=[...j.events,{at,state,reason}];
  if(state==='running')updated.startedAt??=at;
  if(['failed','succeeded','cancelled','interrupted'].includes(state))updated.finishedAt=at;
  else delete updated.finishedAt;
  const result=db.prepare('INSERT INTO jobs(id,node,created,state,data) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,data=excluded.data WHERE jobs.node=excluded.node').run(j.jobId,nodeId,j.createdAt,state,JSON.stringify(updated));
  if(Number(result.changes)!==1)fail(409,'请求 ID 不可用');
  // Keep the live queue consistent with durable state if SQLite rejects a write.
  Object.assign(j,updated);if(!Object.hasOwn(updated,'finishedAt'))delete j.finishedAt;
 }
 async function reconcile(j){
  if(!j.threadId)return;
  let turn;
  if(!j.turnId){
   if(!j.dispatched||!findDispatched)return;
   const match=await findDispatched(j.threadId,j.jobId);
   if(!match.turn){save(j,'unknown',match.reason);return}
   turn=match.turn;j.turnId=turn.id;
   save(j,'unknown','已通过原提交标识绑定执行 ID，正在核实状态');
  }else turn=await inspect(j.threadId,j.turnId);
  if(!turn)fail(503,'近期轮次中无法核实该任务');
  j.verifiedAt=Date.now();
  const state=outcome(turn,j);
  if((j.state==='waiting_quota'||j.recovery)&&state!=='waiting_quota')j.recovery=state==='succeeded'?'原轮次已完成':turn.status==='inProgress'?'原轮次执行中':'原轮次未确认恢复';
  save(j,state||'unknown',turn.status==='inProgress'?'原轮次仍在执行，连接已断开':'已核实原轮次');
 }
 async function recover(){
  const rows=db.prepare("SELECT id,state,data FROM jobs WHERE node=? AND state IN ('queued','paused','submitting','submitted','running','waiting_approval','unknown')").all(nodeId).map(decode);
  // Validate the complete recoverable set before changing any durable state.
  if(invalidActive.get(nodeId))fail(503,'任务记录身份或状态不一致，请检查本地数据库');
  for(const j of rows){
   // A target conversation ID in a queued/paused job is not dispatch evidence.
   const mayHaveDispatched=j.dispatched||j.turnId||(j.threadId&&!['queued','paused'].includes(j.state));
   save(j,mayHaveDispatched?'unknown':'interrupted',j.dispatched&&!j.turnId?'原提交可能已执行，缺少轮次 ID；核实前不启动后续任务':'服务重启后未自动重跑');
   try{await reconcile(j)}catch{save(j,'unknown','暂时无法核实，请打开原会话')}
  }
 }
 async function next(){
  if(active||closed||blocked())return;
  const index=pending.findIndex(x=>x.j.state==='queued');
  if(index<0)return;
  const item=active=pending.splice(index,1)[0],j=item.j;
  function clearObservation(){clearTimeout(item.observationTimer);item.observation=null}
  function observe(state,reason){
   if(active!==item||item.terminal||closed)return;
   clearObservation();const evidence=item.observation={state,reason};
   function persist(){
    if(active!==item||item.terminal||item.observation!==evidence||closed)return;
    try{save(j,evidence.state,evidence.reason)}
    catch{item.observationTimer=setTimeout(persist,persistRetryMs);item.observationTimer.unref();return}
    clearObservation();
   }
   persist();
  }
  const finish=(state,reason)=>{
   if(active!==item||item.terminal)return;
   clearObservation();item.terminal={state,reason};
   function persist(){
    if(active!==item)return;
    try{save(j,item.terminal.state,item.terminal.reason)}
    catch{
     // Only retry the local record write. Keep the queue occupied until it succeeds.
     if(closed){active=null;db.close()}
     else{item.persistTimer=setTimeout(persist,persistRetryMs);item.persistTimer.unref()}
     return;
    }
    active=null;if(closed)db.close();else setImmediate(next);
   }
   persist();
  };
  try{
   const owned=()=>active===item&&!item.terminal&&!closed;
   await launch(j,item.d,{save:(s,r)=>{if(!owned())fail(409,'任务已停止，不能继续提交');save(j,s,r);clearObservation()},observe,observed:()=>item.observation??j,finish,bind:rpc=>{
    if(!owned()){try{rpc?.close()}finally{fail(409,'任务已停止，不能继续提交')}}
    item.rpc=rpc;
   }});
  }catch(e){
   finish(j.dispatched?'unknown':'failed',e.status?e.message:j.dispatched?'提交结果未确认，请核对原会话':'执行器启动失败');
   item.rpc?.close();
  }
 }
 async function submit(d,threadId,digest){
  const prior=get(d.requestId);
  if(prior){
   if(prior.digest!==digest||prior.target!==threadId)fail(409,'请求 ID 已使用');
   return prior;
  }
  if(invalidActive.get(nodeId))fail(503,'任务记录身份或状态不一致，请检查本地数据库');
  if((active||pending.length||blocked())&&d.enqueue!==true)fail(409,'当前任务执行中或原轮次待核实');
  if(pending.length>=10)fail(429,'队列已满');
  const j={jobId:d.requestId,nodeId,threadId,target:threadId,turnId:null,workspace:'当前节点工作区',goal:d.text,digest,createdAt:Date.now(),events:[],files:[]};
  save(j,'queued',blocked()?'等待核实原轮次，未启动本任务':'');pending.push({j,d});
  await next();return visible(j);
 }
 function pause(id,paused){
  const item=pending.find(x=>x.j.jobId===id);
  if(!item||item.j.state!==(paused?'queued':'paused'))fail(409,'任务状态已改变');
  save(item.j,paused?'paused':'queued',paused?'已手动暂停排队':'手动恢复排队');
  if(!paused)setImmediate(next);
 }
 async function cancel(id){
  const index=pending.findIndex(x=>x.j.jobId===id);
  if(index>=0){save(pending[index].j,'cancelled','已从队列移除');pending.splice(index,1);return}
  if(!active||active.j.jobId!==id||!active.j.turnId||active.terminal)fail(409,'无法确认可取消的执行');
  const {j,rpc}=active;
  if(j.cancelRequested)fail(409,'已请求取消，等待执行器确认，请核查原会话');
  j.cancelRequested=true;try{save(j,j.state,'已请求取消，等待执行器确认')}catch(e){j.cancelRequested=false;throw e}
  try{await rpc.request('turn/interrupt',{threadId:j.threadId,turnId:j.turnId})}
  catch{if(active?.j===j&&!active.terminal){j.cancelRequested=false;save(j,j.state,'取消未确认，请查看原会话');fail(503,j.reason)}fail(503,'取消结果未确认，请查看实际任务状态')}
 }
 return {submit,cancel,pause,async verify(id){
  const j=get(id);
  if(!j||!(j.turnId||j.threadId&&j.dispatched&&findDispatched)||!['unknown','waiting_quota'].includes(j.state)||active?.j.jobId===id||verifying.has(id))fail(409,'没有可核验的历史轮次');
  verifying.add(id);
  try{await reconcile(j);if(!blocked())setImmediate(next)}finally{verifying.delete(id)}
 },list,get,recover,hudCounts,busy:()=>!!active||blocked(),running:()=>!!active&&(!active.terminal||active.terminal.state==='unknown'),close(){
  if(closed)return;closed=true;
  const item=active;if(!item){db.close();return}
  clearTimeout(item.observationTimer);
  if(item.terminal){clearTimeout(item.persistTimer);active=null;item.rpc?.close();db.close();return}
  item.rpc?.close();
 }};
}
module.exports={jobs,outcome};
