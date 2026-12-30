'use strict';
const repo='zengbai-v/codex-pocket-releases';
const web='https://github.com/'+repo+'/releases/';
function version(tag){
 const m=typeof tag==='string'&&/^v(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})(?:-rc\.([1-9]\d{0,5}))?$/.exec(tag);
 return m&&m.slice(1).map(n=>n===undefined?1000000:Number(n));
}
function newest(rows,current){
 let best=version('v'+current),tag='';const preview=String(current).includes('-rc.');
 if(!best||!Array.isArray(rows))throw Error('Invalid release data');
 for(const r of rows){
  const v=version(r?.tag_name);
  if(!v||(!preview&&r.prerelease)||r.draft!==false||r.prerelease!==(v[3]!==1000000)||!Array.isArray(r.assets))continue;
  const i=v.findIndex((n,i)=>n!==best[i]);
  if(i<0||v[i]<best[i])continue;
  const name='Pocket-'+r.tag_name.slice(1)+'-win32.zip';
  if(!r.assets.some(a=>a?.state==='uploaded'&&a.name===name&&a.browser_download_url===web+'download/'+r.tag_name+'/'+name))continue;
  best=v;tag=r.tag_name;
 }
 return tag;
}
async function check(current){
 const response=await fetch('https://api.github.com/repos/'+repo+'/releases?per_page=100',{
  headers:{'user-agent':'Pocket-Windows','accept':'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(10000)
 });
 if(!response.ok)throw Error('Unavailable');
 return newest(await response.json(),current);
}
module.exports={newest,check};
if(require.main===module)check(process.argv[2]).then(tag=>process.stdout.write(tag),()=>{process.exitCode=1});
