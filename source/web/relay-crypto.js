(function(){
/* Pocket Relay v1: browser and desktop share only these standard crypto primitives. */
const subtle=crypto.subtle, enc=new TextEncoder(), dec=new TextDecoder();
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function b64(bytes){
 const parts=[];for(let i=0;i<bytes.length;i+=32768)parts.push(String.fromCharCode(...bytes.subarray(i,i+32768)));
 return btoa(parts.join('')).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}
function un64(s,max=20*1024*1024){
 if(typeof s!=='string'||s.length>Math.ceil(max*4/3)||!/^[A-Za-z0-9_-]*$/.test(s))throw Error('Invalid encoding');
 const b=atob(s.replaceAll('-','+').replaceAll('_','/'));return Uint8Array.from(b,x=>x.charCodeAt(0));
}
const secret=()=>b64(crypto.getRandomValues(new Uint8Array(32)));
const pack=x=>enc.encode(JSON.stringify(x));
const hmac=async key=>subtle.importKey('raw',un64(key,32),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const signed=async(key,v)=>b64(new Uint8Array(await subtle.sign('HMAC',await hmac(key),pack(v))));
const verified=async(key,tag,v)=>subtle.verify('HMAC',await hmac(key),un64(tag,32),pack(v));
const keys=()=>subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveBits']);
const pub=async k=>b64(new Uint8Array(await subtle.exportKey('raw',k.publicKey)));
const validHello=h=>h&&UUID.test(h.sid)&&UUID.test(h.client)&&Number.isSafeInteger(h.ts)&&Math.abs(Date.now()-h.ts)<90000&&typeof h.public==='string';
const helloText=h=>['pocket-relay-v1','hello',h.sid,h.client,h.ts,h.public];
const replyText=(h,p)=>['pocket-relay-v1','reply',...helloText(h).slice(2),p];
async function derive(key,pair,peer,transcript){
 const other=await subtle.importKey('raw',un64(peer,65),{name:'ECDH',namedCurve:'P-256'},false,[]);
 const shared=await subtle.deriveBits({name:'ECDH',public:other},pair.privateKey,256);
 const root=await subtle.importKey('raw',shared,'HKDF',false,['deriveKey']);
 const salt=un64(await signed(key,transcript),32);
 const make=direction=>subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt,info:enc.encode('Pocket relay v1 '+direction)},root,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 return {c2d:await make('c2d'),d2c:await make('d2c')};
}
async function clientHello(key,client){
 if(un64(key,32).length!==32||!UUID.test(client))throw Error('Bad pairing');
 const pair=await keys(),h={type:'hello',sid:crypto.randomUUID(),client,ts:Date.now(),public:await pub(pair)};
 h.mac=await signed(key,helloText(h));return {pair,h};
}
async function desktopHello(key,h){
 if(!validHello(h)||!await verified(key,h.mac,helloText(h)))throw Error('Bad hello');
 const pair=await keys(),p=await pub(pair),reply={type:'hello_reply',sid:h.sid,public:p,mac:await signed(key,replyText(h,p))};
 return {reply,keys:await derive(key,pair,h.public,replyText(h,p))};
}
async function clientFinish(key,hello,reply){
 if(!reply||reply.type!=='hello_reply'||reply.sid!==hello.h.sid||!await verified(key,reply.mac,replyText(hello.h,reply.public)))throw Error('Bad relay handshake');
 return derive(key,hello.pair,reply.public,replyText(hello.h,reply.public));
}
function parameters(sid,seq,direction){
 if(!UUID.test(sid)||!Number.isSafeInteger(seq)||seq<1||seq>1000000||!['c2d','d2c'].includes(direction))throw Error('Bad sequence');
 const iv=new Uint8Array(12);new DataView(iv.buffer).setBigUint64(4,BigInt(seq));
 return {name:'AES-GCM',iv,additionalData:pack(['pocket-relay-v1',sid,seq,direction]),tagLength:128};
}
async function seal(key,sid,seq,direction,data){
 return {type:'sealed',sid,seq,box:b64(new Uint8Array(await subtle.encrypt(parameters(sid,seq,direction),key,pack(data))))};
}
async function open(key,frame,direction){
 if(!frame||frame.type!=='sealed')throw Error('Invalid envelope');
 return JSON.parse(dec.decode(await subtle.decrypt(parameters(frame.sid,frame.seq,direction),key,un64(frame.box))));
}

const api={UUID,b64,un64,secret,clientHello,desktopHello,clientFinish,seal,open};if(typeof module!=='undefined')module.exports=api;else globalThis.PocketRelayCrypto=api;
})();
