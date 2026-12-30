'use strict';
const path=require('node:path'),fs=require('node:fs');
const {normalizeHost,versionPattern,update}=require('./release.cjs');
const current=require('./package.json').version;
const day=86400000;
function watch(home,request=fetch){
 const config=path.join(home,'channel.json'),state=path.join(home,'last-check.json');
 if(!fs.existsSync(config))return;
 const channel=JSON.parse(fs.readFileSync(config,'utf8'));
 const result=fs.existsSync(state)?JSON.parse(fs.readFileSync(state,'utf8')):{};
 function save(){
  fs.writeFileSync(state+'.tmp',JSON.stringify(result),{mode:0o600});
  fs.renameSync(state+'.tmp',state);
 }
 async function check(){
  if(Date.now()-result.at<day)return;
  result.at=Date.now();save();
  if(channel.legacy){
   const version=await update(channel.legacy,current,null,request);
   result.latest=version===current?null:{version};
  }else{
   const r=await request('https://'+normalizeHost(channel.domain)+'/channel',{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify({platform:process.platform,feed:channel.feed}),signal:AbortSignal.timeout(15000)});
   if(!r.ok)throw Error('Channel unavailable');
   const {version,sha256}=await r.json();
   if(version&&(!versionPattern.test(version)||!/^[a-f0-9]{64}$/.test(sha256)))throw Error('Invalid manifest');
   result.latest=version&&version.localeCompare(current,'en',{numeric:true})>0?{version,sha256}:null;
  }
  save();
 }
 function run(){check().catch(()=>console.warn('Private update check unavailable'))}
 run();setInterval(run,3600000).unref();
 return result;
}
module.exports={watch};
