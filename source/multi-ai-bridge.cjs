'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net');
const METHODS=new Set(['status','operation','directory','history','send','cancel','create_group','runs','tasks','artifacts','artifact_chunk','start','approve','cancel_run']);
const MUTATIONS=new Set(['send','cancel','create_group','start','approve','cancel_run']);
const ERRORS=new Set(['bridge_unauthorized','bridge_operation_failed','bridge_bad_request','bridge_response_too_large','database_unavailable','invalid_input','invalid_id','not_found','request_conflict','request_uncertain','conversation_busy','model_or_configuration_unavailable','plan_not_available','artifact_unavailable','method_not_allowed']);
function descriptorPath(){
 const base=process.platform==='win32'?process.env.APPDATA:process.platform==='darwin'?path.join(os.homedir(),'Library','Application Support'):process.env.XDG_DATA_HOME||path.join(os.homedir(),'.local','share');
 if(!base)throw Error('bridge_unavailable');
 return path.join(base,'com.local.multiai','pocket-bridge.json');
}
function config(file){
 const stat=fs.lstatSync(file);if(stat.isSymbolicLink()||!stat.isFile()||stat.size>1024)throw Error('bridge_unavailable');
 const d=JSON.parse(fs.readFileSync(file,'utf8'));
 if(d.version!==1||d.port!==38767||typeof d.token!=='string'||!/^[a-f0-9]{64}$/.test(d.token))throw Error('bridge_unavailable');
 return d.token;
}
async function call(method,params={},file){
 if(!METHODS.has(method)||!params||typeof params!=='object'||Array.isArray(params))throw Error('invalid_input');
 let token;try{token=config(file||descriptorPath())}catch{throw Error('bridge_unavailable')}
 const request=Buffer.from(JSON.stringify({token,method,params})+'\n');
 if(request.length>65536)throw Error('invalid_input');
 return new Promise((resolve,reject)=>{
  let done=false,sent=false,length=0,parts=[];
  const transportError=()=>Error(sent&&MUTATIONS.has(method)?'request_uncertain':'bridge_unavailable');
  const socket=net.createConnection({host:'127.0.0.1',port:38767,family:4});
  const timer=setTimeout(()=>finish(transportError()),8000);
  function finish(err,value){if(done)return;done=true;clearTimeout(timer);socket.destroy();err?reject(err):resolve(value)}
  socket.once('connect',()=>{if(done)return;try{socket.write(request);sent=true}catch{finish(Error('bridge_unavailable'))}});
  socket.on('data',chunk=>{
   length+=chunk.length;if(length>2*1024*1024+1)return finish(transportError());
   parts.push(chunk);if(!chunk.includes(10))return;
   try{const line=Buffer.concat(parts);if(line.indexOf(10)!==line.length-1)throw Error();
    const result=JSON.parse(line.toString('utf8'));
    if(result?.ok===true&&Object.hasOwn(result,'data'))return finish(null,result.data);
    if(result?.ok===false&&ERRORS.has(result.error))return finish(result.error==='bridge_response_too_large'&&MUTATIONS.has(method)?Error('request_uncertain'):Error(result.error));
   }catch{}finish(transportError());
  });
  socket.once('error',()=>finish(transportError()));
  socket.once('end',()=>finish(transportError()));
  socket.once('close',()=>finish(transportError()));
 });
}
async function available(){try{return await call('status')}catch{return {available:false}}}
module.exports={call,available,METHODS};
