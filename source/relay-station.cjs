'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const WebSocket=require('ws');
const R=require('./web/relay-crypto.js');
const {httpsOrigin}=require('./relay-auth.cjs'),{normalizeHost}=require('./release.cjs');
const MAX_BODY=7*1024*1024,MAX_WIRE=16*1024*1024,SESSION_TTL=24*3600000;
const validRoute=/^[a-f0-9]{64}$/;
const safePath=/^\/(?:api\/|auth\/)/;
const headerKeys=['content-type','x-pocket-filename','x-pocket-upload-id'];
function parseLocal(p){
 if(!p||!['GET','POST'].includes(p.method)||typeof p.path!=='string'||p.path.length>2048||p.path.includes('\\')||p.path.startsWith('//')||/[%](?:2f|5c|00|0d|0a)/i.test(p.path.split('?')[0]))throw Error('request denied');
 const u=new URL(p.path,'https://local.invalid');if(u.origin!=='https://local.invalid')throw Error('request denied');
 if(p.path.split('?')[0]!==u.pathname||!((p.method==='GET'&&['/','/multi-ai'].includes(u.pathname))||safePath.test(u.pathname)))throw Error('path denied');
 if(u.pathname.endsWith('/events'))throw Error('stream uses encrypted snapshots');
 const headers={};
 for(const k of headerKeys){const v=p.headers?.[k];if(v!==undefined){if(typeof v!=='string'||v.length>1024||/[\r\n]/.test(v))throw Error('header denied');headers[k]=v}}
 const body=p.method==='POST'?Buffer.from(R.un64(p.body||'',MAX_BODY)):undefined;
 if(body?.length>MAX_BODY)throw Error('payload too large');
 return {method:p.method,path:u.pathname+u.search,headers,body};
}
function requestLocal(host,port,p,cookie){
 const v=parseLocal(p),headers={...v.headers,Host:host,Origin:'https://'+host,'X-Forwarded-Proto':'https'};
 if(cookie)headers.Cookie=cookie;if(v.body)headers['Content-Length']=v.body.length;
 return new Promise((resolve,reject)=>{
  const req=http.request({hostname:'127.0.0.1',port,method:v.method,path:v.path,headers,agent:false,signal:AbortSignal.timeout(30000)},res=>{
   const chunks=[];let count=0;
   if(Number(res.headers['content-length']||0)>MAX_BODY){res.destroy();reject(Error('payload too large'));return}
   res.on('data',c=>{count+=c.length;if(count>MAX_BODY)res.destroy(Error('payload too large'));else chunks.push(c)});
   res.on('error',reject);res.on('end',()=>{
    const headers={};for(const k of ['content-type','content-disposition','retry-after','x-pocket-file-revision'])if(typeof res.headers[k]==='string')headers[k]=res.headers[k];
    const cookie=res.headers['set-cookie']?.find(c=>c.startsWith('__Host-pocket-node-'))?.split(';')[0];
    resolve({data:{status:res.statusCode,headers,body:R.b64(Buffer.concat(chunks))},cookie});
   })
  });req.on('error',reject);req.end(v.body);
 });
}
function createHandler({secret,host,port=38765,proxy=requestLocal,elapsed=()=>performance.now()}){
 if(R.un64(secret,32).length!==32)throw Error('bad pairing secret');
 host=normalizeHost(host);
 const sessions=new Map(),cookies=new Map(),handshakes=new Map();let helloOrder=0;
 function prune(now){for(const [id,s] of sessions)if(s.expires<=now)sessions.delete(id);for(const [id,s] of cookies)if(s.expires<=now)cookies.delete(id);for(const [id,t] of handshakes)if(t<=now)handshakes.delete(id)}
 return async envelope=>{
  if(typeof envelope!=='string'||envelope.length>MAX_WIRE)throw Error('oversize');
  const frame=JSON.parse(envelope);prune(elapsed());
  if(frame.type==='hello'){
   if(typeof frame.sid!=='string'||typeof frame.client!=='string'||handshakes.size>=128||handshakes.has(frame.sid)||sessions.has(frame.sid))throw Error('hello refused');
   const order=++helloOrder,hello=await R.desktopHello(secret,frame),now=elapsed();
   prune(now);
   if(Math.abs(Date.now()-frame.ts)>=90000||handshakes.has(frame.sid)||sessions.has(frame.sid)||handshakes.size>=128)throw Error('hello replay');
   // Only a successfully authenticated newer arrival can supersede earlier work.
   for(const s of sessions.values())if(s.client===frame.client&&s.order>order)throw Error('hello superseded');
   for(const [id,s] of sessions)if(s.client===frame.client)sessions.delete(id);
   if(sessions.size>=64)throw Error('session limit');
   handshakes.set(frame.sid,now+180000);sessions.set(frame.sid,{keys:hello.keys,client:frame.client,order,used:new Set(),expires:now+SESSION_TTL});
   return JSON.stringify(hello.reply);
  }
  const s=sessions.get(frame.sid);if(!s||!Number.isSafeInteger(frame.seq)||frame.seq<1||frame.seq>1000000||s.used.has(frame.seq)||s.used.size>=4096)throw Error('session refused');
  const p=await R.open(s.keys.c2d,frame,'c2d');
  prune(elapsed());
  // A newer authenticated hello or elapsed expiry during decryption must stop an unstarted request.
  if(sessions.get(frame.sid)!==s)throw Error('session superseded or expired');
  if(s.used.has(frame.seq)||s.used.size>=4096)throw Error('replay or session limit');s.used.add(frame.seq);
  let result;
  try{
   if(R.un64(p.resume,32).length!==32)throw Error('browser proof required');
   const cookieKey=crypto.createHash('sha256').update(s.client+':'+p.resume).digest('hex');
   const cookie=cookies.get(cookieKey)?.cookie;
   const r=await proxy(host,port,p,cookie);
   if(r.cookie!==undefined){if(r.cookie.endsWith('='))cookies.delete(cookieKey);else{if(cookies.size>=64&&!cookies.has(cookieKey))throw Error('session limit');cookies.set(cookieKey,{cookie:r.cookie,expires:elapsed()+SESSION_TTL})}}
   result=r.data;
  }catch(e){
   result={status:502,headers:{'content-type':'application/json'},body:R.b64(Buffer.from(JSON.stringify({error:e.message==='payload too large'?'Relay file limit. Use Tunnel for larger files.':'Relay operation unavailable; do not automatically retry submissions.'})))};
  }
  return JSON.stringify(await R.seal(s.keys.d2c,frame.sid,frame.seq,'d2c',result));
 };
}
function parseLease(d){
 if(!d||!validRoute.test(d.route)||!Number.isSafeInteger(d.expires)||d.expires<Date.now()+5000||d.expires>Date.now()+600000||typeof d.token!=='string'||d.token.length>1024)throw Error('bad registration lease');
 const relay=httpsOrigin(d.relay),frontend=httpsOrigin(d.frontend);if(relay===frontend)throw Error('relay must be separate from frontend');
 return {...d,relay,frontend};
}
async function getLease(home,request=fetch){
 const channel=JSON.parse(fs.readFileSync(path.join(home,'channel.json'),'utf8'));
 if(channel.legacy||typeof channel.feed!=='string'||channel.feed.length!==43)throw Error('managed station required');
 const r=await request('https://'+normalizeHost(channel.domain)+'/relay/lease',{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify({feed:channel.feed}),signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Object.assign(Error('Relay lease unavailable'),{status:r.status});return parseLease(await r.json());
}
function localConfig(home){
 const f=path.join(home,'relay-local.json');
 const d=JSON.parse(fs.readFileSync(f,'utf8'));if(R.un64(d.secret,32).length!==32)throw Error('invalid relay config');
 return d;
}
function enable(home){
 const f=path.join(home,'relay-local.json');
 if(fs.existsSync(f))return;
 fs.writeFileSync(f,JSON.stringify({secret:R.secret()}),{flag:'wx',mode:0o600});
}
function disable(home){try{fs.unlinkSync(path.join(home,'relay-local.json'))}catch(e){if(e.code!=='ENOENT')throw e}}
function pairing(lease,secret){return lease.frontend+'/connect.html#p='+Buffer.from(JSON.stringify({relay:lease.relay,route:lease.route,key:secret})).toString('base64url')}
function status(home,now=Date.now()){
 try{
  const c=localConfig(home),d=JSON.parse(fs.readFileSync(path.join(home,'relay-status.json'),'utf8'));
  if(d.state!=='online'||!Number.isSafeInteger(d.at)||d.at<0||d.at>now+5000||now-d.at>20000||
     !Number.isSafeInteger(d.expires)||d.expires<=now||d.expires<=d.at||d.expires>now+605000||
     typeof d.route!=='string'||!validRoute.test(d.route)||typeof d.relay!=='string'||typeof d.frontend!=='string'||
     d.fingerprint!==crypto.createHash('sha256').update(c.secret).digest('hex'))return {enabled:true,online:false};
  const relay=httpsOrigin(d.relay),frontend=httpsOrigin(d.frontend);
  if(relay===frontend)return {enabled:true,online:false};
  return {enabled:true,online:true,url:pairing({...d,relay,frontend},c.secret)};
 }catch{return {enabled:fs.existsSync(path.join(home,'relay-local.json')),online:false}}
}
function watch(home,host,{lease=getLease,makeSocket=(url,token)=>new WebSocket(url,{headers:{Authorization:'Bearer '+token},maxPayload:MAX_WIRE+4096,handshakeTimeout:10000}),port=38765,pollMs=5000,retryMs=8000,renewMs=60000,heartbeatMs=20000,heartbeatTimeoutMs=15000,wall=Date.now,elapsed=()=>performance.now()}={}){
 const file=path.join(home,'relay-status.json');let ws,pending,current,expires=0,deadline=0,handler,stopped=false,busy=false,lastAttempt=-Infinity,marker=null,lastStatus='',lastWrite=-Infinity,retryDelay=retryMs,pingAt=0,pongBy=0;
 const write=d=>{const key=JSON.stringify({...d,at:undefined});if(key===lastStatus&&elapsed()-lastWrite<10000)return;try{fs.writeFileSync(file+'.tmp',JSON.stringify(d),{mode:0o600});fs.renameSync(file+'.tmp',file);lastStatus=key;lastWrite=elapsed()}catch{}};
 // The wall expiry and the original elapsed lease bound must both remain valid.
 const online=()=>ws&&ws.readyState===WebSocket.OPEN&&wall()<expires&&elapsed()<deadline;
 const publish=()=>{if(online()){const at=wall();write({...current,state:'online',at,expires:Math.min(expires,Math.floor(at+deadline-elapsed())),fingerprint:crypto.createHash('sha256').update(marker).digest('hex')})}else write({state:'offline'})};
 function drop(){const old=ws;ws=null;expires=deadline=pingAt=pongBy=0;old?.terminate()}
 function close(){const next=pending;pending=null;drop();next?.terminate()}
 function backoff(){retryDelay=Math.min(Math.max(60000,retryMs),retryDelay*2)}
 async function tick(){
  if(stopped)return;let acquiring=false,activeMarker;
  try{
   let d;try{d=localConfig(home)}catch{close();marker=null;handler=null;write({state:'disabled'});return}
   if(marker!==d.secret){close();marker=d.secret;handler=createHandler({secret:d.secret,host,port});lastAttempt=-Infinity;retryDelay=retryMs}
   const now=elapsed();
   if(ws&&(wall()>=expires||now>=deadline||(pongBy&&now>=pongBy))){drop();lastAttempt=-Infinity}
   if(online()&&!pongBy&&now>=pingAt){
    try{pongBy=now+heartbeatTimeoutMs;pingAt=now+heartbeatMs;ws.ping()}catch{drop();lastAttempt=-Infinity}
   }
   publish();
   if(busy||pending||(online()&&wall()<expires-renewMs&&now<deadline-renewMs)||now-lastAttempt<retryDelay)return;
   // Only lease acquisition is single-flight; socket health must keep ticking during a slow renewal.
   busy=true;acquiring=true;activeMarker=marker;
   const attemptStarted=now;lastAttempt=attemptStarted;
   const dlease=await lease(home);if(stopped||activeMarker!==marker||activeMarker!==localConfig(home).secret)return;
   const duration=dlease.expires-wall();
   if(!Number.isFinite(duration)||duration<=0||duration>600000)throw Error('invalid lease duration');
   const nextDeadline=Math.min(attemptStarted+600000,elapsed()+duration);
   const url=dlease.relay.replace(/^https:/,'wss:')+'/v1/n/'+dlease.route+'/connect';
   const peer=makeSocket(url,dlease.token);pending=peer;
   const next={relay:dlease.relay,frontend:dlease.frontend,route:dlease.route,expires:dlease.expires};
   peer.on('error',()=>{});peer.on('pong',()=>{if(ws===peer)pongBy=0});
   peer.on('close',()=>{if(pending===peer){pending=null;backoff()}if(ws===peer){ws=null;expires=deadline=pingAt=pongBy=0;lastAttempt=-Infinity;publish()}});
   peer.on('message',async bytes=>{
    if(ws!==peer||!online()||bytes.length>MAX_WIRE+4096)return;
    try{if(localConfig(home).secret!==marker)return;const d=JSON.parse(bytes.toString());if(!R.UUID.test(d.id)||typeof d.envelope!=='string')return;const answer=await handler(d.envelope);if(ws===peer&&online()&&localConfig(home).secret===marker)peer.send(JSON.stringify({id:d.id,envelope:answer}))}catch{}
   });
   peer.on('open',()=>{
    if(stopped||pending!==peer||wall()>=next.expires||elapsed()>=nextDeadline){if(pending===peer)pending=null;peer.terminate();return}
    try{if(localConfig(home).secret!==activeMarker)throw Error()}catch{pending=null;peer.terminate();return}
    const old=ws;pending=null;ws=peer;current=next;expires=next.expires;deadline=nextDeadline;retryDelay=retryMs;pingAt=elapsed()+heartbeatMs;pongBy=0;old?.terminate();publish();
   });
  }catch(e){
   if(stopped||(acquiring&&activeMarker!==marker))return;
   // Explicit revocation is fail-closed. A transient admin failure must not
   // kill an existing, still-valid lease; never extend its signed expiry.
   if([401,403,404].includes(e.status)||!online())close();
   backoff();publish();
  }finally{if(acquiring)busy=false}
 }
 tick();const timer=setInterval(tick,pollMs);timer.unref();return ()=>{stopped=true;clearInterval(timer);close();write({state:'offline'})}
}
module.exports={createHandler,parseLocal,requestLocal,parseLease,getLease,enable,disable,status,watch,pairing};
