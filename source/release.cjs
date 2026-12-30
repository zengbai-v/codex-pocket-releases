const fs=require('fs'),crypto=require('crypto'),path=require('path')
const {normalize}=require('./config.cjs')
const trust=fs.readFileSync(path.join(__dirname,'trust.pem'))
const digest=b=>crypto.createHash('sha256').update(b).digest('hex')
function seal(type,data,key){
 const body=type+'.'+Buffer.from(JSON.stringify(data)).toString('base64url')
 return body+'.'+crypto.sign(null,Buffer.from(body),key).toString('base64url')
}
function open(type,value,key=trust){
 const [tag,b,s,...extra]=value.split('.')
 const sig=Buffer.from(s,'base64url')
 if(tag!==type||extra.length||sig.toString('base64url')!==s||!crypto.verify(null,Buffer.from(tag+'.'+b),key,sig))throw Error('signature')
 return JSON.parse(Buffer.from(b,'base64url'))
}
function channel(value,key){
 const {domain,id}=open('CPFfeed1',value,key)
 if(normalizeHost(domain)!==domain)throw Error('domain')
 return {domain,id}
}
function normalizeHost(h){
 if(typeof h!=='string'||h.length>253||!/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h))throw Error('domain')
 return h
}
function unpack(value,key){
 const {config,token,feed}=open('CPF1',value,key),c=normalize(config)
 const t=JSON.parse(Buffer.from(token,'base64'))
 if(c.host!==config.host||c.issuer!==config.issuer||c.proxy||t.t!==c.tunnelId||!t.a||!t.s||!/^[-a-z0-9._+]+@[-a-z0-9.]+$/i.test(c.email)||feed&&channel(feed,key).id!==t.t)throw Error('identity')
 return {config:c,token,feed}
}
const versionPattern=/^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/
async function update(feed,current,save,request=fetch,key=trust){
 const {domain}=channel(feed,key)
 async function get(name){
  const r=await request('https://'+domain+'/'+name,{redirect:'error',headers:{Authorization:'Bearer '+feed},signal:AbortSignal.timeout(name==='manifest'?15000:180000)})
  if(!r.ok)throw Error('HTTP')
  return Buffer.from(await r.arrayBuffer())
 }
 const {version,sha256,...other}=open('CPFwin1',(await get('manifest')).toString(),key)
 if(Object.keys(other).length||typeof version!=='string'||typeof sha256!=='string'||!versionPattern.test(version)||!versionPattern.test(current)||!/^[a-f0-9]{64}$/.test(sha256))throw Error('manifest')
 const number=v=>v.split('.').reduce((n,x)=>n*1000000n+BigInt(x),0n)
 if(number(version)<number(current))throw Error('downgrade')
 if(save){
  if(save.version!==version||version===current)throw Error('version')
  const zip=await get(version+'.zip')
  if(digest(zip)!==sha256)throw Error('hash')
  fs.writeFileSync(save.file,zip,{flag:'wx'})
 }
 return version
}
module.exports={seal,open,unpack,update,digest,trust,normalizeHost,versionPattern}
if(require.main===module)(async()=>{
 const value=fs.readFileSync(0,'utf8').trim()
 const [mode,version,file]=process.argv.slice(2)
 if(mode==='invite')return console.log(JSON.stringify(unpack(value)))
 console.log(await update(value,require('./package.json').version,file?{version,file}:null))
})().catch(()=>{console.error('Invalid invitation or update unavailable');process.exitCode=1})
