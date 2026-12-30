'use strict';
const fs=require('fs'),path=require('path'),os=require('os');
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const DEFAULT_DIR=path.join(process.env.LOCALAPPDATA||path.join(os.homedir(),'AppData','Local'),'CodexPocketFriends');
const CONFIG_PATH=process.env.POCKET_CONFIG_PATH||path.join(DEFAULT_DIR,'config.json');
const PORT=28765,METRICS=30242;
function normalize(c){
 if(!c||typeof c!=='object')throw Error('Configuration required');
 const str=k=>typeof c[k]==='string'?c[k].trim():'';
 let host=str('host').toLowerCase().replace(/^https:\/\//,'').replace(/\/$/,'');
 if(host.length>253||!host.includes('.')||!host.split('.').every(p=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(p))||/^[\d.]+$/.test(host))throw Error('Invalid public hostname');
 let issuer=str('issuer').toLowerCase();if(!issuer.startsWith('https://'))issuer='https://'+issuer;issuer=issuer.replace(/\/$/,'');
 if(!/^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.cloudflareaccess\.com$/.test(issuer))throw Error('Invalid Cloudflare Access team domain');
 const audience=str('audience').toLowerCase();if(!/^[a-f0-9]{64}$/.test(audience))throw Error('Invalid Access AUD');
 const email=str('email').toLowerCase();if(email.length>254||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))throw Error('Invalid allowed email');
 const tunnelId=str('tunnelId').toLowerCase();if(!UUID.test(tunnelId))throw Error('Invalid tunnel ID');
 let proxy=str('proxy');if(proxy){if(!/^http:\/\/(?:127\.0\.0\.1|localhost):[1-9][0-9]{0,4}$/i.test(proxy)||Number(proxy.split(':').at(-1))>65535)throw Error('Proxy must be a local HTTP proxy URL')}
 return{host,issuer,audience,email,tunnelId,proxy};
}
function load(){return normalize(JSON.parse(fs.readFileSync(CONFIG_PATH,'utf8').replace(/^\uFEFF/,'')))}
if(require.main===module){try{const file=process.argv[2];if(!file)throw Error('Config file required');const c=normalize(JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'')));process.stdout.write(JSON.stringify(c))}catch(e){console.error(e.message);process.exitCode=1}}
module.exports={normalize,load,DEFAULT_DIR,CONFIG_PATH,PORT,METRICS,UUID};
