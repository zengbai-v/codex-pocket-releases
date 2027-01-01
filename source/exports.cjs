'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const extensions=new Set(['.pdf','.docx','.doc','.pptx','.ppt','.xlsx','.xls','.csv','.tsv','.txt','.md','.json','.png','.jpg','.jpeg','.webp','.gif','.svg','.zip','.html','.rtf','.ipynb','.py','.js','.ps1','.c','.cpp','.h','.log']);
function error(status,message){return Object.assign(Error(message),{status})}
function valid(name){return typeof name==='string'&&name.length>0&&name.length<=180&&!name.startsWith('.')&&!/[<>:"/\\|?*\x00-\x1f]/u.test(name)&&!/[. ]$/.test(name)&&extensions.has(path.extname(name).toLowerCase())}
function rootPath(root){fs.mkdirSync(root,{recursive:true});if(fs.lstatSync(root).isSymbolicLink()||path.resolve(fs.realpathSync(root)).toLowerCase()!==path.resolve(root).toLowerCase())throw error(403,'导出目录不可用');return fs.realpathSync(root)}
function find(root,name){if(!valid(name))throw error(404,'文件不可下载');const base=rootPath(root),file=path.join(base,name);try{const st=fs.lstatSync(file);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||fs.realpathSync(file)!==file)throw Error('unsafe');return{file,st}}catch{throw error(404,'文件不存在或不可下载')}}
// Observed file revision (not a content hash). The same-size/same-second
// replacement of an earlier job's deliverable must not be served as that version.
function fileRevision(name,st){return crypto.createHash('sha256').update(JSON.stringify([name,st.dev,st.ino,st.size,st.mtimeMs,st.ctimeMs])).digest('hex')}
function listExports(root){const base=rootPath(root),files=[];for(const name of fs.readdirSync(base)){try{const {st}=find(base,name);files.push({name,size:st.size,updatedAt:Math.floor(st.mtimeMs/1000),revision:fileRevision(name,st)})}catch{}}files.sort((a,b)=>b.updatedAt-a.updatedAt);return{folder:root,files:files.slice(0,200)}}
function expectInteger(value,signed=false){
 if(value==null)return null;
 if(typeof value!=='string'||!(signed?/^-?[0-9]+$/:/^[0-9]+$/).test(value)||!Number.isSafeInteger(Number(value)))throw error(400,'文件版本信息无效');
 return Number(value);
}
function download(root,name,res,expected={}){
 const size=expectInteger(expected.size),updatedAt=expectInteger(expected.updatedAt,true),revision=expected.revision;
 if(revision!=null&&(typeof revision!=='string'||!/^[0-9a-f]{64}$/.test(revision)))throw error(400,'文件版本信息无效');
 const {file,st}=find(root,name);const fd=fs.openSync(file,'r');let stream,closed=false;
 try{
  const current=fs.fstatSync(fd),observed=fileRevision(name,current);
  if(!current.isFile()||current.ino!==st.ino||current.dev!==st.dev||current.nlink!==1||fs.realpathSync(file)!==file||
     observed!==fileRevision(name,st)||revision!=null&&revision!==observed||size!=null&&size!==current.size||updatedAt!=null&&updatedAt!==Math.floor(current.mtimeMs/1000))
   throw error(409,'文件已更新，请重新打开成果文件');
  const encoded=encodeURIComponent(name).replace(/['()*]/g,x=>'%'+x.charCodeAt(0).toString(16).toUpperCase());
  const headers={'Content-Type':'application/octet-stream','Content-Disposition':"attachment; filename=\"download"+path.extname(name).toLowerCase()+"\"; filename*=UTF-8''"+encoded,'Content-Length':current.size,'X-Pocket-File-Revision':observed};
  if(current.size===0){fs.closeSync(fd);closed=true;res.writeHead(200,headers);res.end();return}
  stream=fs.createReadStream(file,{fd,autoClose:true,start:0,end:current.size-1});
  res.writeHead(200,headers);res.on('close',()=>stream.destroy());stream.on('error',()=>res.destroy());stream.pipe(res)
 }catch(e){if(stream)stream.destroy();else if(!closed)fs.closeSync(fd);throw e}
}
module.exports={listExports,download};
