'use strict';
const crypto=require('node:crypto');
const {fail,digest}=require('./auth.cjs');
const {normalizeHost}=require('./release.cjs');
const reserved=new Set('admin pocket-admin api auth login account mail smtp imap pop ftp ssh www ns ns1 ns2 dns dev test localhost root cloud assets static status app codex pocket pocket-test pocket-win-test support wildcard'.split(' '));
const label=/^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/;
const hour=3600000;
const credential=r=>typeof r==='string'&&/^[A-Za-z0-9_-]{43}$/.test(r);
const invitation=(receipt,id)=>crypto.createHmac('sha256',receipt).update('pocket/request/'+id).digest('base64url');
// An interrupted claim can retrieve the same sealed reply until local commit. No second token call.
function delivery(receipt,id,value){
 const key=crypto.createHash('sha256').update('pocket/delivery/'+receipt).digest();
 if(typeof value==='string'){
  const data=Buffer.from(value,'base64');
  const cipher=crypto.createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
  cipher.setAAD(Buffer.from(id));cipher.setAuthTag(data.subarray(12,28));
  return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString());
 }
 const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
 cipher.setAAD(Buffer.from(id));
 const body=Buffer.concat([cipher.update(JSON.stringify(value)),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),body]).toString('base64');
}
function applications(db,settings,adminHost){
 db.exec("CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,receipt TEXT UNIQUE NOT NULL,alias TEXT,host TEXT,state TEXT,created INTEGER,expires INTEGER,commitment TEXT,sealed TEXT); CREATE UNIQUE INDEX IF NOT EXISTS single_application ON requests(host) WHERE state IN ('pending','creating','approved','delivered','review','claimed')");
 db.exec("UPDATE requests SET state='review' WHERE state='creating'");
 const node=host=>db.prepare('SELECT 1 FROM nodes WHERE host=?').get(host);
 const byHost=host=>db.prepare("SELECT * FROM requests WHERE host=? AND state IN ('pending','creating','approved','delivered','review','claimed')").get(host);
 function expire(){
  const now=Date.now();
  db.prepare("UPDATE requests SET state=CASE WHEN state='claimed' THEN 'complete' ELSE 'expired' END,sealed=NULL,commitment=NULL WHERE expires<=? AND state IN ('pending','approved','delivered','claimed')").run(now);
  db.prepare("DELETE FROM requests WHERE state IN ('expired','cancelled','rejected','complete','revoked','conflict') AND expires<?").run(now-24*hour);
 }
 function address(prefix){
  const {domain,reservedPrefixes=[]}=settings();
  if(typeof prefix!=='string'||!label.test(prefix)||prefix.startsWith('xn--')||reserved.has(prefix)||reservedPrefixes.includes(prefix))fail(400,'前缀不可用');
  const host=normalizeHost(prefix+'.'+normalizeHost(domain));
  if(host===adminHost)fail(400,'前缀不可用');
  return host;
 }
 function state(r){return {state:r.state,host:r.host,expires:r.expires,...(r.state==='delivered'?{id:r.id}:{})}}
 function lookup(receipt){
  if(!credential(receipt))fail(404,'申请不可用');
  const row=db.prepare('SELECT * FROM requests WHERE receipt=?').get(digest(receipt));
  if(!row)fail(404,'申请不可用');
  return row;
 }
 function client(route,d){
  expire();
  if(!credential(d.receipt))fail(404,'申请不可用');
  if(route==='/request/apply'){
   const host=address(d.prefix);
   if(host!==d.expected)fail(400,'前缀或管理站不匹配');
   const hash=digest(d.receipt),prior=db.prepare('SELECT * FROM requests WHERE receipt=?').get(hash);
   if(prior){if(host!==prior.host)fail(409,'申请不可用');return state(prior)}
   if(node(host)||byHost(host))fail(409,'前缀不可用');
   const counts=db.prepare("SELECT count(*) total,sum(state='pending') pending FROM requests").get();
   if(counts.pending>=100||counts.total>=5000)fail(429,'申请已满，请稍后重试');
   const id=crypto.randomUUID(),now=Date.now();
   // Commit to a device-specific code. It becomes valid only after the administrator approves.
   db.prepare("INSERT INTO requests VALUES(?,?,?,?,'pending',?,?,?,NULL)").run(id,hash,d.prefix,host,now,now+24*hour,digest(invitation(d.receipt,id)));
   return {state:'pending',host,expires:now+24*hour};
  }
  const r=lookup(d.receipt);
  if(route==='/request/cancel'){
   if(r.state!=='pending')fail(409,'申请状态已更新');
   db.prepare("UPDATE requests SET state='cancelled',commitment=NULL WHERE id=?").run(r.id);
   return {state:'cancelled',host:r.host};
  }
  if(route==='/request/collect'){
   if(r.state!=='approved')fail(409,'申请状态已更新');
   db.prepare("UPDATE requests SET state='delivered' WHERE id=?").run(r.id);
   return {state:'delivered',host:r.host,code:invitation(d.receipt,r.id)};
  }
  if(route==='/request/resume'){
   if(r.state!=='claimed'||!r.sealed)fail(409,'申请状态已更新');
   return delivery(d.receipt,r.id,r.sealed);
  }
  if(route==='/request/ack'){
   if(r.state==='claimed')db.prepare("UPDATE requests SET state='complete',sealed=NULL WHERE id=?").run(r.id);
   else if(r.state!=='complete')fail(409,'申请状态已更新');
   return {state:'complete',host:r.host};
  }
  return state(r);
 }
 async function decide(id,approve,provider){
  if(typeof id!=='string')fail(400,'无效申请');
  expire();
  const r=db.prepare("SELECT * FROM requests WHERE id=? AND state='pending'").get(id);
  if(!r)fail(409,'申请已处理或已过期');
  const set=next=>db.prepare('UPDATE requests SET state=?,commitment=NULL WHERE id=?').run(next,id);
  if(!approve){set('rejected');return {}}
  if(address(r.alias)!==r.host||node(r.host)){set('conflict');fail(409,'前缀不可用')}
  if(!db.prepare("UPDATE requests SET state='creating' WHERE id=? AND state='pending'").run(id).changes)fail(409);
  try{
   await provider().create(r.host,tunnel=>db.prepare("INSERT INTO nodes(host,alias,tunnel,state) VALUES(?,?,?,'pending')").run(r.host,r.alias,tunnel));
  }catch(e){
   if(e.status===409&&!node(r.host)){set('conflict');fail(409,'前缀不可用')}
   set('review');fail(502,'创建未确认，请人工核对资源，禁止重复创建');
  }
  const until=Date.now()+10*60000;
  db.exec('BEGIN IMMEDIATE');
  try{
   if(!db.prepare("UPDATE nodes SET state='issued',hash=?,expires=? WHERE host=? AND state='pending'").run(r.commitment,until,r.host).changes)fail(409);
   db.prepare("UPDATE requests SET state='approved',expires=?,commitment=NULL WHERE id=?").run(until,id);
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');set('review');throw e}
  return {};
 }
 return {client,decide,byHost,expire,
  list(){
   expire();
   // History must never hide an unresolved application, including an older manual-review row.
   return db.prepare(`WITH listed AS (
    SELECT id,alias,host,state,created,expires,CASE
     WHEN state='pending' THEN 0 WHEN state='review' THEN 1
     WHEN state IN ('creating','approved','delivered','claimed') THEN 2 ELSE 3 END AS priority
    FROM requests
   ) SELECT id,alias,host,state,created,expires FROM listed
   WHERE priority<3 OR id IN (SELECT id FROM listed WHERE priority=3 ORDER BY created DESC,id DESC LIMIT 150)
   ORDER BY priority,created DESC,id DESC`).all()
  },
  confirm(host,receipt){
   const r=byHost(host);if(!r)return;
   if(!credential(receipt)||r.state!=='delivered'||digest(receipt)!==r.receipt)fail();
   return r.id;
  },
  committed(id,receipt,result){if(id)db.prepare("UPDATE requests SET state='claimed',expires=?,sealed=? WHERE id=?").run(Date.now()+600000,delivery(receipt,id,result),id)},
  invalidate(host){db.prepare("UPDATE requests SET state='revoked',sealed=NULL,commitment=NULL WHERE host=? AND state IN ('approved','delivered','claimed','review')").run(host)}
 };
}
module.exports={applications,invitation,label,reserved};
