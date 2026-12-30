param([string]$ProfileRoot = $env:POCKET_HOME,[switch]$SelfTest,[string]$Output,[switch]$Show)
$ErrorActionPreference='Stop'
if(!$ProfileRoot){$ProfileRoot=Join-Path $HOME '.pocket-workstation'}
if($SelfTest -and !$Output){throw 'SelfTest requires a new output directory'}
if($SelfTest){New-Item -ItemType Directory $Output -ErrorAction Stop|Out-Null}
try {
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Web.Extensions
Add-Type -Path @((Join-Path $PSScriptRoot 'PocketHud.cs'),(Join-Path $PSScriptRoot 'PocketIcons.cs'),(Join-Path $PSScriptRoot 'PocketAws.cs'),(Join-Path $PSScriptRoot 'PocketAwsSettings.cs'),(Join-Path $PSScriptRoot 'PocketAwsFixture.cs')) -ReferencedAssemblies 'System.Windows.Forms.dll','System.Drawing.dll','System.Web.Extensions.dll','System.Core.dll'
[PocketHud.Program]::Run([IO.Path]::GetFullPath($ProfileRoot),[bool]$SelfTest,$Output,[bool]$Show)
} catch {
 if(!$SelfTest){Add-Type -AssemblyName System.Windows.Forms;[Windows.Forms.MessageBox]::Show('Pocket 状态中心启动失败。请检查配置与 Windows .NET Framework.','Pocket 状态中心')|Out-Null}
 throw
}
