param([ValidateSet('node','admin','claim','invite','run','backup','rollback','enable','doctor','uninstall','hud')][string]$Action='doctor',[string]$Domain,[string]$Label,[string]$Legacy,[switch]$FromCenter)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$env:Path=(Join-Path $PSScriptRoot 'bin')+';'+$env:Path
if(!$env:POCKET_HOME){$env:POCKET_HOME=Join-Path $HOME '.pocket-workstation'}
if(![IO.Path]::IsPathRooted($env:POCKET_HOME)){$env:POCKET_HOME=Join-Path $PSScriptRoot $env:POCKET_HOME}
$env:POCKET_HOME=[IO.Path]::GetFullPath($env:POCKET_HOME)
$trimmed=$env:POCKET_HOME.TrimEnd([char[]]@('\','/'))
if($trimmed.Length -gt ([IO.Path]::GetPathRoot($env:POCKET_HOME).TrimEnd([char[]]@('\','/'))).Length){$env:POCKET_HOME=$trimmed}
$node=Join-Path $PSScriptRoot 'bin\node.exe'
$link=Join-Path ([Environment]::GetFolderPath('Startup')) 'Pocket Workstation.lnk'
$token=Join-Path $env:POCKET_HOME 'tunnel.token'
function New-RunMutex {
 $sha=[Security.Cryptography.SHA256]::Create()
 try{$key=[BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($env:POCKET_HOME.TrimEnd([char[]]@('\','/')).ToLowerInvariant()))).Replace('-','')}
 finally{$sha.Dispose()}
 [Threading.Mutex]::new($false,('Local\PocketWorkstationRun-'+$key))
}
function Start-PocketHud([switch]$Show){
 $script=Join-Path $PSScriptRoot 'PocketHud.ps1'
 $launcher=Join-Path (Split-Path $PSScriptRoot -Parent) 'Pocket.exe'
 if(Test-Path -LiteralPath $script){
  $launcher='powershell.exe'
  $args='-NoProfile -Sta -File "'+$script+'" -ProfileRoot "'+$env:POCKET_HOME+'"'
  if($Show){$args+=' -Show'}
 }elseif((Split-Path $PSScriptRoot -Leaf) -eq 'app' -and (Test-Path -LiteralPath $launcher -PathType Leaf)){
  $args=if($Show){'--show'}else{'--background'}
 }else{throw '找不到 Pocket 状态中心'}
 Start-Process -FilePath $launcher -ArgumentList $args -WorkingDirectory $PSScriptRoot -WindowStyle Hidden|Out-Null
}
switch($Action){
 'hud'{Start-PocketHud -Show;break}
 'enable'{
  & $node station.cjs check
  if($LASTEXITCODE){exit $LASTEXITCODE}
  $shortcut=(New-Object -ComObject WScript.Shell).CreateShortcut($link)
  $shortcut.TargetPath=(Get-Command powershell.exe).Source
  $shortcut.Arguments='-NoProfile -WindowStyle Hidden -File "'+$PSCommandPath+'" run'
  $shortcut.WorkingDirectory=$PSScriptRoot
  $shortcut.Save()
  break
 }
 'uninstall'{
  if(Test-Path -LiteralPath $link){Move-Item -LiteralPath $link -Destination (Join-Path $env:POCKET_HOME ('disabled-'+[guid]::NewGuid()+'.lnk'))}
  break
 }
 'run'{
  $gate=New-RunMutex;$owned=$false;$tunnel=$null;$code=1
  try{
   try{$owned=$gate.WaitOne(0)}catch [Threading.AbandonedMutexException]{$owned=$true}
   if(!$owned){Write-Output 'Pocket Workstation is already running for this profile.';exit 0}
   $hudSettings=Join-Path $env:POCKET_HOME 'hud-settings.json'
   if(!$FromCenter -and (Test-Path -LiteralPath $hudSettings)){try{$preferences=Get-Content -Raw -LiteralPath $hudSettings|ConvertFrom-Json;if($preferences.Enabled -is [bool] -and $preferences.Enabled){Start-PocketHud}}catch{Write-Warning '状态中心配置不可用，Pocket 仍将继续运行'}}
   & $node server.cjs | ForEach-Object {
    if($_ -ceq 'Pocket listening on loopback' -and !$tunnel -and (Test-Path -LiteralPath $token)){
     $tunnel=Start-Process -FilePath (Join-Path $PSScriptRoot 'bin\cloudflared.exe') -ArgumentList ('tunnel --no-autoupdate run --token-file "'+$token+'"') -WindowStyle Hidden -PassThru
    }
    Write-Output $_
   }
   $code=$LASTEXITCODE
  }finally{
   try{if($tunnel -and !$tunnel.HasExited){try{$tunnel.Kill()}catch{if(!$tunnel.HasExited){throw}};if(!$tunnel.WaitForExit(5000)){throw 'Own tunnel did not exit'}}}finally{if($owned){$gate.ReleaseMutex()};$gate.Dispose()}
  }
  exit $code
 }
 'doctor'{
  & $node station.cjs check
  if($LASTEXITCODE){exit $LASTEXITCODE}
  if((Get-Content -Raw -LiteralPath (Join-Path $env:POCKET_HOME 'node.json')|ConvertFrom-Json).role -eq 'node'){
   & $node -e "require('child_process').execFileSync(require('./rpc.cjs').resolveCodex(),['login','status'],{stdio:'inherit'})"
   exit $LASTEXITCODE
  }
 }
 'claim'{
  $secret=Read-Host 'Single-use invitation' -AsSecureString
  try{[Net.NetworkCredential]::new('',$secret).Password | & $node station.cjs claim $Domain $Label}finally{$secret.Dispose()}
  exit $LASTEXITCODE
 }
 default{
  & $node station.cjs $Action $Domain $Label $Legacy
  exit $LASTEXITCODE
 }
}
