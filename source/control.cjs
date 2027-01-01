'use strict';
const fs=require('node:fs'),path=require('node:path');
const {secret,digest,fail}=require('./auth.cjs');
const {normalizeHost,versionPattern}=require('./release.cjs');
const {UUID}=require('./config.cjs');
function cloud(home){
 const {account,zone,domain,key}=JSON.parse(fs.readFileSync(path.join(home,'cloud.json'),'utf8'));
 if(![account,zone].every(x=>/^[a-f0-9]{32}$/.test(x)))fail(400,'管理配置无效');
 async function api(url,method='GET',data){
  const r=await fetch('https://api.cloudflare.com/client/v4'+url,{method,redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(data)});
  if(!r.ok)fail(502,'Cloudflare 操作失败，请核对路由');
  const v=await r.json();
  if(!v.success)fail(502,'Cloudflare 未确认');
  return v.result;
 }
 const base='/accounts/'+account+'/cfd_tunnel',dns='/zones/'+zone+'/dns_records';
 return {
  async create(host,record){
   if(host.split('.').slice(1).join('.')!==normalizeHost(domain)||(await api(dns+'?name='+host)).length)fail(409,'域名不在授权范围或已使用');
   const {id}=await api(base,'POST',{name:'pocket-'+crypto.randomUUID(),config_src:'cloudflare'});
   if(!UUID.test(id))fail(502);
   record(id);
   await api(base+'/'+id+'/configurations','PUT',{config:{ingress:[{hostname:host,service:'http://127.0.0.1:38765'},{service:'http_status:404'}]}});
   await api(dns,'POST',{name:host,type:'CNAME',content:id+'.cfargotunnel.com',proxied:true});
  },
  token:id=>api(base+'/'+id+'/token'),
  revoke:id=>api(base+'/'+id+'/configurations','PUT',{config:{ingress:[{service:'http_status:404'}]}})
 };
}
const requestRoutes=new Set(['apply','status','collect','resume','ack','cancel'].map(x=>'/request/'+x));
function control(db,home,provider=()=>cloud(home),adminHost,settings=()=>JSON.parse(fs.readFileSync(path.join(home,'cloud.json'),'utf8'))){
 db.exec('CREATE TABLE IF NOT EXISTS nodes(host TEXT PRIMARY KEY,alias TEXT,tunnel TEXT,state TEXT,hash TEXT,expires INTEGER,feed TEXT); CREATE TABLE IF NOT EXISTS audit(at INTEGER,action TEXT,ok INTEGER)');
 const log=db.prepare('INSERT INTO audit VALUES(?,?,?)');
 const requests=require('./applications.cjs').applications(db,settings,adminHost);
 const releases=path.join(home,'verified.json');
 function builds(){
  if(!fs.existsSync(releases))return [];
  return JSON.parse(fs.readFileSync(releases,'utf8')).map(({version,sha256,notes,platform,rollback})=>{
   if(!versionPattern.test(version)||!['win32','linux'].includes(platform)||!/^[a-f0-9]{64}$/.test(sha256))fail(400,'发行清单无效');
   return {version,sha256,notes,platform,rollback};
  });
 }
 let busy=false;
 async function action(route,d){
  if(route==='/relay/lease')return require('./relay-auth.cjs').issue(db,home,d.feed);
  if(route==='/channel'){
   if(typeof d.feed!=='string'||!db.prepare("SELECT 1 FROM nodes WHERE state='claimed' AND feed=?").get(digest(d.feed)))fail();
   if(!['linux','win32'].includes(d.platform))fail(400);
   const p=path.join(home,d.platform+'.json');
   return fs.existsSync(p)?JSON.parse(fs.readFileSync(p,'utf8')):{};
  }
  if(route==='/claim'){
   requests.expire();
   if(typeof d.code!=='string'||d.code.length!==43)fail();
   const n=db.prepare("SELECT host,tunnel FROM nodes WHERE hash=? AND state='issued' AND expires>?").get(digest(d.code),Date.now());
   if(!n)fail();
   const id=requests.confirm(n.host,d.receipt);
   const token=await provider().token(n.tunnel);
   const result={host:n.host,token,feed:secret()};
   db.exec('BEGIN IMMEDIATE');
   try{
    if(!db.prepare("UPDATE nodes SET state='claimed',hash=NULL,feed=? WHERE host=? AND state='issued' AND expires>? AND hash=?").run(digest(result.feed),n.host,Date.now(),digest(d.code)).changes)fail();
    requests.committed(id,d.receipt,result);
    db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e}
   return result;
  }
  if(route.startsWith('/admin/requests/'))return requests.decide(d.id,route==='/admin/requests/approve',provider);
  if(route==='/admin/approve'){
   const b=builds().find(x=>x.sha256===d.sha256);
   if(!b)fail(404);
   const name='Pocket-'+b.version+'-'+b.platform+(b.platform==='linux'?'.tar.gz':'.zip');
   if(digest(fs.readFileSync(path.join(home,name)))!==b.sha256)fail(409,'发行包校验失败');
   const file=path.join(home,b.platform+'.json');
   fs.writeFileSync(file+'.tmp',JSON.stringify(b));fs.renameSync(file+'.tmp',file);
   return {};
  }
  let host;
  try{host=normalizeHost(d.host)}catch{fail(400,'无效主机名')}
  const n=db.prepare('SELECT * FROM nodes WHERE host=?').get(host);
  requests.expire();
  if(route==='/admin/revoke'){
   if(!n||n.state==='revoked'||d.confirm!==host)fail(409);
   if(n.tunnel)await provider().revoke(n.tunnel);
   db.prepare("UPDATE nodes SET state='revoked',hash=NULL WHERE host=?").run(host);
   requests.invalidate(host);
   return {};
  }
  if(n){
   if(n.state!=='issued'||n.alias!==d.alias)fail(409,'节点不可重新发放');
  }else{
   if(requests.byHost(host)||host===adminHost)fail(409,'前缀不可用');
   if(typeof d.alias!=='string'||!d.alias.trim()||d.alias.length>48)fail(400,'请填写别名');
   const cf=provider();
   await cf.create(host,id=>db.prepare("INSERT INTO nodes(host,alias,tunnel,state) VALUES(?,?,?,'pending')").run(host,d.alias,id));
  }
  const code=secret();
  requests.invalidate(host);
  db.prepare("UPDATE nodes SET state='issued',hash=?,expires=? WHERE host=?").run(digest(code),Date.now()+3600000,host);
  return {code};
 }
 return async(method,route,d)=>{
  if(method==='GET'&&route==='/admin')return {version:require('./package.json').version,requests:requests.list(),nodes:db.prepare('SELECT host,alias,state,expires FROM nodes').all(),builds:builds(),audit:db.prepare('SELECT * FROM audit ORDER BY rowid DESC LIMIT 30').all()};
  if(method!=='POST'||!d||typeof d!=='object')fail(404);
  if(requestRoutes.has(route)){
   if(busy&&route!=='/request/status')fail(429,'管理操作执行中');
   return requests.client(route,d);
  }
  if(!['/channel','/relay/lease','/claim','/admin/invite','/admin/revoke','/admin/approve','/admin/requests/approve','/admin/requests/reject'].includes(route))fail(404);
  if(busy)fail(429,'管理操作执行中');
  busy=true;let ok=0;
  try{const result=await action(route,d);ok=1;return result}
  finally{busy=false;if(route!=='/channel'&&(route!=='/claim'||ok))log.run(Date.now(),route,ok)}
 };
}
module.exports={control,requestRoutes};
