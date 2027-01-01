"""Run after npm ci --ignore-scripts, with verified Windows binaries on PATH."""
from pathlib import Path
import argparse, os, base64, hashlib, io, json, shutil, subprocess, tarfile, urllib.request, zipfile

from candidate_version import current_version, package_dir

parser=argparse.ArgumentParser()
parser.add_argument('--candidate', metavar='rc.N', help='must match the current source candidate')
parser.add_argument('--portal',metavar='ADMIN_HOST',help='Public application portal')
parser.add_argument('--zone',help='Public suffix for the subdomain preview')
args=parser.parse_args()
try:
    version=current_version(candidate=args.candidate)
except ValueError as error:
    parser.error(str(error))
if args.portal or args.zone:
    if not (args.portal and args.zone): parser.error('Specify both portal and zone')
    subprocess.run(['node','-e',"const {normalizeHost}=require('./release.cjs');process.argv.slice(1).forEach(normalizeHost)",args.portal,args.zone],check=True)
out=package_dir(version)
out.mkdir(parents=True,exist_ok=True)
lock=json.loads(Path('package-lock.json').read_text())['packages']
common='jobs.cjs server.cjs config.cjs rpc.cjs exports.cjs access.cjs push.cjs auth.cjs control.cjs applications.cjs history-roots.cjs multi-ai-bridge.cjs relay-auth.cjs relay-station.cjs channel.cjs metrics.cjs station.cjs release.cjs trust.pem licenses/Node-LICENSE.txt licenses/http_ece-LICENSE.txt'.split()
common+=['web/'+x for x in 'relay-crypto.js app.js submission-journal.js jobs.js app.webmanifest apple-touch-icon.png console.html console.js icon-192.png icon-512.png index.html login.html login.js multi-ai.html multi-ai.js multi-ai.css recovery.js station.css station.js style.css sw.js'.split()]

def verified(p,expected):
    data=Path(p).read_bytes()
    if hashlib.sha256(data).hexdigest()!=expected:
        raise ValueError(p)
    return data

def npm_archive(name,url,integrity):
    p=Path('output')/(name+'.tgz')
    p.parent.mkdir(parents=True,exist_ok=True)
    if not p.exists():
        with urllib.request.urlopen(url,timeout=90) as r:
            p.write_bytes(r.read())
    if 'sha512-'+base64.b64encode(hashlib.sha512(p.read_bytes()).digest()).decode()!=integrity:
        raise ValueError(name)
    return tarfile.open(p)

def metadata(data):
    pkg=json.loads(data)
    # Keep the entry point and version used by Node, not development scripts or tooling.
    return json.dumps({k:pkg[k] for k in ('name','version','main','type','license') if k in pkg},separators=(',',':')).encode()

def desktop():
    csc=Path(os.environ['WINDIR'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    exe=out/'Pocket.exe'
    subprocess.run([str(csc),'/nologo','/target:winexe','/optimize+','/codepage:65001',
        '/win32icon:icons/status-taskbar.ico','/out:'+str(exe),'/r:System.Security.dll','/r:System.Web.Extensions.dll',
        'PocketDesktop.cs','PocketHud.cs','PocketAppearance.cs','PocketOpticalText.cs','PocketPhone.cs','PocketAws.cs','PocketIcons.cs','PocketUpdateChecker.cs','GuideCodeCache.cs'],check=True)
    return exe.read_bytes()

windows=['Pocket.ps1','public-update.cjs','phone.cjs','hud-normalize.cjs','hud-publisher.cjs',
         'licenses/cloudflared-LICENSE.txt','licenses/qrcode-generator-LICENSE.txt']
for platform in ['win32','linux']:
    win=platform=='win32'
    name=f'Pocket-{version}-{platform}'+('.zip' if win else '.tar.gz')
    files={p:Path(p).read_bytes() for p in common+(windows if win else [])}
    files['package.json']=json.dumps({'version':lock['']['version']}).encode()
    for mod,info in lock.items():
        if not mod or info.get('dev') or mod=='node_modules/minimist':
            continue
        if 'argon2-' in mod and not (win and mod.endswith('argon2-win32-x64-msvc')):
            continue
        if not win and mod=='node_modules/qrcode-generator':
            continue
        root=Path(mod)
        files[mod+'/package.json']=metadata((root/'package.json').read_bytes())
        for p in root.rglob('*'):
            rel=p.relative_to(root)
            if not p.is_file() or any(t in ('test','tests','example','experiment','util','node_modules') for t in rel.parts):
                continue
            if p.name.lower().startswith('license') or (p.suffix in ('.node','.js') and
                    p.name not in ('cli.js','test.js','tests.js','browser.js','web-test-runner.config.mjs','dangerous.js')
                    and not p.name.startswith('.') and (root.name!='qrcode-generator' or rel.as_posix()=='dist/qrcode.js')):
                files[p.as_posix()]=p.read_bytes()
    if win:
        if args.portal: files['portal.json']=json.dumps(dict(portal=args.portal,zone=args.zone)).encode()
        files['bin/node.exe']=verified(shutil.which('node.exe'),'3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237')
        files['bin/cloudflared.exe']=verified(shutil.which('cloudflared.exe'),'d5c1d82031da6253dcdcff64c944cd0fe063016edeb2e4fd088075fc9bd52d0a')
    else:
        mod='node_modules/@node-rs/argon2-linux-x64-gnu'
        with npm_archive('argon',lock[mod]['resolved'],lock[mod]['integrity']) as a:
            for n in ['package.json','argon2.linux-x64-gnu.node']:
                data=a.extractfile('package/'+n).read()
                files[mod+'/'+n]=metadata(data) if n=='package.json' else data
        with npm_archive('node','https://registry.npmjs.org/node-linux-x64/-/node-linux-x64-24.19.0.tgz','sha512-vRk8mXc3mi3oveQf8wNrLKMuJWK7mBEi2ASQ8+Tv/0QjebLcsdodqVzE0xvCKPZ3575pG2jfWsKnfCVkoeIKTw==') as a:
            files['bin/node']=a.extractfile('package/bin/node').read()
    for p,data in files.items():
        if Path(p).name in ['node.json','auth.json','config.json','tunnel.token','cloud.json','PROJECT-SPEC.local.md','.npmrc'] or p.endswith(('.sqlite','.dpapi','.log')):
            raise ValueError(p)
        if not p.startswith(('bin/','node_modules/','licenses/')) and any(x in data for x in [b'-----BEGIN PRIVATE KEY',b'sk-proj-',b'AKIA',b'CF_Authorization=',b'cloudflareaccess.org/callback']):
            raise ValueError(p)
    files={'app/'+p:data for p,data in files.items()}
    if win:
        files['Pocket.exe']=desktop()
        with zipfile.ZipFile(out/name,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=4) as z:
            for p,data in files.items():
                z.writestr(p,data)
    else:
        files['pocket.sh']=Path('pocket.sh').read_bytes()
        with tarfile.open(out/name,'w:gz',compresslevel=4) as z:
            for p,data in files.items():
                info=tarfile.TarInfo(p)
                info.mode=0o755 if p in ['app/bin/node','pocket.sh'] else 0o644
                info.size=len(data)
                z.addfile(info,io.BytesIO(data))
    print(name,len(files),hashlib.sha256((out/name).read_bytes()).hexdigest())
