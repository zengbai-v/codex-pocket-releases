'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {digest,fail}=require('./auth.cjs');
function httpsOrigin(value){
 const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash )throw Error('HTTPS origin required');
 return u.origin;
}
function settings(file){
 const d=JSON.parse(fs.readFileSync(file,'utf8')),relay=httpsOrigin(d.relay),frontend=httpsOrigin(d.frontend);
 if(relay===frontend||!/^[a-f0-9]{64}$/i.test(d.secret||''))throw Error('Invalid distinct relay/frontend or signing key');
 return {relay,frontend,secret:d.secret};
}
function lease(secret,route,expiry){
 const text=Buffer.from(JSON.stringify({v:1,route,exp:expiry})).toString('base64url');
 const mac=crypto.createHmac('sha256',Buffer.from(secret,'hex')).update('pocket-relay:lease:'+text).digest('base64url');
 return text+'.'+mac;
}
function issue(db,home,feed){
 if(typeof feed!=='string'||feed.length!==43)fail();
 const n=db.prepare("SELECT host FROM nodes WHERE state='claimed' AND feed=?").get(digest(feed));
 if(!n)fail();
 let d;try{d=settings(path.join(home,'relay-admin.json'))}catch{fail(503,'Relay not configured')}
 const route=digest('pocket-relay:'+feed),expires=Date.now()+600000;
 return {route,expires,relay:d.relay,frontend:d.frontend,token:lease(d.secret,route,expires)};
}
module.exports={httpsOrigin,settings,issue,lease};
