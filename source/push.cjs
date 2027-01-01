'use strict';
const fs=require('fs'),path=require('path'),crypto=require('node:crypto'),webpush=require('web-push');
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function validEndpoint(value){if(typeof value!=='string'||value.length>2048)return false;try{const u=new URL(value),h=u.hostname;return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&!u.hash&&(h==='fcm.googleapis.com'||h==='updates.push.services.mozilla.com'||h==='web.push.apple.com'||h.endsWith('.push.apple.com'))}catch{return false}}
function parseSubscription(s){if(!s||!validEndpoint(s.endpoint)||typeof s.keys?.p256dh!=='string'||typeof s.keys?.auth!=='string'||!/^[A-Za-z0-9_-]+$/.test(s.keys.p256dh)||!/^[A-Za-z0-9_-]+$/.test(s.keys.auth))throw Object.assign(Error('无效的通知订阅'),{status:400});const p=Buffer.from(s.keys.p256dh,'base64url'),a=Buffer.from(s.keys.auth,'base64url');if(p.length!==65||p[0]!==4||a.length!==16)throw Object.assign(Error('无效的通知密钥'),{status:400});return{endpoint:s.endpoint,keys:{p256dh:s.keys.p256dh,auth:s.keys.auth}}}
function createPush({dir,detail,nodeId,subject='mailto:owner@example.com',send,interval=4000,clock=()=>Date.now()}){
 fs.mkdirSync(dir,{recursive:true});const filename=path.join(dir,'push-state.json'),keyfile=path.join(dir,'push-vapid.json');
 let keys;if(fs.existsSync(keyfile))keys=JSON.parse(fs.readFileSync(keyfile,'utf8'));else{keys=webpush.generateVAPIDKeys();fs.writeFileSync(keyfile,JSON.stringify(keys),{flag:'wx',mode:0o600})}
 // A closed manager may still have an external promise in flight, but never owns state again.
 let closed=false,state={subscriptions:[],jobs:[]};if(fs.existsSync(filename)){try{const v=JSON.parse(fs.readFileSync(filename,'utf8'));state.subscriptions=(v.subscriptions||[]).filter(x=>validEndpoint(x.endpoint));state.jobs=(v.jobs||[]).filter(x=>UUID.test(x.threadId)&&UUID.test(x.requestId))}catch{}}
 function save(){if(closed)return;const temp=filename+'.tmp';fs.writeFileSync(temp,JSON.stringify(state),{mode:0o600});fs.renameSync(temp,filename)}
 const dispatch=send||((subscription,payload)=>webpush.sendNotification(subscription,JSON.stringify(payload),{TTL:120,vapidDetails:{subject,publicKey:keys.publicKey,privateKey:keys.privateKey},timeout:10000,...(process.env.HTTPS_PROXY?{proxy:process.env.HTTPS_PROXY}:{})}));
 function subscribe(s){const sub=parseSubscription(s);state.subscriptions=state.subscriptions.filter(x=>x.endpoint!==sub.endpoint);state.subscriptions.push(sub);state.subscriptions=state.subscriptions.slice(-8);save();return{enabled:true}}
 // Read-only confirmation of the full locally held subscription. No keys/endpoints returned.
 function status(s){const sub=parseSubscription(s);return{enabled:state.subscriptions.some(x=>x.endpoint===sub.endpoint&&x.keys?.p256dh===sub.keys.p256dh&&x.keys?.auth===sub.keys.auth)}}
 function unsubscribe(endpoint){if(typeof endpoint==='string'){state.subscriptions=state.subscriptions.filter(x=>x.endpoint!==endpoint);save()}return{enabled:false}}
 function track(threadId,requestId){if(!state.subscriptions.length||!UUID.test(threadId)||!UUID.test(requestId)||state.jobs.some(j=>j.requestId===requestId))return;state.jobs=state.jobs.filter(j=>clock()-j.created<86400000);state.jobs.push({threadId,requestId,created:clock(),waiting:false,terminal:null,stable:0,attempts:0});state.jobs=state.jobs.slice(-50);save()}
 const subscriptionId=s=>crypto.createHash('sha256').update(JSON.stringify([s.endpoint,s.keys?.p256dh,s.keys?.auth])).digest('hex');
 async function deliver(job,kind){
  const field=kind==='approval'?'approvalDelivered':'terminalDelivered';
  const delivered=new Set((Array.isArray(job[field])?job[field]:[]).filter(id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)));
  for(const sub of [...state.subscriptions]){
   if(closed)return false;if(!state.jobs.includes(job))return true;
   const id=subscriptionId(sub);
   if(delivered.has(id)||!state.subscriptions.some(x=>subscriptionId(x)===id))continue;
   let sent=false,retired=false;
   try{await dispatch(sub,{kind,threadId:job.threadId,...(typeof nodeId==='string'&&UUID.test(nodeId)?{nodeId}:{})});sent=true}catch(e){
    if(closed)return false;
    if([404,410].includes(e.statusCode)){
     // A changed key at the same endpoint is a different, new subscription.
     const before=state.subscriptions.length;state.subscriptions=state.subscriptions.filter(x=>subscriptionId(x)!==id);retired=state.subscriptions.length!==before;
    }
   }
   if(closed)return false;
   if(sent){delivered.add(id);job[field]=[...delivered];save()}
   else if(retired)save();
  }
  // Retry outstanding devices only, under the existing per-event attempt cap.
  return state.subscriptions.every(x=>delivered.has(subscriptionId(x)));
 }
 let busy=false,probeOrdinal=0;const lastProbe=new Map();
 async function tick(){if(closed||busy||!state.jobs.length)return;busy=true;try{
  const now=clock(),before=state.jobs.length;state.jobs=state.jobs.filter(j=>now-j.created<86400000);let changed=state.jobs.length!==before;
  const live=new Set(state.jobs.map(j=>j.requestId));for(const id of lastProbe.keys())if(!live.has(id))lastProbe.delete(id);
  // Fixed budget; consider the least recently probed jobs first without reordering the persisted eviction list.
  const batch=state.subscriptions.length?[...state.jobs].sort((a,b)=>(lastProbe.get(a.requestId)||0)-(lastProbe.get(b.requestId)||0)).slice(0,12):[];
  for(const job of batch){try{
   if(closed)return;if(!state.subscriptions.length||!state.jobs.includes(job))continue;
   lastProbe.set(job.requestId,++probeOrdinal);
   const d=await detail(job.threadId,job.requestId);if(closed)return;if(!state.subscriptions.length||!state.jobs.includes(job))continue;
   const target='pocket:'+job.requestId,turn=d.turnStates?.find(t=>t.clientIds.includes(target));if(!turn)continue;
   const terminal=['completed','failed','interrupted'].includes(turn.status);
   const waiting=!terminal&&d.thread.flags?.some(x=>x==='waitingOnApproval'||x==='waitingOnUserInput');
   if(waiting){if(!job.waiting&&(job.approvalAttempts||0)<4&&now>=(job.nextApprovalAt||0)){job.approvalAttempts=(job.approvalAttempts||0)+1;job.nextApprovalAt=now+30000;const done=await deliver(job,'approval');if(closed)return;if(done)job.waiting=true;changed=true}continue}
   if(job.waiting||job.approvalAttempts||job.approvalDelivered){job.waiting=false;job.approvalAttempts=0;job.nextApprovalAt=0;delete job.approvalDelivered;changed=true}
   if(!terminal){if(job.terminal){job.terminal=null;job.stable=0;job.attempts=0;job.nextAttempt=0;delete job.terminalDelivered;changed=true}continue}
   if(d.queue?.some(q=>q.id===target))continue;
   if(job.terminal===turn.status)job.stable++;else{job.terminal=turn.status;job.stable=1;job.attempts=0;job.nextAttempt=0;delete job.terminalDelivered}changed=true;
   if(job.stable>=2&&now>=(job.nextAttempt||0)){job.attempts++;job.nextAttempt=now+30000;const done=await deliver(job,turn.status==='completed'?'complete':'stopped');if(closed)return;if(done||job.attempts>=4)state.jobs=state.jobs.filter(x=>x!==job)}
  }catch{}}
  if(changed)save()
 }finally{busy=false}}
 const timer=setInterval(()=>{tick().catch(()=>{})},interval);timer.unref();
 return{publicKey:keys.publicKey,subscribe,unsubscribe,status,track,tick,close:()=>{closed=true;clearInterval(timer)}};
}
module.exports={createPush,validEndpoint,parseSubscription};
