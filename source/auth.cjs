'use strict';
const {DatabaseSync}=require('node:sqlite');
const crypto=require('node:crypto');
const argon=require('@node-rs/argon2');
const secret=()=>crypto.randomBytes(32).toString('base64url');
const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
const cost={algorithm:2,memoryCost:19456,timeCost:2,parallelism:1};
const hour=3600000;
function fail(status=401,message='凭据无效或已过期'){throw Object.assign(Error(message),{status})}
function identity(file,scope,ttl=7*24*hour){
 const db=new DatabaseSync(file);
 db.exec('CREATE TABLE IF NOT EXISTS realm(id INTEGER PRIMARY KEY CHECK(id=1),scope TEXT,user TEXT,password TEXT,invite TEXT,until INTEGER,recovery TEXT,attempts INTEGER DEFAULT 0,since INTEGER DEFAULT 0); CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, token TEXT UNIQUE, created INTEGER, expires INTEGER)');
 db.prepare('INSERT OR IGNORE INTO realm(id,scope) VALUES(1,?)').run(scope);
 const read=()=>db.prepare('SELECT * FROM realm').get();
 if(read().scope!==scope)throw Error('Wrong identity database');
 const cookie='__Host-pocket-'+scope;
 const session=req=>{
  const raw=req.headers.cookie?.split(/;\s*/).find(v=>v.startsWith(cookie+'='))?.slice(cookie.length+1);
  return raw&&db.prepare('SELECT id FROM sessions WHERE token=? AND expires>?').get(digest(raw),Date.now());
 };
 function invite(onlyIfExpired=false){
  const code=crypto.randomInt(100000000).toString().padStart(8,'0'),hash=argon.hashSync(code,cost),now=Date.now();
  const written=onlyIfExpired
   ?db.prepare('UPDATE realm SET invite=?,until=? WHERE user IS NULL AND (invite IS NULL OR until IS NULL OR until<=?)').run(hash,now+10*60000,now)
   :db.prepare('UPDATE realm SET invite=?,until=? WHERE user IS NULL').run(hash,now+10*60000);
  if(!written.changes){if(onlyIfExpired&&read().user===null)return null;fail(409,'已完成注册')}
  return code;
 }
 let busy=false;
 async function handle(req,res,route,d){
  const current=session(req), now=Date.now();
  if(route==='sessions'&&req.method==='GET'&&current)return db.prepare('SELECT id,created,expires,id=? AS current FROM sessions WHERE expires>?').all(current.id,now);
  if(req.method!=='POST'||!d||typeof d!=='object')fail(400);
  if(['logout','revoke','change'].includes(route)&&!current)fail();
  if(route==='logout'||route==='revoke'){
   db.prepare('DELETE FROM sessions WHERE id=?').run(route==='logout'?current.id:String(d.id));
   if(!session(req))res.setHeader('Set-Cookie',cookie+'=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0');
   return {};
  }
  if(!['login','register','recover','change'].includes(route))fail(404);
  if(busy)fail(429,'请稍后再试');
  const a=read();
  if(now-a.since>=60000)db.prepare('UPDATE realm SET attempts=1,since=?').run(now);
  else if(a.attempts>=6)fail(429,'尝试过多，请稍后再试');
  else db.exec('UPDATE realm SET attempts=attempts+1');
  busy=true;
  try{
   const {user,password,code}=d;
   if(typeof password!=='string'||password.length>512)fail();
   if(route==='register'){
    if(a.user||now>=a.until||typeof code!=='string')fail();
    const valid=a.invite.startsWith('$argon2id$')?await argon.verify(a.invite,code):digest(code)===a.invite;
    if(!valid)fail();
    if(typeof user!=='string'||!/^[\p{L}\p{N}_.-]{3,64}$/u.test(user))fail(400,'用户名需 3–64 个文字、数字或 _ . -');
   }else if(route==='recover'){
    if(typeof code!=='string'||digest(code)!==a.recovery)fail();
   }else if(!a.password||!await argon.verify(a.password,route==='change'?String(d.old||''):password)||(route==='login'&&user!==a.user))fail();
   let recovery,hash;
   if(route!=='login'){
    if([...password].length<8)fail(400,'密码至少需要 8 个字符');
    hash=await argon.hash(password,cost);
    recovery=crypto.randomBytes(16).toString('base64url');
   }
   const raw=secret();
   db.exec('BEGIN IMMEDIATE');
   try{
    const latest=read();
    if(latest.password!==a.password||route==='register'&&(Date.now()>=a.until||latest.invite!==a.invite)||route==='change'&&!session(req))fail();
    if(hash){
     db.prepare('UPDATE realm SET user=?,password=?,invite=NULL,until=NULL,recovery=?').run(a.user||user,hash,digest(recovery));
     db.exec('DELETE FROM sessions');
    }
    db.exec('UPDATE realm SET attempts=0');
    db.prepare('DELETE FROM sessions WHERE expires<=? OR id=?').run(now,current?.id||'');
    db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(crypto.randomUUID(),digest(raw),now,now+ttl);
    db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e}
   res.setHeader('Set-Cookie',cookie+'='+raw+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+Math.floor(ttl/1000));
   return {recovery};
  }finally{busy=false}
 }
 return {invite,handle,session,db};
}
module.exports={identity,secret,digest,fail};
