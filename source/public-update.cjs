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
 const rows=[],signal=AbortSignal.timeout(10000);
 for(let page=1;page<=10;page++){
  const response=await fetch('https://api.github.com/repos/'+repo+'/releases?per_page=100&page='+page,{
   headers:{'user-agent':'Pocket-Windows','accept':'application/vnd.github+json'},redirect:'error',signal
  });
  if(!response.ok)throw Error('Unavailable');
  const batch=await response.json();signal.throwIfAborted();
  if(!Array.isArray(batch)||batch.length>100)throw Error('Invalid release data');
  rows.push(...batch);
  // The fixed endpoint and integer page keep response Link URLs from becoming request targets.
  const next=/;\s*rel="next"/i.test(response.headers?.get('link')||'');
  if(!next&&batch.length<100)return newest(rows,current);
 }
 throw Error('Incomplete release catalog');
}
module.exports={newest,check};
if(require.main===module)check(process.argv[2]).then(tag=>process.stdout.write(tag),()=>{process.exitCode=1});
