'use strict';
const {DatabaseSync}=require('node:sqlite');
const {fail}=require('./auth.cjs');
const states={completed:'succeeded',failed:'failed',interrupted:'interrupted'};
function outcome(turn,j){
 if(turn.status==='failed'&&turn.error?.codexErrorInfo==='usageLimitExceeded')return 'waiting_quota';
 if(turn.status==='interrupted'&&j.cancelRequested)return 'cancelled';
 return states[turn.status];
}
function jobs({file,nodeId,launch,inspect,findDispatched}){
 const db=new DatabaseSync(file);
 db.exec('CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,node TEXT,created INTEGER,state TEXT,data TEXT)');
 const get=id=>JSON.parse(db.prepare('SELECT data FROM jobs WHERE id=? AND node=?').get(id,nodeId)?.data||'null');
 const list=()=>db.prepare('SELECT data FROM jobs WHERE node=? ORDER BY created DESC LIMIT 100').all(nodeId).map(row=>JSON.parse(row.data));
 const hudCounts=()=>{const counts={running:0,queued:0,waiting_approval:0,waiting_quota:0};
  for(const row of db.prepare("SELECT state,COUNT(*) AS n FROM jobs WHERE node=? AND state IN ('running','queued','submitted','submitting','waiting_approval','waiting_quota','unknown') GROUP BY state").all(nodeId)){
   if(row.state==='unknown')return null;
   counts[row.state==='submitted'||row.state==='submitting'?'queued':row.state]+=row.n;
  }
  return counts;};
 const pending=[],verifying=new Set();
 let active,closed=false;
 const unresolved=db.prepare("SELECT 1 FROM jobs WHERE node=? AND state='unknown' AND (json_extract(data,'$.dispatched')=1 OR json_extract(data,'$.turnId') IS NOT NULL) LIMIT 1");
 const blocked=()=>!!unresolved.get(nodeId);
 function save(j,state,reason=''){
  const at=Date.now();
  j.updatedAt=at;
  if(state!==j.state||reason!==j.reason)j.events.push({at,state,reason});
  j.state=state;j.reason=reason;
  if(state==='running')j.startedAt??=at;
  if(['failed','succeeded','cancelled','interrupted'].includes(state))j.finishedAt=at;
  else delete j.finishedAt;
  db.prepare('INSERT INTO jobs VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,data=excluded.data').run(j.jobId,nodeId,j.createdAt,state,JSON.stringify(j));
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
  for(const row of db.prepare("SELECT data FROM jobs WHERE node=? AND state IN ('queued','paused','submitting','submitted','running','waiting_approval','unknown')").all(nodeId)){
   const j=JSON.parse(row.data);
   save(j,(j.threadId||j.dispatched||j.turnId)?'unknown':'interrupted',j.dispatched&&!j.turnId?'原提交可能已执行，缺少轮次 ID；核实前不启动后续任务':'服务重启后未自动重跑');
   try{await reconcile(j)}catch{save(j,'unknown','暂时无法核实，请打开原会话')}
  }
 }
 async function next(){
  if(active||closed||blocked())return;
  const index=pending.findIndex(x=>x.j.state==='queued');
  if(index<0)return;
  const item=active=pending.splice(index,1)[0],j=item.j;
  const finish=(state,reason)=>{
   if(active!==item)return;
   save(j,state,reason);active=null;
   setImmediate(next);
  };
  try{
   await launch(j,item.d,{save:(s,r)=>save(j,s,r),finish,bind:rpc=>item.rpc=rpc});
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
  if((active||pending.length||blocked())&&d.enqueue!==true)fail(409,'当前任务执行中或原轮次待核实');
  if(pending.length>=10)fail(429,'队列已满');
  const j={jobId:d.requestId,nodeId,threadId,target:threadId,turnId:null,workspace:'当前节点工作区',goal:d.text,digest,createdAt:Date.now(),events:[],files:[]};
  save(j,'queued',blocked()?'等待核实原轮次，未启动本任务':'');pending.push({j,d});
  await next();return j;
 }
 function pause(id,paused){
  const item=pending.find(x=>x.j.jobId===id);
  if(!item||item.j.state!==(paused?'queued':'paused'))fail(409,'任务状态已改变');
  save(item.j,paused?'paused':'queued',paused?'已手动暂停排队':'手动恢复排队');
  if(!paused)setImmediate(next);
 }
 async function cancel(id){
  const index=pending.findIndex(x=>x.j.jobId===id);
  if(index>=0){save(pending.splice(index,1)[0].j,'cancelled','已从队列移除');return}
  if(!active||active.j.jobId!==id||!active.j.turnId)fail(409,'无法确认可取消的执行');
  const {j,rpc}=active;
  j.cancelRequested=true;save(j,j.state,'已请求取消，等待执行器确认');
  try{await rpc.request('turn/interrupt',{threadId:j.threadId,turnId:j.turnId})}
  catch{if(active?.j===j){j.cancelRequested=false;save(j,j.state,'取消未确认，请查看原会话');fail(503,j.reason)}}
 }
 return {submit,cancel,pause,async verify(id){
  const j=get(id);
  if(!j||!(j.turnId||j.threadId&&j.dispatched&&findDispatched)||!['unknown','waiting_quota'].includes(j.state)||active?.j.jobId===id||verifying.has(id))fail(409,'没有可核验的历史轮次');
  verifying.add(id);
  try{await reconcile(j);if(!blocked())setImmediate(next)}finally{verifying.delete(id)}
 },list,get,recover,hudCounts,busy:()=>!!active||blocked(),running:()=>!!active,close(){closed=true;active?.rpc?.close();if(!active)db.close()}};
}
module.exports={jobs,outcome};
