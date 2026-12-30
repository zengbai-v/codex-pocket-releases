'use strict';
// Local desktop helper. The GUI passes input through a private pipe, never argv.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const http=require('node:http'),https=require('node:https'),dns=require('node:dns');
const {spawnSync}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const {normalizeHost}=require('./release.cjs');
const {UUID}=require('./config.cjs');
const station=require('./station.cjs');
const home=station.home;
const file=name=>path.join(home,name);
const exists=name=>fs.existsSync(file(name));
const fail=reason=>{throw Object.assign(new Error('Setup unavailable'),{reason})};
function domain(value){
 if(typeof value!=='string')fail('domain');
 try{
  const h=normalizeHost(value.trim().toLowerCase().replace(/^https:\/\//,'').replace(/\/$/,''));
  if(/(^|\.)(localhost|local|internal|lan|home|onion)$/.test(h))fail('domain');
  return h;
 }catch{fail('domain')}
}
// Check every DNS answer and connect to that exact result. Never follow redirects.
const denied=new (require('node:net').BlockList)();
for(const [ip,bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]])denied.addSubnet(ip,bits);
function publicLookup(name,options,cb){
 dns.lookup(name,{all:true,family:4},(err,records)=>{
  if(err||!records.length||records.some(r=>denied.check(r.address)))return cb(Error('No public address'));
  cb(null,records[0].address,4);
 });
}
function remoteAgent(host){
 const agent=new https.Agent({keepAlive:false});
 agent.createConnection=(_options,callback)=>{
  dns.lookup(host,{all:true,family:4},(err,records)=>{
   if(err||!records.length||records.some(r=>denied.check(r.address)))return callback(Error('No public address'));
   const tls=require('node:tls'),sockets=[];
   let waiting=records.length,done=false;
   for(const r of records){
    const s=tls.connect({host:r.address,port:443,servername:host,rejectUnauthorized:true,ALPNProtocols:['http/1.1']});
    sockets.push(s);
    s.setTimeout(8500,()=>s.destroy(Error('TLS connect timeout')));
    s.once('error',e=>{if(!done&&!--waiting){done=true;callback(e)}});
    s.once('secureConnect',()=>{
     if(done){s.destroy();return}
     done=true;s.setTimeout(0);
     for(const other of sockets)if(other!==s)other.destroy();
     callback(null,s);
    });
   }
  });
 };
 return agent;
}
function request(host,route,{local=false,body,challenge}={}){
 const headers={Host:host};
 if(local)headers['X-Forwarded-Proto']='https';
 if(challenge)headers['X-Pocket-Probe']=challenge;
 if(body)headers['Content-Type']='application/json';
 return new Promise((resolve,reject)=>{
  const opts=local?{hostname:'127.0.0.1',port:38765}:{hostname:host,servername:host,lookup:publicLookup,family:4,rejectUnauthorized:true};
  const req=(local?http:https).request({...opts,path:route,method:body?'POST':'GET',headers,agent:local?false:remoteAgent(host),signal:AbortSignal.timeout(local?1200:body?30000:12000)},res=>{
   let data='';
   res.setEncoding('utf8');
   res.on('error',reject);
   res.on('data',chunk=>{data+=chunk;if(data.length>16384)res.destroy(Error('Oversize response'))});
   res.on('end',()=>resolve({status:res.statusCode,proof:res.headers['x-pocket-proof'],data}));
  });
  req.on('error',reject);req.end(body&&JSON.stringify(body));
 });
}
function codex(){
 let exe;
 try{exe=require('./rpc.cjs').resolveCodex()}catch{return 'missing'}
 const login=spawnSync(exe,['login','status'],{stdio:'ignore',windowsHide:true,timeout:7000});
 return login.status===0?'ok':login.error?'unknown':'login';
}
function checkToken(token){
 try{
  if(typeof token!=='string'||token.length>4096||!/^[A-Za-z0-9+/_=-]+$/.test(token))fail('token');
  const v=JSON.parse(Buffer.from(token,'base64').toString());
  if(!UUID.test(v.t)||!/^[a-f0-9]{32}$/i.test(v.a)||typeof v.s!=='string'||Buffer.from(v.s,'base64').length<16)fail('token');
 }catch{fail('token')}
}
function fresh(){
 if(['node.json','node.sqlite','channel.json','tunnel.token'].some(exists))fail('existing');
}
async function enroll(input,send=request){
 const address=domain(input.address);
 if(input.approved!==true)fail('consent');
 fresh();
 let historyRoots=[];if(input.includeHistory===true){const rpc=await new (require("./rpc.cjs").Rpc)().init();try{historyRoots=await require("./history-roots.cjs").discoverHistoryRoots(rpc,file("work"))}catch{fail("history")}finally{rpc.close()}}
 const secret=String(input.credential||'').trim();
 let host=address,token=secret,channel;
 if(input.mode==='claim'||input.mode==='apply'){
  const bound=input.mode==='apply';
  const body=bound?{receipt:input.receipt}:{};
  let route='/claim';
  if(bound&&input.resume)route='/request/resume';
  else{
  if(!/^[\w-]{43}$/.test(secret))fail('invite');
   body.code=secret;
  }
  const r=await send(address,route,{body});
  if(r.status!==200)fail(bound?'interrupted':'invite');
  const data=JSON.parse(r.data);
  host=domain(data.host);
  if(host!==data.host||host===address||bound&&host!==input.expected||!/^[\w-]{43}$/.test(data.feed))fail('response');
  token=data.token;
  channel={domain:address,feed:data.feed};
 }else if(input.mode!=='self')fail('mode');
 checkToken(token);
 // Commit node.json last. Never replace a pre-existing profile or its account.
 const created=[];
 function put(name,content){
  const fd=fs.openSync(file(name),'wx',0o600);
  created.push(name);
  try{fs.writeFileSync(fd,content);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
 }
 try{
  if(channel)put('channel.json',JSON.stringify(channel));
  put('tunnel.token',token);
  put('node.json',JSON.stringify(station.config({host,name:input.mode==='apply'?input.prefix:'Windows',nodeId:crypto.randomUUID(),role:'node',phoneManaged:true,historyRoots})));
 }catch(e){for(const name of created.reverse())fs.unlinkSync(file(name));throw e}
}
async function application(a,action,send=request){
 const {label,reserved,invitation}=require('./applications.cjs');
 const address=domain(a.portal),zone=domain(a.zone),{receipt,prefix}=a;
 if(!label.test(prefix)||prefix.startsWith('xn--')||reserved.has(prefix))fail('prefix');
 const expected=domain(prefix+'.'+zone);
 if(expected===address)fail('prefix');
 async function post(step,extra){
  const r=await send(address,'/request/'+step,{body:{receipt,...extra}});
  if(r.status===404&&step==='status')return {host:expected,state:'expired'};
  if(r.status===429)fail('limited');
  if(step==='apply'&&[400,409].includes(r.status))fail('prefix');
  if(r.status!==200)fail('interrupted');
  const data=JSON.parse(r.data);
  if(data.host!==expected)fail('response');
  return data;
 }
 if(exists('node.json')){
  const d=JSON.parse(fs.readFileSync(file('node.json'),'utf8'));
  if(!d.phoneManaged||d.host!==expected)fail('existing');
 }else{
  fresh();
  const r=action==='apply'?await post('apply',{prefix,expected}):await post(action==='cancel'?'cancel':'status');
  const pending={state:r.state,host:expected};
  if(['rejected','cancelled','expired','conflict','revoked','review','complete'].includes(r.state))return {...pending,discard:true};
  if(['pending','creating'].includes(r.state))return pending;
  let credential;
  if(r.state==='approved')credential=(await post('collect')).code;
  else if(r.state==='delivered'&&UUID.test(r.id))credential=invitation(receipt,r.id);
  else if(r.state!=='claimed')fail('response');
  await enroll({mode:'apply',approved:true,address,prefix,expected,receipt,credential,includeHistory:a.includeHistory===true,resume:r.state==='claimed'},send);
 }
 // Once the profile is committed, a lost ack must never lead to another claim.
 try{await post('ack');return {discard:true}}catch{return {ackPending:true}}
}
function qr(url){
 const matrix=require('qrcode-generator')(0,'M');matrix.addData(url,'Byte');matrix.make();
 const list=Array.from({length:matrix.getModuleCount()},(_,i)=>i);
 return list.map(i=>list.map(j=>matrix.isDark(i,j)?'1':'0').join(''));
}
async function probe(host,local,send=request){
 try{
  const challenge=crypto.randomBytes(24).toString('hex');
  const key=fs.readFileSync(file('phone.key'));
  if(key.length!==32)return false;
  const r=await send(host,'/api/node',{local,challenge});
  return r.status===401&&r.proof===crypto.createHmac('sha256',key).update(challenge).digest('hex');
 }catch{return false}
}
async function publicReady(host){
 if(!await probe(host,false))return false;
 try{
  const login=await request(host,'/');
  return login.status===200&&login.data.includes('id="sign"')&&login.data.includes('src="/login.js"');
 }catch{return false}
}
async function run(input){
 const result={state:'unknown',configured:exists('node.json')};
 try{
  fs.mkdirSync(file('work'),{recursive:true,mode:0o700});
  result.codex=codex();
  let connect=input.action==='connect';
  if(input.application){
   if(connect||input.action==='apply'&&!input.approved)fail('consent');
   if(!result.configured&&input.action!=='cancel'){
    if(result.codex!=='ok')fail('codex');
    if(!fs.existsSync(path.join(__dirname,'bin','cloudflared.exe')))fail('runtime');
   }
   const update=await application(input.application,input.action);
   Object.assign(result,update);
   if(update.state)return result;
   connect=!result.configured||input.action==='boot'||input.action==='start';
  }else if(input.action==='apply')fail('consent');
  else if(connect){
   if(result.codex!=='ok')fail('codex');
   if(!fs.existsSync(path.join(__dirname,'bin','cloudflared.exe')))fail('runtime');
   await enroll(input);
  }
  result.configured=exists('node.json');
  if(!result.configured)return {...result,state:'unconfigured'};
  const d=station.config(JSON.parse(fs.readFileSync(file('node.json'),'utf8').replace(/^\uFEFF/,'')));
  if(d.role!=='node'||d.access)fail('legacy');
  const host=domain(d.host);
  let local=await probe(host,true);
  if(!local&&result.codex==='ok'&&(connect||input.action==='start'||(input.action==='boot'&&d.phoneManaged===true))){
   if(!exists('tunnel.token')&&d.phoneManaged)fail('incomplete');
   return {...result,launch:true};
  }
  if(input.action==='wait'){
   for(let i=0;i<20&&!local;i++){await delay(350);local=await probe(host,true)}
  }
  if(!local)fail('local');
  result.state='local';
  // The connector starts after the listener. Allow time for its first connection.
  let ready=await publicReady(host);
  if(!ready&&input.action==='wait'){await delay(1800);ready=await publicReady(host)}
  if(!ready)return result;
  const url='https://'+host+'/';
  const db=new (require('node:sqlite').DatabaseSync)(file('node.sqlite'),{readOnly:true});
  try{
   const row=db.prepare('SELECT user IS NULL AS first,until FROM realm WHERE scope=?').get('node-'+d.nodeId);
   if(!row)fail('identity');
   result.first=!!row.first;result.codeExpires=row.until||0;result.nodeId=d.nodeId;
  }finally{db.close()}
  if(input.action==='invite'&&result.first){
   const auth=station.open(d);
   try{result.code=auth.invite();result.codeExpires=auth.db.prepare("SELECT until FROM realm WHERE id=1").get().until}finally{auth.db.close()}
  }
  return {...result,state:'ready',url,qr:qr(url)};
 }catch(e){
  const error=e.reason||(input.application?'interrupted':'failed');
  return {...result,configured:exists('node.json'),error,discard:input.action==='apply'&&['domain','prefix','existing','codex','runtime'].includes(error)};
 }
}
module.exports={domain,publicLookup,remoteAgent,enroll,application,qr,probe,run};
if(require.main===module){
 process.umask(0o077);
 if(process.stdin.isTTY||process.stdout.isTTY)process.exit(2);
 (async()=>{
  let payload='';
  process.stdin.setEncoding('utf8');
  for await(const chunk of process.stdin){payload+=chunk;if(payload.length>8192)throw Error('input')}
  const result=await run(JSON.parse(payload));
  process.stdout.write(JSON.stringify(result));
 })().catch(()=>{process.exitCode=1});
}
