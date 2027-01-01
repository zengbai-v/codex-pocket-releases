'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {identity}=require('./auth.cjs'),{normalize,UUID}=require('./config.cjs');
const {makeVerifier}=require('./access.cjs'),{normalizeHost}=require('./release.cjs');
const home=path.resolve(process.env.POCKET_HOME||path.join(os.homedir(),'.pocket-workstation'));
const file=path.join(home,'node.json');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
function config(d){
 const host=normalizeHost(d.host);
 if(!UUID.test(d.nodeId)||!['node','admin'].includes(d.role)||typeof d.name!=='string'||!d.name.trim()||d.name.length>48)throw Error('Invalid node configuration');
 if(d.historyRoots!==undefined&&(!Array.isArray(d.historyRoots)||d.historyRoots.some(p=>typeof p!=='string'||!path.isAbsolute(p))))throw Error('Invalid authorized workspace');
 if(d.access){
  const a=normalize(d.access);
  if(a.host!==host)throw Error('Access hostname mismatch');
  d.access=a;
 }
 return d;
}
function setup(host,name,role='node',legacy,historyRoots){
 const d={host,name,role,nodeId:crypto.randomUUID(),...(role==="node"&&Array.isArray(historyRoots)?{historyRoots}:{})};
 if(legacy){
  const old=read(legacy);
  if(old.baseline==='2.4.4'){
   d.access=normalize({...old,tunnelId:old.tunnelId||d.nodeId});
   d.workspace=path.join(os.homedir(),'Documents','Codex','CodexPocket Chats');
  }else{
   d.access=normalize(old);
   d.workspace=path.join(os.homedir(),'Documents','CodexPocket Friends');
  }
 }
 config(d);
 fs.mkdirSync(home,{recursive:true,mode:0o700});
 fs.writeFileSync(file,JSON.stringify(d,null,2),{flag:'wx',mode:0o600});
 return d;
}
function open(d){
 return identity(path.join(home,d.role+'.sqlite'),d.role+'-'+d.nodeId,d.role==='admin'?3600000:undefined);
}
function start(createServer){
 process.umask(0o077);
 const d=config(read(file)),admin=d.role==='admin',auth=open(d);
 const verify=d.access?makeVerifier(d.access):async()=>true;
 const work=path.resolve(d.workspace||path.join(home,'work'));
 if(!admin)fs.mkdirSync(work,{recursive:true});
 if(d.access?.proxy)process.env.HTTPS_PROXY=process.env.HTTP_PROXY=d.access.proxy;
 const options={host:d.host,origin:'https://'+d.host,auth,verify,receiptDir:path.join(home,'data'),newChatCwd:work,pushEnabled:!admin};
 if(admin)options.admin=require('./control.cjs').control(auth.db,home,undefined,d.host);
 else {
  options.historyRoots=(d.historyRoots||[]).filter(p=>{try{return fs.statSync(p).isDirectory()}catch{return false}});
  if(process.platform==='win32'){
   options.hudHome=home;
   if(!d.access){
    const key=path.join(home,'phone.key');
    if(!fs.existsSync(key))fs.writeFileSync(key,require('node:crypto').randomBytes(32),{flag:'wx',mode:0o600});
    options.phoneKey=fs.readFileSync(key);
   }
  }
  options.station={nodeId:d.nodeId,name:d.name};
  options.updates=require('./channel.cjs').watch(home);
 }
 const server=createServer(options);
 let stopRelay;
 server.listen(admin?38766:38765,'127.0.0.1',()=>{console.log('Pocket listening on loopback');if(!admin&&!d.access)stopRelay=require('./relay-station.cjs').watch(home,d.host)});
 process.once('SIGTERM',()=>{stopRelay?.();server.close();server.closeAllConnections()});
}
module.exports={setup,start,config,open,home};
if(require.main===module){
 process.umask(0o077);
 const [mode,host,name,legacy]=process.argv.slice(2);
 (async()=>{
  if(mode==='backup'||mode==='rollback'){
   const current=config(read(file));
   let previous;
   if(mode==='rollback'){
    if(!/^node-\d{13}\.bak$/.test(host))throw Error('Invalid backup');
    previous=config(read(path.join(home,host)));
    if(['role','host','nodeId'].some(k=>current[k]!==previous[k])||JSON.stringify(current.access)!==JSON.stringify(previous.access))throw Error('Security boundary mismatch');
   }
   const backup='node-'+Date.now()+'.bak';
   fs.writeFileSync(path.join(home,backup),JSON.stringify(current,null,2),{mode:0o600,flag:'wx'});
   console.log('Saved',backup);
   if(previous){
    const tmp=file+'.'+crypto.randomUUID();
    fs.writeFileSync(tmp,JSON.stringify(previous,null,2),{mode:0o600,flag:'wx'});
    fs.renameSync(tmp,file);
    console.log('Restored node configuration. Restart to apply.');
   }
   return;
  }
  if(mode==='check'){
   const d=config(read(file));
   if(d.role==='node')require('./rpc.cjs').resolveCodex();
   console.log(require('./package.json').version,d.role,process.platform,d.access?'Access + Pocket':'Pocket');
   return;
  }
  if(!process.stdout.isTTY)throw Error('Interactive terminal required');
  let d;
  let historyRoots=[];if(["node","claim"].includes(mode)&&process.env.POCKET_HISTORY!=="none"){const rpc=await new (require("./rpc.cjs").Rpc)().init();try{historyRoots=await require("./history-roots.cjs").discoverHistoryRoots(rpc,path.join(home,"work"));console.log("Authorizing "+historyRoots.length+" existing local Codex workspaces; set POCKET_HISTORY=none before setup to exclude history.")}finally{rpc.close()}}
  if(mode==='claim'){
   const domain=normalizeHost(host);
   const code=fs.readFileSync(0,'utf8').trim();
   if(fs.existsSync(file))throw Error('Already configured');
   const r=await fetch('https://'+domain+'/claim',{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify({code}),signal:AbortSignal.timeout(30000)});
   if(!r.ok)throw Error('Invitation unavailable');
   const result=await r.json();
   if(typeof result.token!=='string'||!result.token)throw Error('Missing tunnel token');
   d=setup(result.host,name,"node",undefined,historyRoots);
   fs.writeFileSync(path.join(home,'channel.json'),JSON.stringify({domain,feed:result.feed}),{mode:0o600,flag:'wx'});
   fs.writeFileSync(path.join(home,'tunnel.token'),result.token,{mode:0o600,flag:'wx'});
  }else if(mode==='invite')d=config(read(file));
  else if(['admin','node'].includes(mode))d=setup(host,name,mode,legacy,historyRoots);
  else throw Error('Expected node, admin, claim, check or invite');
  console.log('One-time setup code (10 minutes):',open(d).invite());
 })().catch(()=>{console.error('Setup failed. Check domain, existing configuration and invitation.');process.exitCode=1});
}
