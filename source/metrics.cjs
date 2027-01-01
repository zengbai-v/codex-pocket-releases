'use strict';
const os=require('node:os'),fs=require('node:fs/promises');
function ticks(){
 let total=0,idle=0;
 const cpus=os.cpus();
 for(const {times} of cpus){idle+=times.idle;total+=Object.values(times).reduce((a,b)=>a+b,0)}
 return {idle,total,count:cpus.length};
}
async function readDisk(root){
 const {blocks,bsize,bavail}=await fs.statfs(root);
 const total=blocks*bsize,free=bavail*bsize;
 if(!Number.isSafeInteger(blocks)||blocks<=0||!Number.isSafeInteger(bsize)||bsize<=0||!Number.isSafeInteger(bavail)||bavail<0||bavail>blocks||!Number.isSafeInteger(total)||!Number.isSafeInteger(free))throw Error('Invalid disk capacity');
 return {total,used:total-free};
}
function monitorRead(read){
 let pending;
 return async()=>{
  // A timed-out OS operation may still be running. Do not launch or attach more work until it settles.
  if(pending)return null;
  const flight=read();pending=flight;
  const clear=()=>{if(pending===flight)pending=null};
  flight.then(clear,clear);
  let timer;
  try{return await Promise.race([flight,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),3000)})])}
  catch{return null}
  finally{clearTimeout(timer)}
 };
}
async function readMemory(allowUnknown=false){
 const total=os.totalmem();
 let available=os.freemem(),swap=null,estimated=process.platform==='linux';
 if(process.platform==='linux'){
  // Optional Linux-specific details: retain OS memory fallback if procfs is unavailable.
  const mem=await fs.readFile('/proc/meminfo','utf8').catch(()=>null);
  if(mem!==null){
   const bytes=k=>{
    const match=mem.match(new RegExp('^'+k+':[ \\t]+([0-9]+)[ \\t]+kB[ \\t]*\\r?$','m'));
    const value=match?Number(match[1])*1024:null;
    return Number.isSafeInteger(value)?value:null;
   };
   const free=bytes('MemAvailable'),memTotal=bytes('MemTotal'),swapTotal=bytes('SwapTotal'),swapFree=bytes('SwapFree');
   if(free!==null&&free<=total&&(memTotal===null||free<=memTotal)){available=free;estimated=false}
   if(swapTotal!==null&&swapFree!==null&&swapFree<=swapTotal)swap={total:swapTotal,used:swapTotal-swapFree};
  }
 }
 const valid=Number.isSafeInteger(total)&&total>0&&Number.isSafeInteger(available)&&available>=0&&available<=total;
 if(!valid&&!allowUnknown)throw Error('Invalid memory capacity');
 return {memory:valid?{total,used:total-available,...(estimated?{estimated:true}:{})}:null,swap};
}
async function resources(root,{allowUnknownDisk=false,allowUnknownMemory=false,diskRead=()=>readDisk(root),memoryRead=()=>readMemory(allowUnknownMemory)}={}){
 const diskResult=async()=>{
  try{const disk=await diskRead();if(!disk&&!allowUnknownDisk)throw Error('Invalid disk capacity');return disk}
  catch(error){if(!allowUnknownDisk)throw error;return null}
 };
 const memoryResult=async()=>{try{return await memoryRead()}catch(error){if(!allowUnknownMemory)throw error;return null}};
 const [disk,data]=allowUnknownDisk&&allowUnknownMemory?await Promise.all([diskResult(),memoryResult()]):[await diskResult(),await memoryResult()];
 if(!data?.memory&&!allowUnknownMemory)throw Error('Invalid memory capacity');
 return {memory:data?.memory??null,swap:data?.swap??null,disk};
}
async function readAccount(client){
 let timer,expired=false;
 const start=performance.now();
 try{
  const probe=(async()=>{
   const rpc=await client();
   const remaining=Math.floor(3000-(performance.now()-start));
   if(expired||remaining<=0)throw Error('Monitoring deadline');
   return rpc.request('account/read',{refreshToken:false},remaining);
  })();
  return await Promise.race([probe,new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(Error('Monitoring deadline'))},3000)})]);
 }finally{clearTimeout(timer)}
}
function sampler(root,client){
 let last=ticks(),cached,inFlight;
 const diskRead=monitorRead(()=>readDisk(root)),memoryRead=monitorRead(()=>readMemory(true));
 return async()=>{
  const age=cached?Date.now()-cached.sampledAt:Infinity;
  if(age>=0&&age<15000)return cached;
  if(inFlight)return inFlight;
  const flight=(async()=>{
  const data=await resources(root,{allowUnknownDisk:true,allowUnknownMemory:true,diskRead,memoryRead});
  const next=ticks(),elapsed=next.total-last.total,idle=next.idle-last.idle;
  const valid=next.count>0&&next.count===last.count&&Number.isFinite(elapsed)&&elapsed>0&&idle>=0&&idle<=elapsed;
  const cpu=valid?Math.round(100*(1-idle/elapsed)):null;
  last=next;
  let codex='未知';
  try{
   codex=(await readAccount(client)).account?'已登录':'待登录';
  }catch{codex='未确认'}
  cached={...data,cpu,uptime:os.uptime(),sampledAt:Date.now(),pocket:'在线',codex};
  return cached;
  })();
  inFlight=flight;
  try{return await flight}finally{if(inFlight===flight)inFlight=null}
 };
}
module.exports={resources,sampler};
