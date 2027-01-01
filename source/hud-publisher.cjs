'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {normalizeSnapshot}=require('./hud-normalize.cjs');
function createHudPublisher({home,counts,quota,hudQuota,codex,now=Date.now,intervalMs=15000}){
 const settings=path.join(home,'hud-settings.json'),target=path.join(home,'hud-status.json');
 let timer,stopped=false;
 const metric=()=>({wanted:false,epoch:0,last:null,flight:null,value:null});
 const quotaState=metric(),codexState=metric();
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
 function setWanted(state,wanted){
  if(state.wanted===wanted)return;
  state.wanted=wanted;state.epoch++;state.last=null;state.value=null;
 }
 function pinsNow(){
  if(stopped)return null;
  const current=enabled(),pins=Array.isArray(current?.Pinned)?current.Pinned:[];
  setWanted(quotaState,!!current&&pins.some(k=>k==='quota'||k==='quota_week'));
  setWanted(codexState,!!current&&!!codex&&pins.some(k=>k==='codex_running'||k==='codex_waiting'));
  return current?pins:null;
 }
 function publish(pins){
  if(stopped||!pins)return;
  let jobs=null;try{jobs=counts()}catch{}
  const q=quotaState.value,c=codexState.value;
  write(normalizeSnapshot({sampledAt:now(),jobs,quota:pins.includes('quota')?q?.quota:null,...(pins.includes('quota_week')&&q?.weeklyQuota?{weeklyQuota:q.weeklyQuota}:{}),...(pins.some(k=>k==='codex_running'||k==='codex_waiting')&&c?{codex:c}:{})}));
 }
 function launch(state,read,at){
  if(!state.wanted||state.flight||state.last!==null&&at-state.last<60000)return null;
  const epoch=state.epoch;state.last=at;
  // One physical flight per metric; invalidating its result does not start another request.
  const current=()=>{const pins=pinsNow();return pins&&state.wanted&&state.epoch===epoch?pins:null;};
  const flight=Promise.resolve().then(async()=>{
   if(!current())return;
   let value=null;try{value=await read()}catch{}
   const pins=current();if(!pins)return;
   state.value=value;publish(pins);
  }).finally(()=>{state.flight=null});
  state.flight=flight;return flight;
 }
 async function tick(){
  const pins=pinsNow();if(!pins)return;
  // The local jobs heartbeat can advance even when either remote read is still pending.
  publish(pins);
  const at=now(),fresh=[launch(quotaState,async()=>hudQuota?await hudQuota():{quota:await quota()},at),launch(codexState,codex,at)].filter(Boolean);
  await Promise.all(fresh);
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
