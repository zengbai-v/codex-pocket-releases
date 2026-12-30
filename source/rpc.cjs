'use strict';
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {EventEmitter}=require('node:events');
const path=require('node:path');const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
function resolveCodex(){
 if(process.env.CODEX_POCKET_CODEX_EXE&&fs.existsSync(process.env.CODEX_POCKET_CODEX_EXE))return process.env.CODEX_POCKET_CODEX_EXE;
 if(process.platform!=='win32')return 'codex';
 const script="$p=Get-AppxPackage -Name OpenAI.Codex -ErrorAction SilentlyContinue|Sort Version -Descending|Select -First 1; if($p){$f=Join-Path $p.InstallLocation 'app\\resources\\codex.exe';if(Test-Path -LiteralPath $f){[Console]::Write($f);return}};$c=Get-Command codex.exe -ErrorAction SilentlyContinue;if($c){[Console]::Write($c.Source)}";const found=execFileSync('powershell.exe',['-NoProfile','-Command',script],{encoding:'utf8',windowsHide:true}).trim();if(!found||!fs.existsSync(found))throw Error('Install and sign in to the official Windows Codex client');return found;
}
class Rpc extends EventEmitter{
 constructor(exe=resolveCodex(), options={}){super();this.seq=0;this.pending=new Map();this.closed=false;
  this.proc=spawn(exe,['app-server','--listen','stdio://'],{cwd:options.cwd||process.cwd(),windowsHide:true,stdio:['pipe','pipe','ignore'],env:{...process.env,NODE_USE_ENV_PROXY:'1',NO_PROXY:[process.env.NO_PROXY,'127.0.0.1','localhost','::1'].filter(Boolean).join(','),...options.env}});
  createInterface({input:this.proc.stdout}).on('line',line=>{let m;try{m=JSON.parse(line)}catch{return}
   if(m.id!==undefined&&!m.method){let p=this.pending.get(m.id);if(!p)return;clearTimeout(p.timer);this.pending.delete(m.id);m.error?p.reject(Object.assign(Error(m.error.message||'RPC error'),{code:m.error.code})):p.resolve(m.result)}
   else if(m.method&&m.id!==undefined){this.emit('serverRequest',m);this.respond(m.id,null,{code:-32601,message:'This client does not handle approvals or interactive requests. Use the original client.'})}
   else if(m.method)this.emit('notification',m);
  });
  this.proc.on('error',e=>this.fail(e));this.proc.on('exit',()=>this.fail(Error('App Server disconnected')));this.proc.stdin.on('error',()=>{});
 }
 fail(e){this.closed=true;for(const x of this.pending.values()){clearTimeout(x.timer);x.reject(e)}this.pending.clear()}
 request(method,params={},timeout=30000){if(this.closed)return Promise.reject(Error('App Server offline'));return new Promise((resolve,reject)=>{const id=++this.seq;const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('App Server request timeout: '+method))},timeout);this.pending.set(id,{resolve,reject,timer});this.proc.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n')})}
 notify(method,params={}){this.proc.stdin.write(JSON.stringify({jsonrpc:'2.0',method,params})+'\n')}
 respond(id,result,error){this.proc.stdin.write(JSON.stringify(error?{jsonrpc:'2.0',id,error}:{jsonrpc:'2.0',id,result})+'\n')}
 async init(){await this.request('initialize',{clientInfo:{name:'codex-pocket',title:'Codex Pocket',version:require('./package.json').version},capabilities:{experimentalApi:true,requestAttestation:false}});this.notify('initialized');return this}
 close(){if(!this.closed){this.proc.stdin.end();setTimeout(()=>{if(!this.closed)this.proc.kill()},1000).unref()}}
}
module.exports={Rpc,resolveCodex};
