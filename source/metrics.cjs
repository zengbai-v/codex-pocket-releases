'use strict';
const os=require('node:os'),fs=require('node:fs/promises');
function ticks(){
 let total=0,idle=0;
 for(const {times} of os.cpus()){idle+=times.idle;total+=Object.values(times).reduce((a,b)=>a+b,0)}
 return {idle,total};
}
async function resources(root){
 const disk=await fs.statfs(root);
 let available=os.freemem(),swap=null;
 if(process.platform==='linux'){
  const mem=await fs.readFile('/proc/meminfo','utf8');
  const bytes=k=>Number(mem.match(new RegExp(k+': +([0-9]+)'))[1])*1024;
  available=bytes('MemAvailable');
  swap={total:bytes('SwapTotal'),used:bytes('SwapTotal')-bytes('SwapFree')};
 }
 return {memory:{total:os.totalmem(),used:os.totalmem()-available},swap,disk:{total:disk.blocks*disk.bsize,used:(disk.blocks-disk.bavail)*disk.bsize}};
}
function sampler(root,client){
 let last=ticks(),cached;
 return async()=>{
  if(cached&&Date.now()-cached.sampledAt<15000)return cached;
  const data=await resources(root);
  const next=ticks(),elapsed=next.total-last.total;
  const cpu=elapsed>0?Math.round(100*(1-(next.idle-last.idle)/elapsed)):null;
  last=next;
  let codex='未知';
  try{
   const rpc=await client();
   codex=(await rpc.request('account/read',{refreshToken:false},3000)).account?'已登录':'待登录';
  }catch{codex='未确认'}
  cached={...data,cpu,uptime:os.uptime(),sampledAt:Date.now(),pocket:'在线',codex};
  return cached;
 };
}
module.exports={resources,sampler};
