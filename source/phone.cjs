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
// A successful TLS handshake is not evidence that an edge will answer HTTP.
// Race complete safe reads; never duplicate a mutation. Re-use the fast address
// for the next single write only after fresh public-DNS validation.
const preferred=new Map();
function publicAddresses(host,signal){
 return new Promise((resolve,reject)=>{
  const abort=()=>reject(Error('DNS timeout'));
  if(signal.aborted)return abort();
  signal.addEventListener('abort',abort,{once:true});
  dns.lookup(host,{all:true,family:4},(err,records)=>{
   signal.removeEventListener('abort',abort);
   if(signal.aborted)return abort();
   if(err||!records.length||records.some(r=>require('node:net').isIP(r.address)!==4||denied.check(r.address)))return reject(Error('No public address'));
   resolve([...new Set(records.map(r=>r.address))].slice(0,4));
  });
 });
}
function raceRead(addresses,send,acceptable){
 return new Promise((resolve,reject)=>{
  const controllers=addresses.map(()=>new AbortController());
  let remaining=addresses.length,settled=false,fallback,lastError;
  function finish(i,result){settled=true;controllers.forEach((c,j)=>{if(j!==i)c.abort()});resolve(result)}
  function done(){if(!--remaining&&!settled){if(fallback)finish(-1,fallback);else{settled=true;reject(lastError||Error('No HTTP response'))}}}
  addresses.forEach((address,i)=>Promise.resolve().then(()=>send(address,controllers[i].signal)).then(response=>{
   if(settled)return;
   const result={address,response};
   if(acceptable(response))finish(i,result);else if(!fallback)fallback=result;
   done();
  },error=>{if(!settled){lastError=error;done()}}));
 });
}
// Honor an explicitly configured local HTTP proxy. CONNECT targets a validated
// public IP, while TLS still authenticates the original domain. No credentials,
// HTTP redirects, private destinations or automatic proxy discovery are accepted.
function loopbackProxy(value){
 const parts=String(value||'').trim().split(';');
 const https=parts.find(p=>/^https=/i.test(p));
 const candidate=https?https.slice(6):parts.length===1&&!parts[0].includes('=')?parts[0]:'';
 const match=candidate.match(/^(?:http:\/\/)?(?:127\.0\.0\.1|localhost):(\d{1,5})\/?$/i);
 const port=match?Number(match[1]):0;
 return port>0&&port<=65535?port:0;
}
let cachedProxy;
function systemProxyPort(){
 if(cachedProxy!==undefined)return cachedProxy;
 cachedProxy=loopbackProxy(process.env.HTTPS_PROXY||process.env.https_proxy);
 if(cachedProxy||process.platform!=='win32')return cachedProxy;
 try{
  const reg=path.join(process.env.SystemRoot||'C:\\Windows','System32','reg.exe');
  const key='HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
  const read=name=>spawnSync(reg,['query',key,'/v',name],{encoding:'utf8',windowsHide:true,timeout:1000,maxBuffer:4096}).stdout||'';
  if(/ProxyEnable\s+REG_DWORD\s+0x1\s*$/mi.test(read('ProxyEnable'))){const m=read('ProxyServer').match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i);cachedProxy=loopbackProxy(m&&m[1])}
 }catch{}
 return cachedProxy;
}
function proxyAgent(host,address,port,signal){
 const agent=new https.Agent({keepAlive:false});
 agent.createConnection=(_options,callback)=>{
  let done=false;
  const finish=(error,socket)=>{if(done){if(socket)socket.destroy();return}done=true;callback(error,socket)};
  const req=http.request({hostname:'127.0.0.1',port,method:'CONNECT',path:address+':443',headers:{Host:address+':443'},agent:false,signal});
  req.on('error',error=>finish(error));
  req.on('connect',(response,socket,head)=>{
   if(response.statusCode!==200||signal.aborted){socket.destroy();finish(Error('Proxy CONNECT failed'));return}
   if(head.length)socket.unshift(head);
   const tls=require('node:tls');
   const secure=tls.connect({socket,servername:host,rejectUnauthorized:true,checkServerIdentity:(_name,cert)=>tls.checkServerIdentity(host,cert),ALPNProtocols:['http/1.1']});
   const cancel=()=>secure.destroy(Error('Proxy TLS cancelled'));
   signal.addEventListener('abort',cancel,{once:true});
   secure.setTimeout(8500,()=>secure.destroy(Error('Proxy TLS timeout')));
   secure.once('error',e=>{signal.removeEventListener('abort',cancel);finish(e)});
   secure.once('secureConnect',()=>{signal.removeEventListener('abort',cancel);secure.setTimeout(0);finish(null,secure)});
  });
  req.end();
 };
 return agent;
}
function requestOnce(host,route,{local,body,challenge,signal,address,proxyPort}){
 const headers={Host:host};
 if(local)headers['X-Forwarded-Proto']='https';
 if(challenge)headers['X-Pocket-Probe']=challenge;
 if(body)headers['Content-Type']='application/json';
 return new Promise((resolve,reject)=>{
  const opts=local?{hostname:'127.0.0.1',port:38765}:address?{hostname:address,servername:host,family:4,rejectUnauthorized:true,checkServerIdentity:(_name,cert)=>require('node:tls').checkServerIdentity(host,cert)}:{hostname:host,servername:host,lookup:publicLookup,family:4,rejectUnauthorized:true};
  const req=(local?http:https).request({...opts,path:route,method:body?'POST':'GET',headers,agent:local?false:proxyPort?proxyAgent(host,address,proxyPort,signal):address?false:remoteAgent(host),signal},res=>{
   let data='';
   res.setEncoding('utf8');
   res.on('error',reject);
   res.on('data',chunk=>{data+=chunk;if(data.length>16384)res.destroy(Error('Oversize response'))});
   res.on('end',()=>resolve({status:res.statusCode,proof:res.headers['x-pocket-proof'],data}));
  });
  req.on('error',reject);req.end(body&&JSON.stringify(body));
 });
}
async function request(host,route,{local=false,body,challenge,proxyPort=systemProxyPort()}={}){
 const safe=!body||route==='/request/status';
 const signal=AbortSignal.timeout(local?1200:safe?12000:30000);
 if(local)return requestOnce(host,route,{local,body,challenge,signal});
 if(safe){
  const addresses=await publicAddresses(host,signal);
  const expected=response=>route==='/api/node'?response.status===401&&typeof response.proof==='string':route==='/request/status'?[200,404,429].includes(response.status):response.status===200;
  const {address,response}=await raceRead(addresses,(address,cancel)=>requestOnce(host,route,{body,challenge,address,proxyPort,signal:AbortSignal.any([signal,cancel])}),expected);
  if(expected(response))preferred.set(host,{address,proxyPort});
  return response;
 }
 let previous=preferred.get(host);
 if(proxyPort&&(!previous||previous.proxyPort!==proxyPort)){await request(host,'/',{proxyPort});previous=preferred.get(host);if(!previous||previous.proxyPort!==proxyPort)throw Error('Proxy route unconfirmed');}
 const address=previous&&previous.proxyPort===proxyPort&&(await publicAddresses(host,signal)).includes(previous.address)?previous.address:undefined;
 if(proxyPort&&!address)throw Error('Proxy address changed');
 return requestOnce(host,route,{body,challenge,signal,address,proxyPort});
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
function fresh(resume=false){
 if(['node.json','node.sqlite'].some(exists)||!resume&&['channel.json','tunnel.token'].some(exists))fail('existing');
}
async function enroll(input,send=request){
 const address=domain(input.address);
 if(input.approved!==true)fail('consent');
 const resume=input.mode==='apply'&&input.resume===true;
 fresh(resume);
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
 // Only a receipt-bound, claimed request can adopt an interrupted credential write.
 // The administrator returns its original sealed credentials; compare every existing
 // component before writing anything, and never replace one or adopt an existing node.
 const parts=channel?[['channel.json',JSON.stringify(channel)],['tunnel.token',token]]:[['tunnel.token',token]];
 function matches(name,content){
  if(!exists(name))return false;
  const stat=fs.lstatSync(file(name)),bytes=Buffer.from(content);
  if(!resume||!stat.isFile()||stat.size!==bytes.length||!fs.readFileSync(file(name)).equals(bytes))fail('existing');
  return true;
 }
 for(const [name,content] of parts)matches(name,content);
 const created=[];
 function put(name,content){
  if(name!=='node.json'&&matches(name,content))return;
  const fd=fs.openSync(file(name),'wx',0o600);
  created.push(name);
  try{fs.writeFileSync(fd,content);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
 }
 try{
  for(const [name,content] of parts)put(name,content);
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
  const partial=exists('channel.json')||exists('tunnel.token');
  fresh(partial&&action!=='apply'&&action!=='cancel');
  const r=action==='apply'?await post('apply',{prefix,expected}):await post(action==='cancel'?'cancel':'status');
  // A partial local profile must not be discarded or re-issued on an unrelated or
  // expired receipt. Resume only while the matching administrator claim is available.
  if(partial&&r.state!=='claimed')fail('existing');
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
 try{const ack=await post('ack');return ack.state==='complete'?{discard:true}:{ackPending:true}}catch{return {ackPending:true}}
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
  const relay=require('./relay-station.cjs');
  if(input.action==='relay-enable'){
   // Verify existing approved node lease before enabling the additional path.
   try{await relay.getLease(home)}catch{fail('relay-authorization')}relay.enable(home);
  }else if(input.action==='relay-disable')relay.disable(home);
  const relayState=relay.status(home);
  result.relayEnabled=relayState.enabled;result.relayOnline=relayState.online;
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
  if(!ready&&!result.relayOnline)return result;
  const url='https://'+host+'/';
  const db=new (require('node:sqlite').DatabaseSync)(file('node.sqlite'),{readOnly:true});
  try{
   const row=db.prepare('SELECT user IS NULL AS first,until FROM realm WHERE scope=?').get('node-'+d.nodeId);
   if(!row)fail('identity');
   result.first=!!row.first;result.codeExpires=row.until||0;result.nodeId=d.nodeId;
  }finally{db.close()}
  const pairing=relayState.online&&(input.action==='relay-pair'||['invite','poll','status'].includes(input.action)&&input.mode==='relay');
  // Refreshing an already open pairing view is read-only, even after guide expiry.
  if(result.first&&(input.action==='invite'||input.action==='relay-pair'&&pairing&&result.codeExpires<=Date.now())){
   const auth=station.open(d);
   try{result.code=auth.invite(input.action==='relay-pair')||undefined;result.codeExpires=auth.db.prepare("SELECT until FROM realm WHERE id=1").get().until}finally{auth.db.close()}
  }
  // A pairing link is returned only after local node proof and identity have been verified.
  if(pairing){result.relayUrl=relayState.url;result.relayQr=qr(relayState.url);}
  return ready?{...result,state:'ready',url,qr:qr(url)}:result;
 }catch(e){
  const error=e.reason||(input.application?'interrupted':'failed');
  return {...result,configured:exists('node.json'),error,discard:input.action==='apply'&&['domain','prefix','existing','codex','runtime'].includes(error)};
 }
}
module.exports={domain,publicLookup,remoteAgent,raceRead,loopbackProxy,proxyAgent,request,enroll,application,qr,probe,run};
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
