'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {normalizeSnapshot}=require('./hud-normalize.cjs');
function createHudPublisher({home,counts,quota,hudQuota,codex,now=Date.now,intervalMs=15000}){
 const settings=path.join(home,'hud-settings.json'),target=path.join(home,'hud-status.json');
 let timer,stopped=false,busy=false,lastQuota=0,verified=null,weekly=null,lastCodex=0,activity=null;
 function enabled(){
  try{const s=fs.lstatSync(settings);if(!s.isFile()||s.isSymbolicLink()||s.size>65536)return null;
   const v=JSON.parse(fs.readFileSync(settings,'utf8').replace(/^\uFEFF/,''));return v.Enabled===true?v:null;
  }catch(e){return null;}
 }
 function write(value){
  const temp=target+'.'+crypto.randomUUID()+'.tmp';
  fs.writeFileSync(temp,JSON.stringify(value),{flag:'wx',mode:0o600});
  try{fs.renameSync(temp,target);}catch(e){try{fs.unlinkSync(temp)}catch{}throw e}
 }
 async function tick(){
  if(stopped||busy)return;
  const options=enabled();if(!options)return;
  busy=true;
  try{
   const at=now(),wantsQuota=Array.isArray(options.Pinned)&&options.Pinned.some(k=>k==='quota'||k==='quota_week');
   if(!wantsQuota){verified=null;weekly=null;lastQuota=0;}
   else if(!lastQuota||at-lastQuota>=60000){
    lastQuota=at;
    try{if(hudQuota){const q=await hudQuota();verified=q.quota;weekly=q.weeklyQuota;}else verified=await quota();}catch{verified=null;weekly=null;}
   }
   const wantsCodex=Array.isArray(options.Pinned)&&options.Pinned.some(k=>k==='codex_running'||k==='codex_waiting');
   if(!wantsCodex){activity=null;lastCodex=0;}
   else if(codex&&(!lastCodex||at-lastCodex>=60000)){lastCodex=at;try{activity=await codex();}catch{activity=null;}}
   const current=enabled();if(stopped||!current)return;
   const pins=Array.isArray(current.Pinned)?current.Pinned:[];
   let jobs=null;try{jobs=counts()}catch{}
   write(normalizeSnapshot({sampledAt:now(),jobs,quota:pins.includes("quota")?verified:null,...(pins.includes("quota_week")&&weekly?{weeklyQuota:weekly}:{}),...(pins.some(k=>k==="codex_running"||k==="codex_waiting")&&activity?{codex:activity}:{})}));
  }finally{busy=false;}
 }
 function start(){
  if(timer||stopped)return;
  const run=()=>tick().catch(()=>{});
  run();timer=setInterval(run,intervalMs);timer.unref();
 }
 function stop(){stopped=true;if(timer)clearInterval(timer);}
 return {start,stop,tick};
}
module.exports={createHudPublisher};
