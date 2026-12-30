'use strict';
const crypto=require('node:crypto');
const TEAM=process.env.POCKET_TEAM||'';
const AUD=process.env.POCKET_AUD||'';
const HOST=process.env.POCKET_HOST||'';
const ORIGIN=HOST?'https://'+HOST:'';
// The existing Access app is the only permitted identity origin. Configure your own audience/email locally.
function makeVerifier({issuer=TEAM,audience=AUD,email,fetchKeys=async()=>{const r=await fetch(issuer+'/cdn-cgi/access/certs',{signal:AbortSignal.timeout(10000),redirect:'error'});if(!r.ok)throw Error('Access key retrieval failed');return (await r.json()).keys}}={}){
 let keys=[],until=0;
 return async function verify(raw){
  if(!issuer||!audience||!email||typeof raw!=='string'||raw.length>16000) return false;
  try{const parts=raw.split('.');if(parts.length!==3)return false;
   const header=JSON.parse(Buffer.from(parts[0],'base64url')),claim=JSON.parse(Buffer.from(parts[1],'base64url'));
   const now=Math.floor(Date.now()/1000);
   if(header.alg!=='RS256'||typeof header.kid!=='string'||claim.iss!==issuer||(claim.type!==undefined&&claim.type!=='app')||!Array.isArray(claim.aud)||!claim.aud.includes(audience)||typeof claim.email!=='string'||claim.email.toLowerCase()!==email.toLowerCase()||!Number.isFinite(claim.exp)||claim.exp<=now||claim.nbf>now+10||claim.iat>now+10)return false;
   let key=keys.find(k=>k.kid===header.kid);
   if(Date.now()>until||!key){keys=await fetchKeys();until=Date.now()+300000;key=keys.find(k=>k.kid===header.kid)}
   if(!key||key.kty!=='RSA')return false;
   return crypto.verify('RSA-SHA256',Buffer.from(parts[0]+'.'+parts[1]),crypto.createPublicKey({key,format:'jwk'}),Buffer.from(parts[2],'base64url'));
  }catch{return false}
 }
}
module.exports={makeVerifier,HOST,ORIGIN,AUD,TEAM};
