'use strict';
const fs=require('fs'),path=require('path'),webpush=require('web-push');
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function validEndpoint(value){if(typeof value!=='string'||value.length>2048)return false;try{const u=new URL(value),h=u.hostname;return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&!u.hash&&(h==='fcm.googleapis.com'||h==='updates.push.services.mozilla.com'||h==='web.push.apple.com'||h.endsWith('.push.apple.com'))}catch{return false}}
function parseSubscription(s){if(!s||!validEndpoint(s.endpoint)||typeof s.keys?.p256dh!=='string'||typeof s.keys?.auth!=='string'||!/^[A-Za-z0-9_-]+$/.test(s.keys.p256dh)||!/^[A-Za-z0-9_-]+$/.test(s.keys.auth))throw Object.assign(Error('无效的通知订阅'),{status:400});const p=Buffer.from(s.keys.p256dh,'base64url'),a=Buffer.from(s.keys.auth,'base64url');if(p.length!==65||p[0]!==4||a.length!==16)throw Object.assign(Error('无效的通知密钥'),{status:400});return{endpoint:s.endpoint,keys:{p256dh:s.keys.p256dh,auth:s.keys.auth}}}
function createPush({dir,detail,subject='mailto:owner@example.com',send,interval=4000,clock=()=>Date.now()}){
 fs.mkdirSync(dir,{recursive:true});const filename=path.join(dir,'push-state.json'),keyfile=path.join(dir,'push-vapid.json');
 let keys;if(fs.existsSync(keyfile))keys=JSON.parse(fs.readFileSync(keyfile,'utf8'));else{keys=webpush.generateVAPIDKeys();fs.writeFileSync(keyfile,JSON.stringify(keys),{flag:'wx',mode:0o600})}
 let state={subscriptions:[],jobs:[]};if(fs.existsSync(filename)){try{const v=JSON.parse(fs.readFileSync(filename,'utf8'));state.subscriptions=(v.subscriptions||[]).filter(x=>validEndpoint(x.endpoint));state.jobs=(v.jobs||[]).filter(x=>UUID.test(x.threadId)&&UUID.test(x.requestId))}catch{}}
 function save(){const temp=filename+'.tmp';fs.writeFileSync(temp,JSON.stringify(state),{mode:0o600});fs.renameSync(temp,filename)}
 const dispatch=send||((subscription,payload)=>webpush.sendNotification(subscription,JSON.stringify(payload),{TTL:120,vapidDetails:{subject,publicKey:keys.publicKey,privateKey:keys.privateKey},timeout:10000,...(process.env.HTTPS_PROXY?{proxy:process.env.HTTPS_PROXY}:{})}));
 function subscribe(s){const sub=parseSubscription(s);state.subscriptions=state.subscriptions.filter(x=>x.endpoint!==sub.endpoint);state.subscriptions.push(sub);state.subscriptions=state.subscriptions.slice(-8);save();return{enabled:true}}
 function unsubscribe(endpoint){if(typeof endpoint==='string'){state.subscriptions=state.subscriptions.filter(x=>x.endpoint!==endpoint);save()}return{enabled:false}}
 function track(threadId,requestId){if(!state.subscriptions.length||!UUID.test(threadId)||!UUID.test(requestId)||state.jobs.some(j=>j.requestId===requestId))return;state.jobs=state.jobs.filter(j=>clock()-j.created<86400000);state.jobs.push({threadId,requestId,created:clock(),waiting:false,terminal:null,stable:0,attempts:0});state.jobs=state.jobs.slice(-50);save()}
 async function deliver(job,kind){const subs=[...state.subscriptions];let delivered=0,permanent=0;for(const sub of subs){try{await dispatch(sub,{kind,threadId:job.threadId});delivered++}catch(e){if([404,410].includes(e.statusCode)){state.subscriptions=state.subscriptions.filter(x=>x.endpoint!==sub.endpoint);permanent++}}}return delivered>0||permanent===subs.length}
 let busy=false;
 async function tick(){if(busy||!state.subscriptions.length||!state.jobs.length)return;busy=true;try{
  let changed=false;const now=clock();state.jobs=state.jobs.filter(j=>now-j.created<86400000);for(const job of [...state.jobs].slice(0,12)){try{
   const d=await detail(job.threadId,job.requestId);const target='pocket:'+job.requestId,turn=d.turnStates?.find(t=>t.clientIds.includes(target));if(!turn)continue;
   const waiting=d.thread.flags?.some(x=>x==='waitingOnApproval'||x==='waitingOnUserInput');
   if(waiting){if(!job.waiting&&(job.approvalAttempts||0)<4&&now>=(job.nextApprovalAt||0)){job.approvalAttempts=(job.approvalAttempts||0)+1;job.nextApprovalAt=now+30000;if(await deliver(job,'approval'))job.waiting=true;changed=true}continue}
   if(job.waiting||job.approvalAttempts){job.waiting=false;job.approvalAttempts=0;job.nextApprovalAt=0;changed=true}
   if(!['completed','failed','interrupted'].includes(turn.status)){if(job.terminal){job.terminal=null;job.stable=0;job.attempts=0;job.nextAttempt=0;changed=true}continue}
   if(d.queue?.some(q=>q.id===target))continue;
   if(job.terminal===turn.status)job.stable++;else{job.terminal=turn.status;job.stable=1;job.attempts=0;job.nextAttempt=0}changed=true;
   if(job.stable>=2&&now>=(job.nextAttempt||0)){job.attempts++;job.nextAttempt=now+30000;const done=await deliver(job,turn.status==='completed'?'complete':'stopped');if(done||job.attempts>=4)state.jobs=state.jobs.filter(x=>x!==job)}
  }catch{}}
  if(changed)save()
 }finally{busy=false}}
 const timer=setInterval(()=>{tick().catch(()=>{})},interval);timer.unref();
 return{publicKey:keys.publicKey,subscribe,unsubscribe,track,tick,close:()=>clearInterval(timer)};
}
module.exports={createPush,validEndpoint,parseSubscription};
