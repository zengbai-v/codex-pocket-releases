using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using System.Reflection;

namespace PocketHud {
 public sealed class PocketUpdateChecker {
  static readonly Regex Tag=new Regex(@"\Av(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})(?:-rc\.([1-9]\d{0,5}))?\z",RegexOptions.CultureInvariant);
  static readonly object Gate=new object();
  static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
  readonly string app,file,current;
  public sealed class State {public long LastCheckUtc{get;set;} public string LastNotified{get;set;}}
  public PocketUpdateChecker(string appRoot,string profileRoot,string currentVersion){app=appRoot;file=Path.Combine(profileRoot,"pocket-update-state.json");current=currentVersion;}
  State Load(){try{return File.Exists(file)?Json.Deserialize<State>(File.ReadAllText(file))??new State():new State();}catch{return new State();}}
  bool SaveState(State state){
   string temp=file+"."+Guid.NewGuid().ToString("N")+".tmp";
   try{Directory.CreateDirectory(Path.GetDirectoryName(file));File.WriteAllText(temp,Json.Serialize(state),new UTF8Encoding(false));if(File.Exists(file))File.Replace(temp,file,null);else File.Move(temp,file);return true;}
   catch{return false;}finally{try{if(File.Exists(temp))File.Delete(temp);}catch{}}
  }
  public bool AutomaticDue(DateTime utcNow){lock(Gate){long last=Load().LastCheckUtc;return last<=0||utcNow.Ticks<last||utcNow.Ticks-last>=TimeSpan.FromHours(24).Ticks;}}
  public void RecordAutomaticAttempt(DateTime utcNow){lock(Gate){var state=Load();state.LastCheckUtc=utcNow.Ticks;SaveState(state);}}
  public bool ShouldNotify(string tag){if(!Valid(tag))return false;lock(Gate){var state=Load();if(state.LastNotified==tag)return false;state.LastNotified=tag;return SaveState(state);}}
  static bool Valid(string tag){return tag!=null&&Tag.IsMatch(tag);}
  public static string ReleaseUrl(string tag){return Valid(tag)?"https://github.com/zengbai-v/codex-pocket-releases/releases/tag/"+tag:null;}
  public Task<string> CheckAsync(){return Task.Run(()=>CheckCore());}
  string CheckCore(){
   if(!Valid("v"+current))return null;
   try{
    using(var p=new Process{StartInfo=new ProcessStartInfo(Path.Combine(app,"bin","node.exe"),"--no-warnings public-update.cjs "+current){WorkingDirectory=app,UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true}}){
     if(!p.Start())return null;
     var stdout=p.StandardOutput.ReadToEndAsync();var stderr=p.StandardError.ReadToEndAsync();
     if(!p.WaitForExit(15000)){try{p.Kill();p.WaitForExit(1000);}catch{}return null;}
     if(!Task.WaitAll(new Task[]{stdout,stderr},2000)||p.ExitCode!=0)return null;
     string tag=stdout.Result.Trim();return tag==""||Valid(tag)?tag:null;
    }
   }catch{return null;}
  }
 }
 public partial class HudForm {
  PocketUpdateChecker updates;
  readonly Timer updateTimer=new Timer{Interval=60000};
  bool updateBusy;
  DateTime nextUpdate=DateTime.MinValue;
  void InitializeUpdates(string home,ContextMenuStrip menu){
   if(test)return;
   var attr=(AssemblyInformationalVersionAttribute)Attribute.GetCustomAttribute(Assembly.GetExecutingAssembly(),typeof(AssemblyInformationalVersionAttribute));
   if(attr==null)return;
   updates=new PocketUpdateChecker(PhoneStatus.AppRoot,home,attr.InformationalVersion);
   menu.Items.Add("检查更新",null,(o,e)=>CheckVersion(this,true));
   tray.BalloonTipClosed+=(o,e)=>lastUpdateTag=null;tray.BalloonTipClicked+=(o,e)=>{if(lastUpdateTag!=null)OfferUpdate(this,lastUpdateTag);};
   updateTimer.Tick+=(o,e)=>CheckVersion(this,false);
   Shown+=(o,e)=>{updateTimer.Start();CheckVersion(this,false);};
   FormClosed+=(o,e)=>updateTimer.Dispose();
  }
  string lastUpdateTag;
  async void CheckVersion(IWin32Window owner,bool manual){
   if(updates==null||updateBusy||IsDisposed)return;
   var now=DateTime.UtcNow;
   if(!manual){if(!settings.AutoUpdate||now<nextUpdate||!updates.AutomaticDue(now))return;nextUpdate=now.AddHours(24);updates.RecordAutomaticAttempt(now);}
   updateBusy=true;string tag=await updates.CheckAsync();updateBusy=false;
   if(IsDisposed)return;
   var form=owner as Form;if(form!=null&&form.IsDisposed)owner=this;
   if(tag==null){if(manual)MessageBox.Show(owner,"暂时无法检查更新，请稍后重试。","Pocket");return;}
   if(tag==""){if(manual)MessageBox.Show(owner,"当前已是最新版本。","Pocket");return;}
   if(manual)OfferUpdate(owner,tag);
   else if(settings.AutoUpdate&&updates.ShouldNotify(tag)){lastUpdateTag=tag;tray.ShowBalloonTip(8000,"Pocket 更新","发现新版本 "+tag+"，点击查看。",ToolTipIcon.Info);}
  }
  void OfferUpdate(IWin32Window owner,string tag){
   var url=PocketUpdateChecker.ReleaseUrl(tag);if(url==null)return;
   if(MessageBox.Show(owner,"发现新版本 "+tag+"，打开官方发行页？","Pocket 更新",MessageBoxButtons.YesNo,MessageBoxIcon.Information)==DialogResult.Yes)
    try{Process.Start(new ProcessStartInfo(url){UseShellExecute=true});}catch(System.ComponentModel.Win32Exception){MessageBox.Show(owner,"无法打开浏览器。请稍后重试。","Pocket");}
  }
 }
}
