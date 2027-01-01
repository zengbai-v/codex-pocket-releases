using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

namespace PocketHud {
 public sealed class Settings {
  public bool Enabled {get;set;} public bool Hidden {get;set;} public bool Collapsed {get;set;}
  public bool Topmost {get;set;} public bool Alerts {get;set;} public bool LightTheme {get;set;} public string ThemeAccent {get;set;}
  public string CustomLightBg {get;set;} public string CustomLightAccent {get;set;} public string CustomDarkBg {get;set;} public string CustomDarkAccent {get;set;}
  public bool WindowsNotifications {get;set;} public bool RepeatAlerts {get;set;} public bool AutoUpdate {get;set;}
  public int AlertCooldownMinutes {get;set;} public int AlertMuteMinutes {get;set;} public double AlertMutedUntil {get;set;} public int RefreshSeconds {get;set;}
  public int CpuThreshold {get;set;} public int MemoryThreshold {get;set;} public int DiskThreshold {get;set;}
  public int AwsThreshold {get;set;} public string AwsSnapshot {get;set;}
  public bool AwsActive {get;set;} public string AwsProfile {get;set;} public string AwsRegion {get;set;} public string AwsInstance {get;set;}
  public int AwsRefreshSeconds {get;set;} public int AwsCpuThreshold {get;set;} public int AwsMemoryThreshold {get;set;} public int AwsDiskThreshold {get;set;} public int AwsSwapThreshold {get;set;}
  public string AwsTerminal {get;set;} public string AwsBuddy {get;set;}
  public string[] Order {get;set;} public string[] Pinned {get;set;}
  public int X {get;set;} public int Y {get;set;}
  public Settings(){ThemeAccent="jade";CustomLightBg=PocketPalette.DefaultBg(true);CustomLightAccent=PocketPalette.DefaultAccent(true);CustomDarkBg=PocketPalette.DefaultBg(false);CustomDarkAccent=PocketPalette.DefaultAccent(false);Enabled=true;AutoUpdate=true;Collapsed=true;Topmost=true;Alerts=true;WindowsNotifications=true;RepeatAlerts=false;AlertCooldownMinutes=30;AlertMuteMinutes=60;AlertMutedUntil=0;RefreshSeconds=10;CpuThreshold=90;MemoryThreshold=90;DiskThreshold=90;AwsThreshold=90;AwsCpuThreshold=90;AwsMemoryThreshold=90;AwsDiskThreshold=90;AwsSwapThreshold=90;AwsRefreshSeconds=120;AwsSnapshot="";AwsProfile="";AwsRegion="";AwsInstance="";AwsTerminal="";AwsBuddy="";Pinned=new[]{"quota","quota_week","agent","pocket","codex_running","codex_waiting","cpu","memory","disk"};Order=Pinned.Concat(Tiles.Keys.Except(Pinned)).ToArray();X=int.MinValue;Y=int.MinValue;}
  public void Normalize(){
   ThemeAccent=PocketPalette.Normalize(ThemeAccent);
   CustomLightBg=PocketPalette.NormalizeHex(CustomLightBg,PocketPalette.DefaultBg(true));CustomLightAccent=PocketPalette.NormalizeHex(CustomLightAccent,PocketPalette.DefaultAccent(true));CustomDarkBg=PocketPalette.NormalizeHex(CustomDarkBg,PocketPalette.DefaultBg(false));CustomDarkAccent=PocketPalette.NormalizeHex(CustomDarkAccent,PocketPalette.DefaultAccent(false));
   RefreshSeconds=Math.Max(5,Math.Min(3600,RefreshSeconds));
   AlertCooldownMinutes=Math.Max(1,Math.Min(1440,AlertCooldownMinutes));AlertMuteMinutes=Math.Max(1,Math.Min(1440,AlertMuteMinutes));if(Double.IsNaN(AlertMutedUntil)||Double.IsInfinity(AlertMutedUntil)||AlertMutedUntil<0||AlertMutedUntil>253402300799999d)AlertMutedUntil=0;
   CpuThreshold=Bound(CpuThreshold);MemoryThreshold=Bound(MemoryThreshold);DiskThreshold=Bound(DiskThreshold);AwsThreshold=Bound(AwsThreshold);AwsCpuThreshold=Bound(AwsCpuThreshold);AwsMemoryThreshold=Bound(AwsMemoryThreshold);AwsDiskThreshold=Bound(AwsDiskThreshold);AwsSwapThreshold=Bound(AwsSwapThreshold);AwsRefreshSeconds=Math.Max(30,Math.Min(3600,AwsRefreshSeconds));
   Order=(Order??new string[0]).Where(Tiles.Keys.Contains).Distinct().Concat(Tiles.Keys.Where(k=>!(Order??new string[0]).Contains(k))).ToArray();
   Pinned=(Pinned??new string[0]).Where(Tiles.Keys.Contains).Distinct().ToArray();AwsSnapshot=AwsSnapshot??"";
  }
  public bool AwsMonitoringEnabled(){return AwsActive&&new AwsConfig(AwsProfile,AwsRegion,AwsInstance).Valid();}
  public Settings Copy(){var copy=(Settings)MemberwiseClone();copy.Order=(string[])Order.Clone();copy.Pinned=(string[])Pinned.Clone();return copy;}
  static int Bound(int v){return Math.Max(1,Math.Min(100,v));}
 }
 public static class Tiles {
  public static readonly string[] Keys={"cpu","memory","disk","pocket","agent","quota","codex_running","codex_waiting","quota_week","aws_state","aws_cpu","aws_memory","aws_disk","aws_swap","aws_credit","aws_expiry","aws_uptime","aws_health","aws_workbuddy","aws_codex"};
  static readonly string[] Names={"本机 CPU","本机内存","系统盘","Pocket 连接","Pocket 任务","Codex · 5h 额度","Codex 运行会话","Codex 待确认","Codex 周额度","AWS 快照状态","AWS CPU","AWS 内存","AWS 磁盘","AWS Swap","AWS 赠金","AWS 计划到期","AWS 在线时长","AWS 健康检查","AWS WorkBuddy","AWS Codex 进程"};
  public static string Name(string key){return Names[Array.IndexOf(Keys,key)];}
  public static string[] CompactKeys(IEnumerable<string> selected){return selected.Where(k=>k!="pocket").ToArray();}
 }
 public static class Store {
  static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
  public static Settings Load(string file){if(!File.Exists(file))return new Settings();var value=Json.Deserialize<Settings>(File.ReadAllText(file));if(value==null)throw new InvalidDataException("设置格式错误");value.Normalize();return value;}
  public static void Save(string file,Settings s){s.Normalize();Directory.CreateDirectory(Path.GetDirectoryName(file));string temp=file+"."+Guid.NewGuid()+".tmp";File.WriteAllText(temp,Json.Serialize(s),new UTF8Encoding(false));if(File.Exists(file))File.Replace(temp,file,null);else File.Move(temp,file);}
  public static Dictionary<string,object> Object(string file){if(!File.Exists(file)||new FileInfo(file).Length>65536)return null;return Json.DeserializeObject(File.ReadAllText(file)) as Dictionary<string,object>;}
  public static object Val(Dictionary<string,object>d,string k){object v;return d!=null&&d.TryGetValue(k,out v)?v:null;}
  public static Dictionary<string,object> Obj(Dictionary<string,object>d,string k){return Val(d,k) as Dictionary<string,object>;}
  public static double? Num(Dictionary<string,object>d,string k){var v=Val(d,k);if(v==null||v is string||v is bool)return null;double x;try{x=Convert.ToDouble(v,CultureInfo.InvariantCulture);}catch{return null;}return !Double.IsNaN(x)&&!Double.IsInfinity(x)?(double?)x:null;}
  public static string Str(Dictionary<string,object>d,string k){return Val(d,k) as string??"";}
  public static bool Flag(Dictionary<string,object>d,string k){return Val(d,k) is bool&&(bool)Val(d,k);}
  public static double Epoch(){return (DateTime.UtcNow-new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc)).TotalMilliseconds;}
  internal static string AlertMuteEnd(double until){return new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc).AddMilliseconds(until).ToLocalTime().ToString("MM/dd HH:mm");}
  public static double Monotonic(){return System.Diagnostics.Stopwatch.GetTimestamp()*1000.0/System.Diagnostics.Stopwatch.Frequency;}
 }
 public sealed class Metric {public string Value,Detail;public double? Percent;public bool Alert,VerifiedNormal,VisualWarning;public Metric(string value,string detail,double? percent=null,bool alert=false,bool verifiedNormal=false,bool visualWarning=false){Value=value;Detail=detail;Percent=percent;Alert=alert;VisualWarning=visualWarning;VerifiedNormal=!alert&&(verifiedNormal||(percent.HasValue&&percent>=0&&percent<=100));}}
 // A notification episode is keyed by the actual metric, not the changing concatenated message.
 public sealed partial class AlertGate {
  readonly Dictionary<string,double> sent=new Dictionary<string,double>(),normalSince=new Dictionary<string,double>();
  const double RecoveryHoldMs=30000;
  static bool KnownNormal(Metric m){return m!=null&&!m.Alert&&m.VerifiedNormal;}
  public string[] Due(Settings s,Dictionary<string,Metric> values,double now){
   var keys=s.Order.Where(k=>s.Pinned.Contains(k)&&(!k.StartsWith("aws_")||s.AwsMonitoringEnabled())).ToArray();
   foreach(var k in sent.Keys.ToArray()){
    if(!keys.Contains(k)){sent.Remove(k);normalSince.Remove(k);continue;}
    Metric m;double since;
    if(!values.TryGetValue(k,out m)||!KnownNormal(m)){normalSince.Remove(k);continue;}
    if(!normalSince.TryGetValue(k,out since)||now<since)normalSince[k]=now;
    else if(now-since>=RecoveryHoldMs){sent.Remove(k);normalSince.Remove(k);}
   }
   if(!s.Alerts||!s.WindowsNotifications||s.AlertMutedUntil>now)return new string[0];
   var due=new List<string>();
   foreach(var k in keys){
    Metric m;double at;
    if(!values.TryGetValue(k,out m)||!m.Alert)continue;
    bool already=sent.TryGetValue(k,out at);
    if(already&&now<at)sent[k]=at=now;
    if(!already||(s.RepeatAlerts&&now-at>=s.AlertCooldownMinutes*60000.0)){due.Add(k);sent[k]=now;}
   }
   return due.ToArray();
  }
 }
 // Anti-aliased native button surfaces, keeping Button/CheckBox accessibility and keyboard semantics.
 public class RoundedButton:Button {
  bool hot,down;
  public RoundedButton(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);FlatStyle=FlatStyle.Flat;UseVisualStyleBackColor=false;Cursor=Cursors.Hand;}
  protected override void OnMouseEnter(EventArgs e){base.OnMouseEnter(e);hot=true;Invalidate();}
  protected override void OnMouseLeave(EventArgs e){base.OnMouseLeave(e);hot=down=false;Invalidate();}
  protected override void OnMouseDown(MouseEventArgs e){base.OnMouseDown(e);down=e.Button==MouseButtons.Left;Invalidate();}
  protected override void OnMouseUp(MouseEventArgs e){base.OnMouseUp(e);down=false;Invalidate();}
  protected override void OnEnabledChanged(EventArgs e){base.OnEnabledChanged(e);Invalidate();}
  internal static GraphicsPath PathFor(Rectangle box,int radius){
   int r=Math.Min(radius,Math.Min(box.Width,box.Height)/2);var p=new GraphicsPath();if(r<1){p.AddRectangle(box);return p;}int d=2*r;
   p.AddArc(box.Left,box.Top,d,d,180,90);p.AddArc(box.Right-d,box.Top,d,d,270,90);p.AddArc(box.Right-d,box.Bottom-d,d,d,0,90);p.AddArc(box.Left,box.Bottom-d,d,d,90,90);p.CloseFigure();return p;
  }
  internal static void DrawSurface(Graphics g,Rectangle box,int radius,Color fill,Color border,int borderSize){
   using(var path=PathFor(box,radius))using(var b=new SolidBrush(fill))g.FillPath(b,path);
   if(borderSize<=0)return;
   float width=Math.Max(1f,(float)Math.Round(borderSize*g.DpiX/96f,MidpointRounding.AwayFromZero));int inset=Math.Max(0,(int)Math.Ceiling((width-1f)/2f));
   var edge=Rectangle.Inflate(box,-inset,-inset);if(edge.Width<1||edge.Height<1)return;
   using(var path=PathFor(edge,Math.Max(0,radius-inset)))using(var pen=new Pen(border,width))g.DrawPath(pen,path);
  }
  protected override void OnPaint(PaintEventArgs e){
   var g=e.Graphics;g.Clear(Parent==null?BackColor:Parent.BackColor);g.SmoothingMode=SmoothingMode.AntiAlias;
   var r=new Rectangle(0,0,Math.Max(1,Width-1),Math.Max(1,Height-1));int radius=Math.Max(4,(int)Math.Round(g.DpiX/96f*6));
   var fill=!Enabled?BackColor:down&&!FlatAppearance.MouseDownBackColor.IsEmpty?FlatAppearance.MouseDownBackColor:hot&&!FlatAppearance.MouseOverBackColor.IsEmpty?FlatAppearance.MouseOverBackColor:BackColor;
   DrawSurface(g,r,radius,fill,FlatAppearance.BorderColor,FlatAppearance.BorderSize);
   OpticalText.Draw(g,Text,Font,Rectangle.Inflate(ClientRectangle,-1,-1),Enabled?ForeColor:PocketPalette.Mix(ForeColor,fill,.33),true);
   if(Focused&&ShowFocusCues)ControlPaint.DrawFocusRectangle(g,Rectangle.Inflate(ClientRectangle,-3,-3),ForeColor,fill);
  }
 }
 public sealed class RoundedChoice:CheckBox{
  bool hot;
  public RoundedChoice(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);FlatStyle=FlatStyle.Flat;Appearance=Appearance.Button;UseVisualStyleBackColor=false;Cursor=Cursors.Hand;}
  protected override void OnMouseEnter(EventArgs e){base.OnMouseEnter(e);hot=true;Invalidate();}
  protected override void OnMouseLeave(EventArgs e){base.OnMouseLeave(e);hot=false;Invalidate();}
  protected override void OnCheckedChanged(EventArgs e){base.OnCheckedChanged(e);Invalidate();}
  protected override void OnPaint(PaintEventArgs e){
   var g=e.Graphics;g.Clear(Parent==null?BackColor:Parent.BackColor);g.SmoothingMode=SmoothingMode.AntiAlias;
   var r=new Rectangle(0,0,Math.Max(1,Width-1),Math.Max(1,Height-1));int radius=Math.Max(4,(int)Math.Round(g.DpiX/96f*6));
   var fill=Checked?BackColor:hot&&!FlatAppearance.MouseOverBackColor.IsEmpty?FlatAppearance.MouseOverBackColor:BackColor;
   RoundedButton.DrawSurface(g,r,radius,fill,FlatAppearance.BorderColor,FlatAppearance.BorderSize);
   float scale=g.DpiX/96f;Func<int,int> px=v=>(int)Math.Round(v*scale);int padding=px(10),right=Width>=px(45)?px(30):padding;
   OpticalText.Draw(g,Text,Font,new Rectangle(padding,0,Math.Max(1,Width-padding-right),Height),ForeColor,false);
   if(Checked&&Width>=px(45)&&Height>=px(18)){
    using(var pen=new Pen(ForeColor,2f*scale)){pen.StartCap=pen.EndCap=LineCap.Round;pen.LineJoin=LineJoin.Round;int cy=Height/2;g.DrawLines(pen,new[]{new Point(Width-px(25),cy),new Point(Width-px(21),cy+px(4)),new Point(Width-px(13),cy-px(4))});}
   }
   if(Focused&&ShowFocusCues)ControlPaint.DrawFocusRectangle(g,Rectangle.Inflate(ClientRectangle,-3,-3),ForeColor,fill);
  }
 }
 // Keep native text editing/IME and keyboard accessibility; only paint the containing surface.
 internal sealed class PocketInputFrame:Panel {
  readonly TextBox input;Color surface,edge,focus;
  public PocketInputFrame(TextBox native){
   input=native;TabStop=false;Dock=DockStyle.Fill;Margin=new Padding(4,3,4,3);
   SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer|ControlStyles.ResizeRedraw,true);
   input.Dock=DockStyle.None;input.BorderStyle=BorderStyle.None;input.Margin=Padding.Empty;
   input.GotFocus+=(o,e)=>Invalidate();input.LostFocus+=(o,e)=>Invalidate();Controls.Add(input);
  }
  public void Apply(PocketPalette p){BackColor=p.Bg;surface=p.Surface;edge=p.Edge;focus=p.AccentInk;input.BackColor=p.Surface;input.ForeColor=p.Ink;Invalidate();}
  protected override void OnLayout(LayoutEventArgs e){base.OnLayout(e);if(input==null)return;int pad=Math.Max(8,(input.Font.Height+1)/2),h=input.PreferredHeight;var bounds=new Rectangle(pad,Math.Max(2,(ClientSize.Height-h)/2),Math.Max(1,ClientSize.Width-2*pad),h);if(input.Bounds!=bounds)input.Bounds=bounds;}
  protected override void OnMouseDown(MouseEventArgs e){base.OnMouseDown(e);if(input.Enabled)input.Focus();}
  protected override void OnPaint(PaintEventArgs e){
   var g=e.Graphics;g.SmoothingMode=SmoothingMode.AntiAlias;float scale=g.DpiX/96f;int inset=1;var rect=new Rectangle(inset,inset,Math.Max(1,Width-2*inset-1),Math.Max(1,Height-2*inset-1));
   using(var path=RoundedButton.PathFor(rect,Math.Max(3,(int)Math.Round(7*scale))))using(var fill=new SolidBrush(surface))using(var border=new Pen(input.Focused?focus:edge,input.Focused?Math.Max(1,1.5f*scale):Math.Max(1,scale))){g.FillPath(fill,path);g.DrawPath(border,path);}
  }
 }
 internal sealed class SettingsScrollPanel:Panel {
  bool dark;
  [DllImport("uxtheme.dll",CharSet=CharSet.Unicode)]static extern int SetWindowTheme(IntPtr hwnd,string app,string id);
  public void Apply(bool light){if(dark==!light)return;dark=!light;if(IsHandleCreated)SetWindowTheme(Handle,dark?"DarkMode_Explorer":null,null);Invalidate();}
  protected override void OnHandleCreated(EventArgs e){base.OnHandleCreated(e);SetWindowTheme(Handle,dark?"DarkMode_Explorer":null,null);}
 }
 public sealed partial class Sampler {
  static partial void SampleFixture(Dictionary<string,Metric> d,Settings s,string clock);
  [StructLayout(LayoutKind.Sequential)] struct MEM {public uint Length,Load;public ulong TotalPhysical,AvailablePhysical,TotalPageFile,AvailablePageFile,TotalVirtual,AvailableVirtual,AvailableExtendedVirtual;}
  [DllImport("kernel32.dll")]static extern bool GlobalMemoryStatusEx(ref MEM status);
  [StructLayout(LayoutKind.Sequential)] struct FILETIME {public uint Low,High;public ulong Value{get{return ((ulong)High<<32)|Low;}}}
  [DllImport("kernel32.dll")]static extern bool GetSystemTimes(out FILETIME idle,out FILETIME kernel,out FILETIME user);
  ulong lastTotal,lastIdle;double localAt;Dictionary<string,Metric> localCache;
  readonly ActiveAwsCache activeAws;readonly bool allowSyntheticAws;
  public Sampler():this(new AwsCollector(new CliAwsRunner(),Thread.Sleep)){}
  public Sampler(AwsCollector collector,bool allowSyntheticAws=false){activeAws=new ActiveAwsCache(collector);this.allowSyntheticAws=allowSyntheticAws;}
  static Metric Percent(double? x,int threshold,string detail){return x.HasValue&&x>=0&&x<=100?new Metric(String.Format("{0:0}%",x),detail,x,x>=threshold):new Metric("未知",detail);}
  static bool Fresh(double? ms,double now,int seconds){return ms.HasValue&&ms.Value<=now+5000&&now-ms.Value<=seconds*1000;}
  static string TimeText(double? ms){return ms.HasValue&&ms>=0&&ms<253402300799999d?new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc).AddMilliseconds(ms.Value).ToLocalTime().ToString("HH:mm:ss"):"未更新";}
  public Dictionary<string,Metric> Read(Settings s,string home, bool synthetic=false,bool force=false){
   var d=Tiles.Keys.ToDictionary(k=>k,k=>new Metric("未知","无可验证数据"));
   double now=Store.Epoch(),elapsed=Store.Monotonic();string clock=DateTime.Now.ToString("HH:mm:ss");
   if(synthetic){
    SampleFixture(d,s,clock);
   }else if(!force&&localCache!=null&&elapsed>=localAt&&elapsed-localAt<s.RefreshSeconds*1000){foreach(var kv in localCache)d[kv.Key]=kv.Value;}else{
    FILETIME idle,kernel,user;if(GetSystemTimes(out idle,out kernel,out user)){
     ulong total=kernel.Value+user.Value;
     if(lastTotal>0&&total>lastTotal&&idle.Value>=lastIdle)d["cpu"]=Percent(100.0*(1-(double)(idle.Value-lastIdle)/(total-lastTotal)),s.CpuThreshold,"本机 · "+clock);
     else d["cpu"]=new Metric("采样中","本机 · "+clock);
     lastTotal=total;lastIdle=idle.Value;
    }
    var mem=new MEM();mem.Length=(uint)Marshal.SizeOf(typeof(MEM));if(GlobalMemoryStatusEx(ref mem)&&mem.TotalPhysical>0)d["memory"]=Percent(100.0*(mem.TotalPhysical-mem.AvailablePhysical)/mem.TotalPhysical,s.MemoryThreshold,"本机 · "+clock);
    try{var drive=new DriveInfo(Path.GetPathRoot(Environment.SystemDirectory));if(drive.TotalSize>0)d["disk"]=Percent(100.0*(drive.TotalSize-drive.AvailableFreeSpace)/drive.TotalSize,s.DiskThreshold,"本机 "+drive.Name+" · "+clock);}catch(IOException){}
    localCache=new Dictionary<string,Metric>{{"cpu",d["cpu"]},{"memory",d["memory"]},{"disk",d["disk"]}};localAt=elapsed;
   }
   Dictionary<string,object> snap=null;
   try{snap=Store.Object(Path.Combine(home,"hud-status.json"));}catch(IOException){}catch(ArgumentException){}catch(InvalidOperationException){}
   double? sampled=Store.Num(snap,"sampledAt");bool fresh=Store.Num(snap,"schema")==1&&Fresh(sampled,now,45);
   d["pocket"]=fresh?new Metric("在线","本地节点 · "+TimeText(sampled)):new Metric("未确认","本地心跳 · "+TimeText(sampled));
   var jobs=Store.Obj(snap,"jobs");
   if(fresh&&jobs!=null){
    var n=Store.Num(jobs,"running");var a=Store.Num(jobs,"waiting_approval");var q=Store.Num(jobs,"waiting_quota");var pending=Store.Num(jobs,"queued");
    if(new[]{n,a,q,pending}.All(x=>x.HasValue&&x>=0&&x<=100000))d["agent"]=new Metric(a>0?"待批准 "+a:q>0?"待额度 "+q:n>0?"运行 "+n:pending>0?"队列 "+pending:"空闲","仅本 Pocket 队列 · "+TimeText(sampled),null,a>0||q>0,true);
   }
   var quota=Store.Obj(snap,"quota");var qs=Store.Num(quota,"sampledAt");var remain=Store.Num(quota,"remaining");var reset=Store.Num(quota,"resetsAt");
   d["quota"]=fresh&&Fresh(qs,now,180)&&reset.HasValue&&reset.Value>now&&remain.HasValue&&remain>=0&&remain<=100
    ?new Metric(String.Format("{0:0}%",remain),"官方 5h · 重置 "+TimeText(reset)+" · "+TimeText(qs),remain,remain<=5)
    :new Metric("未知","官方额度 · "+TimeText(qs));
   var c=Store.Obj(snap,"codex");var cs=Store.Num(c,"sampledAt");var running=Store.Num(c,"running");var approval=Store.Num(c,"approval");var input=Store.Num(c,"input");var unknown=Store.Num(c,"unknown");
   if(fresh&&Fresh(cs,now,180)&&new[]{running,approval,input,unknown}.All(x=>x.HasValue&&x>=0&&x<=100000&&x==Math.Floor(x.Value))){
    bool complete=Store.Flag(c,"complete")&&unknown==0;string detail="当前授权工作区 · "+TimeText(cs)+(complete?"":" · 部分");
    d["codex_running"]=new Metric(complete?running.Value.ToString("0"):running>0?"≥"+running.Value.ToString("0"):"未知",detail);
    var waiting=approval+input;d["codex_waiting"]=new Metric(complete?waiting.Value.ToString("0"):waiting>0?"≥"+waiting.Value.ToString("0"):"未知","审批 "+approval.Value.ToString("0")+" / 输入 "+input.Value.ToString("0")+" · "+TimeText(cs)+(complete?"":" · 部分"),null,waiting>0,complete);
   }
   var week=Store.Obj(snap,"weeklyQuota");var ws=Store.Num(week,"sampledAt");var wr=Store.Num(week,"remaining");var we=Store.Num(week,"resetsAt");
   if(fresh&&Fresh(ws,now,180)&&we.HasValue&&we.Value>now&&we.Value<253402300799999d&&wr.HasValue&&wr>=0&&wr<=100)d["quota_week"]=new Metric(String.Format("{0:0}%",wr),"官方周额度 · 重置 "+new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc).AddMilliseconds(we.Value).ToLocalTime().ToString("MM/dd HH:mm")+" · "+TimeText(ws),wr,wr<=5);
   if((!synthetic||allowSyntheticAws)&&s.AwsMonitoringEnabled())ReadActiveAws(s,d,now,force);else activeAws.Request(s,false,false);return d;
  }
  public void InvalidateLocal(){localCache=null;localAt=0;}
  public void DisableActive(Settings s){activeAws.Request(s,false,false);}
  public void ReadActiveAws(Settings s,Dictionary<string,Metric>d,double now,bool force){
   bool selected=s.Pinned.Any(k=>k.StartsWith("aws_"));activeAws.Request(s,selected,force);
   var config=new AwsConfig(s.AwsProfile,s.AwsRegion,s.AwsInstance);if(!config.Valid()){d["aws_state"]=new Metric("配置无效","请配置AWS官方CLI");return;}
   var sample=activeAws.Latest;var credit=activeAws.Credit;
   if(sample==null){d["aws_state"]=new Metric(activeAws.Busy?"采样中":"未采样","可选AWS实时");}
   else if(Fresh(sample.At,now,Math.Max(90,s.AwsRefreshSeconds*2))){
    string source="AWS实时 · "+TimeText(sample.At);d["aws_state"]=new Metric(sample.Error.Length>0?(sample.Error.Contains("授权")||sample.Error.Contains("权限")?"需授权":"未确认"):sample.State=="running"?"运行中":sample.State=="stopped"?"已停止":sample.State,sample.Error.Length>0?sample.Error+" · "+TimeText(sample.At):source,null,sample.Error.Length>0,sample.Error.Length==0&&!String.IsNullOrEmpty(sample.State)&&sample.State!="未知");
    d["aws_health"]=new Metric(sample.Health.Length>0?sample.Health:"未知",source);
    if(sample.Error.Length==0){d["aws_cpu"]=Percent(sample.Cpu,s.AwsCpuThreshold,source);d["aws_memory"]=Percent(sample.Memory,s.AwsMemoryThreshold,source);d["aws_disk"]=Percent(sample.Disk,s.AwsDiskThreshold,source);d["aws_swap"]=sample.SwapAbsent?new Metric("无 Swap",source,null,false,true):Percent(sample.Swap,s.AwsSwapThreshold,source);d["aws_workbuddy"]=new Metric(sample.WorkBuddy,source+" · 固定服务名");d["aws_codex"]=new Metric(sample.Codex,source+" · 非任务状态");if(sample.Uptime.HasValue){var u=TimeSpan.FromSeconds(sample.Uptime.Value);d["aws_uptime"]=new Metric(String.Format("{0}d {1}h",(int)u.TotalDays,u.Hours),source);}}
   }else d["aws_state"]=new Metric("数据过期","AWS实时 · "+TimeText(sample.At));
   if(s.Pinned.Contains("aws_credit")||s.Pinned.Contains("aws_expiry")){
    string source="AWS官方赠金 · "+TimeText(credit==null?(double?)null:credit.At),state=null,detail=source;
    if(credit==null)state=activeAws.Busy?"读取中":"未读取";
    else if(!Fresh(credit.At,now,7*3600))state="数据过期";
    else if(credit.Error.Length>0){state=credit.Error.Contains("授权")||credit.Error.Contains("权限")?"未授权":"读取失败";detail=credit.Error+" · "+TimeText(credit.At);}
    if(state!=null){d["aws_credit"]=new Metric(state,detail);d["aws_expiry"]=new Metric(state,detail);}
    else{
     string planState=credit.PlanState(now);bool expired=planState=="已过期";
     string expiryValue=expired||credit.Status=="NOT_STARTED"?planState:
      credit.Status!="ACTIVE"||credit.ExpiryInvalid||(credit.Plan!="PAID"&&!credit.ExpiryAt.HasValue)?"未确认":
      credit.Expiry.Length>0?credit.Expiry:"未提供";
     bool caution=expired||credit.Status!="ACTIVE"||expiryValue=="未确认";
     string shownStatus=planState+(credit.Status=="ACTIVE"&&expiryValue=="未确认"?" · 到期未确认":"");
     string creditDetail=shownStatus+" · "+credit.Plan+" · "+source+(credit.AmountInvalid?" · 返回字段异常":"");
     string expiryDetail=planState+(credit.ExpiryTimestamp.Length>0?" · "+credit.ExpiryTimestamp:"")+" · "+source+(credit.ExpiryInvalid?" · 返回字段异常":"");
     d["aws_credit"]=new Metric(credit.Amount.HasValue?String.Format("USD {0:0.00}",credit.Amount):credit.AmountInvalid?"未确认":"未提供",creditDetail,null,false,false,caution);
     d["aws_expiry"]=new Metric(expiryValue,expiryDetail,null,false,false,caution);
    }
   }
  }
  public void ReadAws(Settings s,Dictionary<string,Metric>d,double now){
   if(String.IsNullOrWhiteSpace(s.AwsSnapshot)){d["aws_state"]=new Metric("未接入","可选 AWS 快照");return;}
   try{
    string file=Path.GetFullPath(s.AwsSnapshot);
    if(file.StartsWith(@"\\")||!File.Exists(file)||new FileInfo(file).Length>65536||(File.GetAttributes(file)&FileAttributes.ReparsePoint)!=0)throw new IOException();
    var raw=Store.Object(file);double stamp=(File.GetLastWriteTimeUtc(file)-new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc)).TotalMilliseconds;
    var date="本地快照 · "+TimeText(stamp);bool fresh=Fresh(stamp,now,Math.Max(120,s.RefreshSeconds*2))&&Store.Flag(raw,"Fresh");
    if(!fresh){d["aws_state"]=new Metric("过期/不完整",date);return;}
    string state=Store.Str(raw,"State");d["aws_state"]=new Metric(state=="running"?"运行中":state=="stopped"?"已停止":"未知",date,null,false,state=="running"||state=="stopped");
    foreach(var p in new[]{new[]{"aws_cpu","Cpu"},new[]{"aws_memory","Mem"},new[]{"aws_disk","Disk"},new[]{"aws_swap","Swap"}})d[p[0]]=Percent(Store.Num(raw,p[1]),s.AwsThreshold,date);
    string credit=Store.Str(raw,"Credit");
    if(credit.StartsWith("$",StringComparison.Ordinal)&&credit.Length<40)d["aws_credit"]=new Metric(credit,date);
   }catch(IOException){d["aws_state"]=new Metric("快照不可读","可选 AWS · 无新请求");}catch(UnauthorizedAccessException){d["aws_state"]=new Metric("快照不可读","可选 AWS · 无新请求");}catch(ArgumentException){d["aws_state"]=new Metric("快照格式无效","可选 AWS · 无新请求");}catch(InvalidOperationException){d["aws_state"]=new Metric("快照格式无效","可选 AWS · 无新请求");}catch(NotSupportedException){d["aws_state"]=new Metric("快照路径不支持","可选 AWS · 无新请求");}
  }
 }
 public partial class HudForm:Form {
  // Directly ported from the owner's AWS Monitor v1.5.0 ThemedForm.Palette(false).
  Color Bg,Card,Track,Muted,Ink,Accent,Warning,Red,Edge,Pressed;
  void Palette(bool light,string key,string customBg,string customAccent){
   var p=PocketPalette.For(light,key,customBg,customAccent);Bg=p.Bg;Card=p.Surface;Track=p.Track;Muted=p.Muted;Ink=p.Ink;Accent=p.AccentInk;Warning=p.Warning;Red=p.Red;Edge=p.Edge;Pressed=p.Pressed;
  }
  readonly string config;readonly Settings settings;readonly Sampler sampler;readonly bool test;readonly Func<Settings,bool,Dictionary<string,Metric>> sample;
  readonly NotifyIcon tray;readonly System.Windows.Forms.Timer timer,hover=new System.Windows.Forms.Timer{Interval=50},motion=new System.Windows.Forms.Timer{Interval=15};
  readonly ToolTip tips=new ToolTip();
  readonly Detail pane;
  readonly Font title=new Font("Microsoft YaHei UI",12,FontStyle.Bold),number=new Font("Segoe UI",12,FontStyle.Bold),small=new Font("Microsoft YaHei UI",9),bold=new Font("Microsoft YaHei UI",10,FontStyle.Bold),label=new Font("Segoe UI",9,FontStyle.Bold),digits=new Font("Segoe UI",11,FontStyle.Bold);
  readonly System.Diagnostics.Stopwatch clock=System.Diagnostics.Stopwatch.StartNew();
  Dictionary<string,Metric> values=new Dictionary<string,Metric>();
  bool quitting,busy,pending,dragging,moved,suppress,wanted,inside;
  int generation,offset,capacity;long since,start;double from;string stamp="等待采样";readonly AlertGate alertGate=new AlertGate();
  Point grab,anchor;
  string[] rows,summary;
  bool pocketPinned;int compactOffset,compactCapacity;
  int CompactFooter{get{return 32+40*compactCapacity;}}
  // The Monitor uses logical 96-dpi dimensions, not pixel fonts or arbitrary cards.
  readonly float scale;
  readonly int W,D,H,DH,GAP,Pad;
  Bitmap pillFrame,detailFrame;bool pillPending,detailPending,rendering,applying;double paneOpacity;
  readonly Dictionary<Button,Bitmap> buttonFrames=new Dictionary<Button,Bitmap>();
  int Px(int n){return (int)Math.Round(n*scale);}
  Rectangle Box(int x,int y,int w,int h){return new Rectangle(Pad+Px(x),Pad+Px(y),Px(w),Px(h));}
  int LogicalWidth {get{return (int)Math.Round(W/scale);}}
  readonly Button pin,chooseButton,awsButton;
  const int WS_EX_TOOLWINDOW=0x80,WS_EX_APPWINDOW=0x40000;
  sealed class Detail:Form{
   public Detail(Color bg){DoubleBuffered=true;FormBorderStyle=FormBorderStyle.None;ShowInTaskbar=false;BackColor=bg;StartPosition=FormStartPosition.Manual;AutoScaleMode=AutoScaleMode.None;Text="Pocket 状态详情";}
   protected override bool ShowWithoutActivation{get{return true;}}
   protected override CreateParams CreateParams{get{var cp=base.CreateParams;cp.ExStyle=(cp.ExStyle|0x08080000|WS_EX_TOOLWINDOW)&~WS_EX_APPWINDOW;return cp;}}
  }
  protected override bool ShowWithoutActivation{get{return true;}}
  protected override CreateParams CreateParams{get{var cp=base.CreateParams;cp.ExStyle=(cp.ExStyle|0x80000|WS_EX_TOOLWINDOW)&~WS_EX_APPWINDOW;return cp;}}
  public HudForm(string home,Settings settings,bool synthetic,Sampler source=null,Func<Settings,bool,Dictionary<string,Metric>> sampleOverride=null){
   using(var g=Graphics.FromHwnd(IntPtr.Zero))scale=g.DpiX/96f;
   W=Math.Max(Px(100),Px(56)+TextRenderer.MeasureText("100%",digits,Size.Empty,TextFormatFlags.NoPadding).Width);
   D=Px(384);DH=Px(460);H=Px(48);GAP=Px(8);Pad=Px(8);
   sampler=source??new Sampler();this.settings=settings;test=synthetic;Palette(settings.LightTheme,settings.ThemeAccent,settings.LightTheme?settings.CustomLightBg:settings.CustomDarkBg,settings.LightTheme?settings.CustomLightAccent:settings.CustomDarkAccent);pane=new Detail(Bg);PocketIcons.Apply(this);PocketIcons.Apply(pane);sample=sampleOverride??((options,force)=>sampler.Read(options,home,test,force));config=Path.Combine(home,"hud-settings.json");
   Text="Pocket 状态中心";BackColor=Bg;ForeColor=Ink;FormBorderStyle=FormBorderStyle.None;AutoScaleMode=AutoScaleMode.None;TopMost=settings.Topmost;ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;DoubleBuffered=true;
   var area=Screen.PrimaryScreen.WorkingArea;
   Location=settings.X==int.MinValue?new Point(area.Right-W-Pad-Px(14),area.Bottom-Px(84)-Pad-Px(14)):new Point(settings.X-Pad,settings.Y-Pad);
   Invalidated+=(o,e)=>QueueFrame(false);pane.Invalidated+=(o,e)=>QueueFrame(true);
   pane.FormClosing+=(o,e)=>{if(e.CloseReason==CloseReason.UserClosing&&!quitting){e.Cancel=true;if(!settings.Collapsed)ToggleExpanded();else{Suppress();Reveal(false);}}};
   pane.MouseWheel+=(o,e)=>ScrollRows(-Math.Sign(e.Delta));
   MouseWheel+=(o,e)=>ScrollCompact(-Math.Sign(e.Delta));
   ActionButton("\ue72c",0,"立即刷新",()=>RefreshData(true));
   pin=ActionButton("\ue718",1,"固定或收起",ToggleExpanded);
   ActionButton("\ue713",2,"选择指标和排序",EditSettings);
   ActionButton("\ue921",3,"隐藏到托盘",HideHud);
   chooseButton=WideButton("电脑状态设置",20,()=>EditSettings(0));awsButton=WideButton("Codex 状态设置",196,()=>EditSettings(settings.AwsMonitoringEnabled()?2:1));PreviewTheme(settings.LightTheme);
   MouseDown+=(o,e)=>{if(e.Button!=MouseButtons.Left)return;dragging=Capture=true;moved=false;grab=Cursor.Position;anchor=Location;};
   MouseMove+=(o,e)=>{if(!dragging)return;var p=Cursor.Position;int x=p.X-grab.X,y=p.Y-grab.Y;if(!moved&&Math.Abs(x)+Math.Abs(y)<5)return;moved=true;Location=new Point(anchor.X+x,anchor.Y+y);Place();};
   MouseUp+=(o,e)=>{if(!dragging)return;dragging=Capture=false;if(!moved){if(compactCapacity<summary.Length&&Box(0,CompactFooter+24,LogicalWidth,28).Contains(e.Location))ScrollCompact(compactOffset+compactCapacity>=summary.Length?-compactOffset:compactCapacity);else ToggleExpanded();}else{settings.X=Left+Pad;settings.Y=Top+Pad;Save();}};
   hover.Tick+=(o,e)=>{if(!Visible||dragging||!Enabled)return;var p=Cursor.Position;HoverAt(Bounds.Contains(p)||(pane.Visible&&pane.Bounds.Contains(p)),clock.ElapsedMilliseconds);};
   motion.Tick+=(o,e)=>Animate();
   var menu=new ContextMenuStrip();menu.Items.Add("显示 / 隐藏",null,(o,e)=>Toggle());menu.Items.Add("展开 / 收起",null,(o,e)=>ToggleExpanded());menu.Items.Add("立即刷新",null,(o,e)=>RefreshData(true));menu.Items.Add("编辑固定指标",null,(o,e)=>EditSettings());menu.Items.Add("云服务器设置…",null,(o,e)=>EditAws());menu.Items.Add("通知与告警…",null,(o,e)=>EditSettings(3));var pauseItem=menu.Items.Add("暂时静音告警",null,(o,e)=>{if(!settings.Alerts||!settings.WindowsNotifications)return;settings.AlertMutedUntil=Store.Epoch()+settings.AlertMuteMinutes*60000.0;Save();});var resumeItem=menu.Items.Add("恢复告警",null,(o,e)=>{settings.AlertMutedUntil=0;Save();CheckAlerts();});var terminalItem=menu.Items.Add("打开云服务器终端",null,(o,e)=>OpenAwsShortcut(settings.AwsTerminal,"Connect-Cloud-Terminal.cmd"));var buddyItem=menu.Items.Add("打开云端 WorkBuddy",null,(o,e)=>OpenAwsShortcut(settings.AwsBuddy,"Open-Cloud-WorkBuddy.cmd"));var loginItem=menu.Items.Add("重新授权 AWS（CLI）",null,(o,e)=>OpenAwsLogin());menu.Opening+=(o,e)=>{bool enabled=settings.Alerts&&settings.WindowsNotifications,muted=settings.AlertMutedUntil>Store.Epoch();pauseItem.Text=!settings.Alerts?"告警已关闭":!settings.WindowsNotifications?"Windows 通知已关闭":(muted?"重新静音 ":"静音告警 ")+settings.AlertMuteMinutes+" 分钟";pauseItem.Enabled=enabled;resumeItem.Enabled=muted;resumeItem.Text=muted?(enabled?"恢复告警":"清除静音")+"（静音至 "+Store.AlertMuteEnd(settings.AlertMutedUntil)+"）":"恢复告警";terminalItem.Visible=buddyItem.Visible=loginItem.Visible=settings.AwsMonitoringEnabled();terminalItem.Enabled=SettingsForm.ValidShortcut(settings.AwsTerminal,"Connect-Cloud-Terminal.cmd");buddyItem.Enabled=SettingsForm.ValidShortcut(settings.AwsBuddy,"Open-Cloud-WorkBuddy.cmd");loginItem.Enabled=new AwsConfig(settings.AwsProfile,settings.AwsRegion,settings.AwsInstance).Valid();};menu.Items.Add("退出状态中心（不停止 Pocket）",null,(o,e)=>{settings.Enabled=false;Save();quitting=true;Close();});
   tray=new NotifyIcon{Icon=PocketIcons.Tray,Text="Pocket 状态中心",Visible=!test,ContextMenuStrip=menu};tray.DoubleClick+=(o,e)=>Toggle();InitializeUpdates(home,menu);timer=new System.Windows.Forms.Timer{Interval=5000};timer.Tick+=(o,e)=>RefreshData();
   ContextMenuStrip=menu;
   FormClosing+=(o,e)=>{if(!quitting&&!test&&e.CloseReason==CloseReason.UserClosing){e.Cancel=true;HideHud();}else{timer.Stop();hover.Stop();motion.Stop();sampler.DisableActive(settings);tray.Visible=false;}};
   Shown+=(o,e)=>{Rebuild();RenderNow(false);RefreshData();if(settings.Hidden&&!test)Hide();else Reveal(!settings.Collapsed,false);if(!test){timer.Start();hover.Start();}};
   KeyPreview=pane.KeyPreview=true;KeyDown+=KeysDown;pane.KeyDown+=KeysDown;
   Rebuild();
  }
  public void PreviewTheme(bool light){PreviewTheme(light,settings.ThemeAccent);}
  public void PreviewTheme(bool light,string key){PreviewTheme(light,key,light?settings.CustomLightBg:settings.CustomDarkBg,light?settings.CustomLightAccent:settings.CustomDarkAccent);}
  public void PreviewTheme(bool light,string key,string customBg,string customAccent){
   Palette(light,key,customBg,customAccent);BackColor=Bg;ForeColor=Ink;pane.BackColor=Bg;pane.ForeColor=Ink;
   foreach(Button b in pane.Controls){
    bool wide=b==chooseButton||b==awsButton;b.BackColor=wide?Card:Bg;b.ForeColor=Ink;
    b.FlatAppearance.MouseOverBackColor=Track;b.FlatAppearance.MouseDownBackColor=Pressed;
    b.FlatAppearance.BorderSize=wide&&light?1:0;b.FlatAppearance.BorderColor=Edge;
   }
   pin.ForeColor=settings.Collapsed?Ink:Accent;
   foreach(var entry in buttonFrames)entry.Value.Dispose();buttonFrames.Clear();
   Invalidate();pane.Invalidate();if(Visible)RenderNow(false);if(pane.Visible)RenderNow(true);
  }
  protected override void Dispose(bool disposing){
   if(disposing){foreach(var entry in buttonFrames)entry.Value.Dispose();buttonFrames.Clear();if(pillFrame!=null)pillFrame.Dispose();if(detailFrame!=null)detailFrame.Dispose();pane.Dispose();tray.Dispose();tips.Dispose();timer.Dispose();motion.Dispose();hover.Dispose();small.Dispose();bold.Dispose();digits.Dispose();title.Dispose();number.Dispose();label.Dispose();}
   base.Dispose(disposing);
  }
  void KeysDown(object sender,KeyEventArgs e){
   if(e.KeyCode==Keys.F5)RefreshData(true);
   else if(e.Control&&e.KeyCode==Keys.Oemcomma)EditSettings();
   else if(e.KeyCode==Keys.Escape){if(!settings.Collapsed)ToggleExpanded();else{Suppress();Reveal(false);}}
   else if(sender==this&&e.KeyCode==Keys.Space)ToggleExpanded();
   else if(e.KeyCode==Keys.PageDown||e.KeyCode==Keys.PageUp){int sign=e.KeyCode==Keys.PageDown?1:-1;if(sender==this)ScrollCompact(sign*compactCapacity);else ScrollRows(sign*capacity);}
   else return;
   e.Handled=true;
  }
  Button ActionButton(string text,int n,string caption,Action action){
   var b=new RoundedButton{Text=text,Bounds=Box(232+36*n,16,32,32),FlatStyle=FlatStyle.Flat,ForeColor=Ink,BackColor=Bg,Font=new Font("Segoe MDL2 Assets",11),AccessibleName=caption,Cursor=Cursors.Hand,UseVisualStyleBackColor=false};
   b.FlatAppearance.BorderSize=0;b.FlatAppearance.MouseOverBackColor=Track;b.FlatAppearance.MouseDownBackColor=Pressed;tips.SetToolTip(b,caption);b.Click+=(o,e)=>action();b.Invalidated+=(o,e)=>ButtonChanged(b);pane.Controls.Add(b);return b;
  }
  Button WideButton(string text,int x,Action action){
   // Same MakeButton style and 168x36 logical bounds as Monitor's lower actions.
   var b=new RoundedButton{Text=text,Bounds=Box(x,372,168,36),FlatStyle=FlatStyle.Flat,BackColor=Card,ForeColor=Ink,Font=new Font("Microsoft YaHei UI",9),Cursor=Cursors.Hand,UseVisualStyleBackColor=false,AccessibleName=text};
   b.FlatAppearance.BorderSize=0;b.FlatAppearance.MouseOverBackColor=Track;b.FlatAppearance.MouseDownBackColor=Pressed;b.Click+=(o,e)=>action();b.Invalidated+=(o,e)=>ButtonChanged(b);pane.Controls.Add(b);return b;
  }
  void Save(){if(test)return;try{Store.Save(config,settings);}catch(IOException){Notice("配置保存失败");}catch(UnauthorizedAccessException){Notice("配置保存失败");}}
  void Toggle(){if(Visible)HideHud();else ShowHud();}
  public void ShowHud(){settings.Hidden=false;Show();RenderNow(false);Reveal(!settings.Collapsed,false);Save();}
  void HideHud(){settings.Hidden=true;Reveal(false,false);Hide();Save();}
  void Suppress(){suppress=true;inside=true;}
  public void ToggleExpanded(){settings.Collapsed=!settings.Collapsed;if(settings.Collapsed)Suppress();Reveal(!settings.Collapsed);Save();}
  void HoverAt(bool over,long now){
   if(inside!=over){inside=over;since=now;if(!over)suppress=false;}
   if(settings.Collapsed&&!suppress&&over!=wanted&&now-since>=(over?220:320))Reveal(over);
  }
  void Reveal(bool open,bool animate=true){
   Invalidate(Box(0,0,LogicalWidth,32));Invalidate(Box(0,CompactFooter,LogicalWidth,52));
   if(wanted!=open||pane.Visible)pane.Invalidate();wanted=open;pin.ForeColor=settings.Collapsed?Ink:Accent;
   if(open&&!pane.Visible){Place(false);paneOpacity=0;pane.Show(this);Place(false);RenderNow(true);}
   from=paneOpacity;start=clock.ElapsedMilliseconds;
   if(animate&&pane.Visible&&SystemInformation.IsMenuAnimationEnabled)motion.Start();
   else Finish();
  }
  void Finish(){motion.Stop();paneOpacity=wanted?1:0;if(pane.Visible)SubmitCached(true);if(!wanted)pane.Hide();}
  void Animate(){
   double t=(clock.ElapsedMilliseconds-start)/170.0;
   if(t>=1){Finish();return;}
   paneOpacity=from+((wanted?1:0)-from)*(1-Math.Pow(1-t,3));SubmitCached(true);
  }
  static int Fit(int x,int a,int b){return Math.Max(a,Math.Min(x,b));}
  void Place(bool clampAnchor=true){
   var a=Screen.FromRectangle(Bounds).WorkingArea;
   if(FitCompact(a))Invalidate();
   if(clampAnchor)Location=new Point(Fit(Left,a.Left,a.Right-Width),Fit(Top,a.Top,a.Bottom-Height));
   // Four large Monitor metric rows, additional pinned metrics use the lower summary rows.
   int h=Math.Min(DH,a.Height-2*Pad);
   capacity=Math.Min(rows.Length,Math.Max(1,Math.Min(7,4+Math.Max(0,(h-Px(370))/Px(24)))));
   chooseButton.Visible=awsButton.Visible=h>=Px(420);
   if(h<Px(320))capacity=Math.Min(rows.Length,Math.Max(1,(h-Px(122))/H));
   offset=Fit(offset,0,rows.Length-capacity);
   int x=Left-a.Left>=D+GAP||a.Right-Right<D+GAP?Left-D-GAP:Left+W+GAP;
   if(pane.Height!=h+2*Pad||pane.Width!=D+2*Pad)pane.Size=new Size(D+2*Pad,h+2*Pad);
   pane.Location=new Point(Fit(x,a.Left,a.Right-pane.Width),Fit(Top,a.Top,a.Bottom-pane.Height));
  }
  // Preserve full logical rows; only constrain the viewport to the work area.
  bool FitCompact(Rectangle area){
   int available=Math.Max(0,area.Height-2*Pad);
   int next=Math.Min(summary.Length,Math.Max(0,(available-Px(84))/Px(40)));
   while(next>0&&Px(84+40*next)>available)next--;
   var size=new Size(W+2*Pad,Math.Min(area.Height,Px(84+40*next)+2*Pad));
   bool changed=compactCapacity!=next||Size!=size;
   compactCapacity=next;compactOffset=Fit(compactOffset,0,summary.Length-compactCapacity);
   if(Size!=size)Size=size;
   return changed;
  }
  void ScrollCompact(int delta){int next=Fit(compactOffset+delta,0,summary.Length-compactCapacity);if(next!=compactOffset){compactOffset=next;Invalidate();RenderNow(false);}}
  void ScrollRows(int delta){int next=Fit(offset+delta,0,rows.Length-capacity);if(next!=offset){offset=next;pane.Invalidate();}}
  public void Rebuild(){
   var selected=settings.Order.Where(k=>settings.Pinned.Contains(k)&&(!k.StartsWith("aws_")||settings.AwsMonitoringEnabled())).ToArray();
   awsButton.Text=settings.AwsMonitoringEnabled()?"云服务器设置":"Codex 状态设置";
   summary=Tiles.CompactKeys(selected);
   pocketPinned=selected.Contains("pocket");
   rows=summary;
   var area=Screen.FromPoint(Location).WorkingArea;
   compactOffset=0;FitCompact(area);
   if(settings.X==int.MinValue)Location=new Point(area.Right-W-Pad-Px(14),area.Bottom-Height-Px(6));
   offset=0;Place();Invalidate();pane.Invalidate();
  }
  // Same rounded path as AWS Monitor's PanelForm.RoundPath.
  static GraphicsPath PathFor(Rectangle box,int radius){
   int r=Math.Min(radius,Math.Min(box.Width,box.Height)/2),x=box.X,y=box.Y,w=box.Width,h=box.Height;
   var path=new GraphicsPath();if(r<1){path.AddRectangle(box);return path;}int a=2*r;
   path.AddArc(x,y,a,a,180,90);path.AddArc(x+w-a,y,a,a,270,90);path.AddArc(x+w-a,y+h-a,a,a,0,90);path.AddArc(x,y+h-a,a,a,90,90);path.CloseFigure();return path;
  }
  // Original Monitor uses a premultiplied per-pixel alpha frame, not a window Region.
  void Frame(Graphics g,Form f,int radius){
   g.SmoothingMode=SmoothingMode.AntiAlias;
   using(var p=PathFor(new Rectangle(Pad,Pad,f.Width-2*Pad-1,f.Height-2*Pad-1),radius))
   using(var pen=new Pen(Edge))g.DrawPath(pen,p);
  }
  void PaintSurface(Graphics g,TextureBrush brush,Rectangle box,int radius){
   int r=Px(radius);
   for(int i=6;i>=1;i--){
    var edge=Rectangle.Inflate(box,Px(i),Px(i));edge.Y+=Px(2);
    using(var shade=new SolidBrush(Color.FromArgb(8-i,0,0,0)))
    using(var path=PathFor(edge,r+Px(i)))g.FillPath(shade,path);
   }
   using(var path=PathFor(box,r))g.FillPath(brush,path);
  }
  [DllImport("user32.dll",SetLastError=true)]static extern bool UpdateLayeredWindow(IntPtr hwnd,IntPtr dst,ref Point pos,ref Size size,IntPtr src,ref Point start,uint key,ref uint blend,uint flags);
  [DllImport("gdi32.dll")]static extern IntPtr CreateCompatibleDC(IntPtr dc);
  [DllImport("gdi32.dll")]static extern IntPtr SelectObject(IntPtr dc,IntPtr obj);
  [DllImport("gdi32.dll")]static extern bool DeleteObject(IntPtr obj);
  [DllImport("gdi32.dll")]static extern bool DeleteDC(IntPtr dc);
  void QueueFrame(bool details){
   var f=details?(Form)pane:this;
   if(quitting||rendering||applying||!f.IsHandleCreated||!f.Visible||IsDisposed)return;
   if(details?detailPending:pillPending)return;
   if(details)detailPending=true;else pillPending=true;
   BeginInvoke((Action)(()=>{if(details)detailPending=false;else pillPending=false;if(!quitting&&!IsDisposed)RenderNow(details);}));
  }
  void ButtonChanged(Button b){
   if(rendering)return;
   Bitmap old;if(buttonFrames.TryGetValue(b,out old)){buttonFrames.Remove(b);old.Dispose();}
   QueueFrame(true);
  }
  void PaintButtons(Graphics g,Form f){
   foreach(Button b in f.Controls)if(b.Visible){
    Bitmap cached;
    if(!buttonFrames.TryGetValue(b,out cached)){
     cached=new Bitmap(b.Width,b.Height,System.Drawing.Imaging.PixelFormat.Format24bppRgb);
     b.DrawToBitmap(cached,new Rectangle(Point.Empty,b.Size));buttonFrames[b]=cached;
    }
    g.DrawImageUnscaled(cached,b.Left,b.Top);
   }
  }
  Bitmap RenderFrame(bool details){
   var f=details?(Form)pane:this;
   var result=new Bitmap(f.Width,f.Height,System.Drawing.Imaging.PixelFormat.Format32bppPArgb);
   using(var content=new Bitmap(f.Width,f.Height,System.Drawing.Imaging.PixelFormat.Format24bppRgb)){
    using(var g=Graphics.FromImage(content)){
     g.Clear(Bg);g.SmoothingMode=SmoothingMode.AntiAlias;
     if(details)DrawPane(g,new Rectangle(Point.Empty,f.Size));else DrawPill(g,new Rectangle(Point.Empty,f.Size));
     if(details)PaintButtons(g,f);
    }
    using(var g=Graphics.FromImage(result))using(var brush=new TextureBrush(content)){
     g.SmoothingMode=SmoothingMode.AntiAlias;g.PixelOffsetMode=PixelOffsetMode.Half;
     PaintSurface(g,brush,new Rectangle(Pad,Pad,f.Width-2*Pad,f.Height-2*Pad),details?16:24);
    }
   }
   return result;
  }
  void RenderNow(bool details){
   var f=details?(Form)pane:this;
   if(quitting||rendering||!f.Visible||!f.IsHandleCreated||f.Width<=2*Pad||f.Height<=2*Pad)return;
   rendering=true;
   try{
    var frame=RenderFrame(details);
    if(details){if(detailFrame!=null)detailFrame.Dispose();detailFrame=frame;}
    else{if(pillFrame!=null)pillFrame.Dispose();pillFrame=frame;}
    SubmitCached(details);
   }finally{rendering=false;}
  }
  void SubmitCached(bool details){
   var f=details?(Form)pane:this;var frame=details?detailFrame:pillFrame;
   if(!f.Visible||!f.IsHandleCreated||frame==null)return;
   if(frame.Width!=f.Width||frame.Height!=f.Height){RenderNow(details);return;}
   var pos=f.Location;var size=f.Size;var start=Point.Empty;
   uint blend=0x01000000u|((uint)Math.Round(255*(details?paneOpacity:1))<<16);
   var bitmap=frame.GetHbitmap(Color.FromArgb(0));var dc=CreateCompatibleDC(IntPtr.Zero);var previous=SelectObject(dc,bitmap);
   try{
    if(!UpdateLayeredWindow(f.Handle,IntPtr.Zero,ref pos,ref size,dc,ref start,0,ref blend,2))
     throw new System.ComponentModel.Win32Exception();
   }finally{SelectObject(dc,previous);DeleteObject(bitmap);DeleteDC(dc);}
  }
  void Txt(Graphics g,string t,Font f,Color c,int x,int y,int w,int h,bool right=false){
   // Same text metrics and rendering flags as Monitor.
   TextRenderer.DrawText(g,t,f,Box(x,y,w,h),c,Bg,TextFormatFlags.NoPadding|TextFormatFlags.NoPrefix|TextFormatFlags.SingleLine|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis|(right?TextFormatFlags.Right:TextFormatFlags.Left));
  }
  void Center(Graphics g,string t,Font f,Color c,int x,int y,int w,int h){
   TextRenderer.DrawText(g,t,f,Box(x,y,w,h),c,Bg,TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine|TextFormatFlags.NoPadding|TextFormatFlags.EndEllipsis);
  }
  void Divider(Graphics g,int x,int y,int w){using(var b=new SolidBrush(Edge))g.FillRectangle(b,Box(x,y,w,1));}
  static readonly Metric unknown=new Metric("未知","等待状态更新");
  Metric Get(string k){Metric m;return values.TryGetValue(k,out m)?m:unknown;}
  static bool Missing(Metric m){return m.Value=="未知"||m.Value=="未确认"||m.Value=="未接入"||m.Value=="采样中"||m.Value=="数据过期";}
  static string Short(string key){
   switch(key){case "quota":return "5 小时";case "quota_week":return "本周";case "aws_state":return "AWS 状态";case "aws_workbuddy":return "WorkBuddy";case "aws_codex":return "AWS Codex";case "agent":return "节点任务";case "codex_running":return "运行会话";case "codex_waiting":return "待确认";default:return Tiles.Name(key);}
  }
  // Monitor PanelForm.Symbol / Ring: same 16x16 glyph grid, 28px ring and 2.4px stroke.
  void Symbol(Graphics g,string k,Rectangle box,Color color){
   var state=g.Save();g.TranslateTransform(box.X,box.Y);g.ScaleTransform(box.Width/16f,box.Height/16f);
   using(var p=new Pen(color,1.4f)){
    p.LineJoin=LineJoin.Round;p.StartCap=p.EndCap=LineCap.Round;
    if(k=="cpu"||k=="aws_cpu"){
     g.DrawRectangle(p,3,3,10,10);g.DrawRectangle(p,6,6,4,4);
     for(int a=5;a<=11;a+=3){g.DrawLine(p,a,1,a,3);g.DrawLine(p,a,13,a,15);g.DrawLine(p,1,a,3,a);g.DrawLine(p,13,a,15,a);}
    }else if(k=="memory"||k=="aws_memory"){
     g.DrawRectangle(p,1,4,14,8);for(int a=4;a<=12;a+=4){g.DrawLine(p,a,6,a,9);g.DrawLine(p,a,12,a,14);}
    }else if(k=="disk"||k=="aws_disk"){
     g.DrawPolygon(p,new[]{new Point(1,9),new Point(4,3),new Point(12,3),new Point(15,9),new Point(15,13),new Point(1,13)});g.DrawLine(p,1,9,15,9);g.DrawLine(p,10,11,12,11);
    }else if(k=="aws_swap"){
     g.DrawLines(p,new[]{new Point(2,5),new Point(14,5),new Point(11,2)});g.DrawLines(p,new[]{new Point(14,11),new Point(2,11),new Point(5,14)});
    }else if(k=="quota"){
     g.DrawEllipse(p,1,1,14,14);g.DrawLines(p,new[]{new Point(8,4),new Point(8,8),new Point(11,10)});
    }else if(k=="quota_week"){
     g.DrawRectangle(p,1,3,14,12);g.DrawLine(p,1,7,15,7);g.DrawLine(p,4,1,4,5);g.DrawLine(p,12,1,12,5);g.DrawLine(p,4,11,7,11);
    }else if(k=="agent"){
     for(int a=3;a<=13;a+=5){g.DrawLine(p,1,a,2,a);g.DrawLine(p,5,a,15,a);}
    }else if(k=="codex_waiting"){
     g.DrawEllipse(p,1,1,14,14);g.DrawLine(p,8,4,8,9);g.DrawLine(p,8,12,8,12);
    }else{
     g.DrawLines(p,new[]{new Point(2,4),new Point(6,8),new Point(2,12)});g.DrawLine(p,8,12,14,12);
    }
   }
   g.Restore(state);
  }
  enum MetricState { Missing,Normal,Warning,Alert }
  MetricState Severity(string k,Metric m){
   if(Missing(m))return MetricState.Missing;
   if(m.Alert)return MetricState.Alert;
   if(m.VisualWarning)return MetricState.Warning;
   if(m.Percent.HasValue){
    double v=m.Percent.Value;
    if(k=="quota"||k=="quota_week")return v<=15?MetricState.Warning:MetricState.Normal;
    int t=Limit(k);if(t>0&&v>=t*.82)return MetricState.Warning;
   }
   return MetricState.Normal;
  }
  Color Level(string k,Metric m){
   switch(Severity(k,m)){case MetricState.Missing:return Muted;case MetricState.Alert:return Red;case MetricState.Warning:return Warning;default:return Accent;}
  }
  // Some legal custom palettes make all semantic inks identical. Keep their
  // exact colors, but give an abnormal sample a separate recognizable shape.
  void StatusMark(Graphics g,string k,Metric m,int x,int y){
   var state=Severity(k,m);if(state!=MetricState.Alert&&state!=MetricState.Warning)return;
   var r=Box(x,y,8,10);float cx=r.Left+r.Width/2f,top=r.Top+scale,bottom=r.Bottom-scale;
   using(var pen=new Pen(Ink,Math.Max(1f,1.35f*scale))){
    pen.LineJoin=LineJoin.Round;pen.StartCap=pen.EndCap=LineCap.Round;
    if(state==MetricState.Warning)g.DrawPolygon(pen,new[]{new PointF(cx,top),new PointF(r.Right-scale,bottom),new PointF(r.Left+scale,bottom)});
    else {g.DrawLine(pen,cx,top,cx,top+r.Height*.52f);using(var b=new SolidBrush(Ink))g.FillEllipse(b,cx-scale,bottom-scale,2*scale,2*scale);}
   }
  }
  int Limit(string k){switch(k){case "cpu":return settings.CpuThreshold;case "memory":return settings.MemoryThreshold;case "disk":return settings.DiskThreshold;case "aws_cpu":return settings.AwsCpuThreshold;case "aws_memory":return settings.AwsMemoryThreshold;case "aws_disk":return settings.AwsDiskThreshold;case "aws_swap":return settings.AwsSwapThreshold;default:return 0;}}
  string Value(Metric m){return Missing(m)?"—":m.Value;}
  string CompactValue(Metric m){return Value(m).Replace(" ","");}
  void Ring(Graphics g,string k,Metric m,int i){
   int y=32+40*i;var c=Level(k,m);var box=Box(10,y+6,28,28);
   using(var track=new Pen(Track,2.4f*scale))g.DrawEllipse(track,box);
   if(m.Percent.HasValue&&m.Percent.Value>0)using(var pen=new Pen(c,2.4f*scale)){
    pen.StartCap=pen.EndCap=LineCap.Round;g.DrawArc(pen,box,-90,(float)Math.Min(360,Math.Max(1,m.Percent.Value*3.6)));
   }
   StatusMark(g,k,m,1,y+15);
   Symbol(g,k,Box(16,y+12,16,16),Missing(m)?Muted:Ink);
   var text=CompactValue(m);var rect=new Rectangle(Pad+Px(44),Pad+Px(y),W-Px(56),Px(40));
   var f=TextRenderer.MeasureText(text,digits,Size.Empty,TextFormatFlags.NoPadding).Width<=rect.Width?digits:TextRenderer.MeasureText(text,bold,Size.Empty,TextFormatFlags.NoPadding).Width<=rect.Width?bold:small;
   TextRenderer.DrawText(g,text,f,rect,c==Accent?Ink:c,Bg,
    TextFormatFlags.NoPadding|TextFormatFlags.Right|TextFormatFlags.SingleLine|TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis);
  }
  string State{get{if(!pocketPinned)return settings.Collapsed?"":"固定";return Get("pocket").Value=="在线"?(settings.Collapsed?"在线":"固定"):"等待";}}
  Color StateColor{get{return State=="在线"||State=="固定"?Accent:Muted;}}
  string FooterValue(){
   var alarm=rows.FirstOrDefault(k=>Get(k).Alert);
   if(alarm!=null)return Short(alarm)+" "+Value(Get(alarm));
   if(rows.Contains("codex_waiting")&&!Missing(Get("codex_waiting")))return "待确认 "+Value(Get("codex_waiting"));
   if(pocketPinned)return Get("pocket").Value=="在线"?"节点在线":"待连接";
   return settings.Collapsed?"状态中心":"已固定";
  }
  string Stamp{get{return stamp.StartsWith("更新 ")?stamp.Substring(3):stamp;}}
  void DrawPill(Graphics g,Rectangle clip){
   // Keep the original 40-unit metric rows and adapt the footer to the viewport.
   Frame(g,this,Px(24));
   Txt(g,"Pocket",label,Ink,16,8,42,20);
   Txt(g,State,small,StateColor,58,8,Math.Max(1,LogicalWidth-70),20,true);
   for(int i=0;i<compactCapacity;i++){
    if(!clip.IntersectsWith(Box(0,32+40*i,LogicalWidth,40)))continue;
    string k=summary[compactOffset+i];Ring(g,k,Get(k),i);
   }
   Divider(g,14,CompactFooter,LogicalWidth-28);
   Center(g,FooterValue(),label,rows.Any(k=>Get(k).Alert)?Warning:Ink,4,CompactFooter+4,LogicalWidth-8,20);
   var footer=compactCapacity<summary.Length?(compactOffset+1)+"–"+(compactOffset+compactCapacity)+" / "+summary.Length+"  ↕":Stamp;
   Center(g,footer,small,Muted,4,CompactFooter+24,LogicalWidth-8,20);
  }
  string DisplayName(string k){return k=="quota"?"5h 额度":k=="quota_week"?"周额度":k=="codex_running"?"运行会话":k=="codex_waiting"?"待确认":k=="agent"?"节点任务":k=="pocket"?"节点连接":Short(k);}
  string DetailText(string k,Metric m){
   if(m.Detail=="无可验证数据")return "";
   if(m.Percent.HasValue&&k.StartsWith("quota"))return m.Detail.Split(new[]{" · "},StringSplitOptions.None).FirstOrDefault(x=>x.StartsWith("重置"))??m.Detail;
   return m.Detail;
  }
  // Transplanted Monitor DetailMetric: same heading, value and 340-unit 4px round progress/tick.
  void DetailMetric(Graphics g,int y,string k,Metric m){
   var c=Level(k,m);int threshold=Limit(k);
   StatusMark(g,k,m,9,y+7);
   Txt(g,DisplayName(k),bold,Missing(m)?Muted:Ink,20,y,78,24);
   Txt(g,DetailText(k,m),small,Muted,104,y,threshold>0?146:190,24);
   if(threshold>0)Txt(g,"≥ "+threshold+"%",small,Muted,256,y,42,24,true);
   Txt(g,Value(m),m.Percent.HasValue?number:bold,c==Accent?Ink:c,300,y,64,24,true);
   if(m.Percent.HasValue){
    using(var track=new Pen(Track,4*scale)){
     track.StartCap=track.EndCap=LineCap.Round;var bar=Box(22,y+32,340,0);
     g.DrawLine(track,bar.Left,bar.Top,bar.Right,bar.Top);
     if(m.Percent.Value>0){track.Color=c;g.DrawLine(track,bar.Left,bar.Top,bar.Left+(float)(bar.Width*Math.Min(100,m.Percent.Value)/100),bar.Top);}
     if(threshold>0){int tick=bar.Left+bar.Width*threshold/100;using(var pen=new Pen(Muted,scale))g.DrawLine(pen,tick,bar.Top-Px(4),tick,bar.Top+Px(4));}
    }
   }else Divider(g,22,y+34,340);
  }
  Rectangle DetailRow(int i){
   return i<4?Box(8,80+i*48,357,48):Box(8,288+(i-4)*24,357,24);
  }
  void DrawPane(Graphics g,Rectangle clip){
   Frame(g,pane,Px(16));
   Txt(g,"状态中心",title,Ink,20,12,80,24);
   Txt(g,State,small,StateColor,104,12,92,24);
   Txt(g,"Pocket  /  本机工作站",small,Muted,20,36,204,20);
   Divider(g,20,68,344);
   if(rows.Length==0)Txt(g,"通过设置选择要显示的指标",small,Muted,20,80,344,24);
   for(int i=0;i<capacity;i++){
    if(!clip.IntersectsWith(DetailRow(i)))continue;
    string k=rows[i+offset];var m=Get(k);var c=Level(k,m);
    if(i<4)DetailMetric(g,80+i*48,k,m);
    else{
     int y=288+(i-4)*24;
     StatusMark(g,k,m,9,y+5);
     Txt(g,DisplayName(k),label,Missing(m)?Muted:Ink,20,y,100,20);
     Txt(g,DetailText(k,m),small,Muted,126,y,164,20);
     Txt(g,Value(m),small,c==Accent?Ink:c,294,y,70,20,true);
    }
   }
   if(pane.Height-2*Pad>=Px(320))Divider(g,20,276,344);
   int foot=(int)Math.Round((pane.Height-2*Pad)/scale)-40;
   Divider(g,20,foot,344);
   Txt(g,"采样时间  "+Stamp,small,Muted,20,foot+8,200,24);
   Txt(g,capacity<rows.Length?(offset+1)+"–"+(offset+capacity)+" / "+rows.Length+"  翻页":"每 5 秒刷新",small,Muted,224,foot+8,140,24,true);
  }
  void Notice(string text){
   if(stamp==text)return;stamp=text;
   Invalidate(Box(0,CompactFooter,LogicalWidth,52));pane.Invalidate(new Rectangle(Pad,pane.Height-Pad-Px(40),D,Px(40)));
  }
  void ApplyValues(Dictionary<string,Metric> next,string notice=null){
   bool pillChanged=false,detailChanged=false;applying=true;
   try{
    foreach(string k in pocketPinned?rows.Concat(new[]{"pocket"}):rows){
     var old=Get(k);Metric m;if(!next.TryGetValue(k,out m))m=unknown;
     bool changed=m.Value!=old.Value||m.Alert!=old.Alert||m.VisualWarning!=old.VisualWarning||m.Percent!=old.Percent;
     if(!changed&&old.Detail==m.Detail)continue;
     int i=Array.IndexOf(rows,k)-offset;if(i>=0&&i<capacity){pane.Invalidate(DetailRow(i));detailChanged=true;}
     if(!changed)continue;
     int j=Array.IndexOf(summary,k)-compactOffset;if(j>=0&&j<compactCapacity){Invalidate(Box(0,32+j*40,LogicalWidth,40));pillChanged=true;}
     if(k=="pocket"){Invalidate(Box(0,1,LogicalWidth,31));pane.Invalidate(Box(0,0,384,68));pillChanged=detailChanged=true;}
     if(k=="pocket"||k=="codex_waiting"||old.Alert||m.Alert){Invalidate(Box(0,CompactFooter,LogicalWidth,52));pillChanged=true;}
    }
    values=next;
    if(notice!=null&&stamp!=notice){Notice(notice);pillChanged=detailChanged=true;}
   }finally{applying=false;}
   if(pillChanged)RenderNow(false);if(detailChanged)RenderNow(true);
  }
  public void RefreshData(bool force=false){if(busy){if(force){pending=true;generation++;}return;}busy=true;var copy=settings.Copy();int version=generation;ThreadPool.QueueUserWorkItem(_=>{try{var snapshot=sample(copy,force);Post(()=>{if(version==generation){ApplyValues(snapshot,"更新 "+DateTime.Now.ToString("HH:mm:ss"));CheckAlerts();}Complete();});}catch(Exception){Post(()=>{if(version==generation){ApplyValues(new Dictionary<string,Metric>(),"采样失败");CheckAlerts();}Complete();});}});}
  void Complete(){busy=false;if(pending){pending=false;RefreshData(true);}}
  void Post(Action action){if(!IsDisposed&&IsHandleCreated)try{BeginInvoke(action);}catch(InvalidOperationException){} }
  void CheckAlerts(){if(test)return;var due=alertGate.Due(settings,values,Store.Epoch());if(due.Length>0){lastUpdateTag=null;tray.ShowBalloonTip(5000,"Pocket 状态中心告警",String.Join("、",due.Select(Tiles.Name)),ToolTipIcon.Warning);}}
  void SettingsChanged(){generation++;sampler.DisableActive(settings);if(!settings.AwsMonitoringEnabled())values=values.Where(x=>!x.Key.StartsWith("aws_")).ToDictionary(x=>x.Key,x=>x.Value);Save();Rebuild();RefreshData(true);}
  void EditAws(){EditSettings(2);}
  void OpenAwsShortcut(string file,string expected){if(!SettingsForm.ValidShortcut(file,expected)){MessageBox.Show(this,"未配置有效的本地授权快捷方式");return;}if(MessageBox.Show(this,"打开已配置的本地快捷方式，可能建立远程连接。","Pocket AWS",MessageBoxButtons.YesNo)!=DialogResult.Yes)return;System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(file){UseShellExecute=true,WorkingDirectory=Path.GetDirectoryName(file)});}
  void OpenAwsLogin(){var c=new AwsConfig(settings.AwsProfile,settings.AwsRegion,settings.AwsInstance);string exe=CliAwsRunner.Executable();if(!c.Valid()||exe==null){MessageBox.Show(this,"请先配置且安装 AWS CLI");return;}if(MessageBox.Show(this,"使用官方 AWS CLI 重新授权当前配置，将打开登录流程。","Pocket AWS",MessageBoxButtons.YesNo)!=DialogResult.Yes)return;System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(exe,"sso login --profile "+CliAwsRunner.Quote(c.Profile)){UseShellExecute=true});}
  public void EditSettings(){EditSettings(0);}
  public void EditSettings(int tab){bool old=settings.LightTheme;string oldAccent=settings.ThemeAccent;using(var panel=new SettingsForm(settings,tab,PreviewTheme,Path.GetDirectoryName(config),owner=>CheckVersion(owner,true))){if(panel.ShowDialog(this)==DialogResult.OK){settings.Normalize();TopMost=settings.Topmost;PreviewTheme(settings.LightTheme,settings.ThemeAccent);SettingsChanged();}else PreviewTheme(old,oldAccent);}}
 }
 public sealed partial class DragOrderList:ListBox {
  Color selection=Color.FromArgb(51,76,65),insertion=Color.FromArgb(111,202,161);
  internal void Theme(PocketPalette p){selection=PocketPalette.Mix(p.Surface,p.Accent,.13);if(PocketPalette.Contrast(selection,p.Ink)<4.5)selection=p.Surface;insertion=p.AccentInk;Invalidate();}
  const string DragFormat="PocketHud.PinnedTile";int downIndex=-1,insert=-1;Point mouseDown;bool dragging;
  public event EventHandler OrderChanged;
  public DragOrderList(){AllowDrop=true;DrawMode=DrawMode.OwnerDrawFixed;ItemHeight=27;}
  protected override void OnDrawItem(DrawItemEventArgs e){
   if(e.Index<0||e.Index>=Items.Count)return;bool selected=(e.State&DrawItemState.Selected)!=0;
   using(var bg=new SolidBrush(selected?selection:BackColor))e.Graphics.FillRectangle(bg,e.Bounds);
   TextRenderer.DrawText(e.Graphics,"≡",Font,new Rectangle(e.Bounds.X+5,e.Bounds.Y,20,e.Bounds.Height),ForeColor,TextFormatFlags.VerticalCenter|TextFormatFlags.HorizontalCenter);
   TextRenderer.DrawText(e.Graphics,(e.Index+1)+". "+Items[e.Index],Font,new Rectangle(e.Bounds.X+28,e.Bounds.Y,e.Bounds.Width-32,e.Bounds.Height),ForeColor,TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis);
   using(var pen=new Pen(insertion,2)){if(insert==e.Index)e.Graphics.DrawLine(pen,e.Bounds.Left,e.Bounds.Top+1,e.Bounds.Right,e.Bounds.Top+1);if(insert==Items.Count&&e.Index==Items.Count-1)e.Graphics.DrawLine(pen,e.Bounds.Left,e.Bounds.Bottom-2,e.Bounds.Right,e.Bounds.Bottom-2);}
   if((e.State&DrawItemState.Focus)!=0)e.DrawFocusRectangle();
  }
  protected override void OnMouseDown(MouseEventArgs e){base.OnMouseDown(e);downIndex=e.Button==MouseButtons.Left?IndexFromPoint(e.Location):-1;mouseDown=e.Location;}
  protected override void OnMouseMove(MouseEventArgs e){base.OnMouseMove(e);if(dragging||downIndex<0||e.Button!=MouseButtons.Left)return;var size=SystemInformation.DragSize;var threshold=new Rectangle(mouseDown.X-size.Width/2,mouseDown.Y-size.Height/2,size.Width,size.Height);if(threshold.Contains(e.Location))return;
   dragging=true;try{var data=new DataObject();data.SetData(DragFormat,((SettingsForm.Entry)Items[downIndex]).Key);DoDragDrop(data,DragDropEffects.Move);}finally{dragging=false;insert=-1;downIndex=-1;Invalidate();}}
  protected override void OnMouseUp(MouseEventArgs e){base.OnMouseUp(e);downIndex=-1;}
  int InsertionAt(Point local){int index=IndexFromPoint(local);if(index>=0){var rect=GetItemRectangle(index);return index+(local.Y>=rect.Top+rect.Height/2?1:0);}return local.Y<0?TopIndex:Items.Count;}
  int DragIndex(DragEventArgs e){if(!dragging||!e.Data.GetDataPresent(DragFormat))return -1;string key=e.Data.GetData(DragFormat) as string;for(int i=0;i<Items.Count;i++)if(((SettingsForm.Entry)Items[i]).Key==key)return i;return -1;}
  protected override void OnDragOver(DragEventArgs e){base.OnDragOver(e);if(DragIndex(e)<0){e.Effect=DragDropEffects.None;return;}Point p=PointToClient(new Point(e.X,e.Y));if(p.Y<8&&TopIndex>0)TopIndex--;if(p.Y>ClientSize.Height-8&&TopIndex<Items.Count-1)TopIndex++;insert=InsertionAt(p);e.Effect=DragDropEffects.Move;Invalidate();}
  protected override void OnDragEnter(DragEventArgs e){OnDragOver(e);}
  protected override void OnDragLeave(EventArgs e){base.OnDragLeave(e);insert=-1;Invalidate();}
  protected override void OnDragDrop(DragEventArgs e){base.OnDragDrop(e);int i=DragIndex(e);if(i>=0)MoveToInsertion(i,InsertionAt(PointToClient(new Point(e.X,e.Y))));insert=-1;Invalidate();}
  public void MoveToInsertion(int from,int target){if(from<0||from>=Items.Count||target<0||target>Items.Count)return;int destination=target>from?target-1:target;if(destination==from)return;var item=Items[from];Items.RemoveAt(from);Items.Insert(destination,item);SelectedIndex=destination;Invalidate();if(OrderChanged!=null)OrderChanged(this,EventArgs.Empty);}
 }

 public partial class SettingsForm:Form {
  public static bool ValidShortcut(string path,string expected){try{return !String.IsNullOrWhiteSpace(path)&&Path.IsPathRooted(path)&&!path.StartsWith(@"\\")&&Path.GetFileName(path).Equals(expected,StringComparison.OrdinalIgnoreCase)&&File.Exists(path)&&(File.GetAttributes(path)&FileAttributes.ReparsePoint)==0;}catch(ArgumentException){return false;}catch(IOException){return false;}catch(UnauthorizedAccessException){return false;}}
  // Match the owner's Monitor palette; separate categories and keep the single global order list.
  Color Bg,Surface,Track,Ink,Muted,Accent,Edge,AccentHover,OnAccent,AccentInk;bool light;string appearance;
  readonly Action<bool,string,string,string> preview;
  void Palette(bool value,string key){
   light=value;appearance=PocketPalette.Normalize(key);var p=CurrentPalette();Bg=p.Bg;Surface=p.Surface;Track=p.Track;Ink=p.Ink;Muted=p.Muted;Accent=p.Accent;Edge=p.Edge;AccentHover=p.Hover;OnAccent=p.OnAccent;AccentInk=p.AccentInk;
  }
  readonly Settings settings;readonly DragOrderList order;readonly Dictionary<string,CheckBox> tiles=new Dictionary<string,CheckBox>();
  readonly NumericUpDown refresh,cpu,mem,disk,awsInterval,awsCpu,awsMem,awsDisk,awsSwap,alertCooldown,alertMute;
  readonly TextBox profile,region,instance,terminal,buddy;
  readonly CheckBox top,alerts,windowsAlerts,repeatAlerts;CheckBox autoUpdate;readonly Button okButton,alertSnooze,alertResume;readonly Label muteHint;double muteUntil;
  readonly TabStrip tabs;readonly CloudSwitch cloudSwitch;readonly Label cloudHint;Button themeLight,themeDark;
  readonly TableLayoutPanel cloudOptions;
  bool updatingGate;readonly string[] awsKeys=Tiles.Keys.Where(k=>k.StartsWith("aws_")).ToArray();
  public SettingsForm(Settings s,int selectedTab=0,Action<bool,string,string,string> preview=null,string home=null):this(s,selectedTab,preview,home,null){}
  public SettingsForm(Settings s,int selectedTab,Action<bool,string,string,string> preview,string home,Action<IWin32Window> checkUpdate){
   settings=s;this.preview=preview;LoadCustom(s);Palette(s.LightTheme,s.ThemeAccent);PocketIcons.Apply(this);Text="Pocket 状态中心设置";StartPosition=FormStartPosition.CenterParent;BackColor=Bg;ForeColor=Ink;
   AutoScaleDimensions=new SizeF(96,96);AutoScaleMode=AutoScaleMode.Dpi;ClientSize=new Size(832,600);MinimumSize=new Size(760,540);FormBorderStyle=FormBorderStyle.None;Padding=new Padding(1);DoubleBuffered=true;MaximizeBox=false;MinimizeBox=false;
   Font=new Font("Microsoft YaHei UI",9);
   var root=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=2,RowCount=3,Padding=new Padding(16),BackColor=Bg};
   root.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,67));root.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,33));
   root.RowStyles.Add(new RowStyle(SizeType.Absolute,52));root.RowStyles.Add(new RowStyle(SizeType.Percent,100));root.RowStyles.Add(new RowStyle(SizeType.Absolute,45));
   AddTitle(root);
   tabs=new TabStrip{Dock=DockStyle.Fill,AccessibleName="监控分类设置"};
   var pc=Page("电脑状态");var codex=Page("Codex 状态");var cloud=Page("云服务器");var notifications=Page("告警通知");
   var computer=Body(pc);var agent=Body(codex);var server=Body(cloud);var alert=Body(notifications);root.Controls.Add(tabs,0,1);
   var right=new TableLayoutPanel{Dock=DockStyle.Fill,RowCount=3,ColumnCount=1,Padding=new Padding(12,4,0,0),BackColor=Bg};
   right.RowStyles.Add(new RowStyle(SizeType.Absolute,30));right.RowStyles.Add(new RowStyle(SizeType.Percent,100));right.RowStyles.Add(new RowStyle(SizeType.Absolute,37));
   right.Controls.Add(new Label{Text="显示顺序 · 拖动排序",Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft,Font=new Font("Microsoft YaHei UI",11,FontStyle.Bold),ForeColor=Ink},0,0);
   order=new DragOrderList{Dock=DockStyle.Fill,BackColor=Surface,ForeColor=Ink,AccessibleName="固定指标显示顺序",BorderStyle=BorderStyle.None,IntegralHeight=false};
   order.KeyDown+=(o,e)=>{if(e.Control&&e.KeyCode==Keys.Up){Reorder(-1);e.Handled=true;}if(e.Control&&e.KeyCode==Keys.Down){Reorder(1);e.Handled=true;}};
   right.Controls.Add(order,0,1);var actions=new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.LeftToRight,WrapContents=false};
   var up=Btn("上移",72);var down=Btn("下移",72);up.Click+=(o,e)=>Reorder(-1);down.Click+=(o,e)=>Reorder(1);actions.Controls.Add(up);actions.Controls.Add(down);right.Controls.Add(actions,0,2);root.Controls.Add(right,1,1);
   Section(computer,"固定指标","");
   AddTiles(computer,new[]{"cpu","memory","disk"},s);
   Section(computer,"采样与告警","");
   refresh=Number(computer,"刷新间隔（秒）",s.RefreshSeconds,5,3600);cpu=Number(computer,"CPU 阈值 %",s.CpuThreshold,1,100);mem=Number(computer,"内存阈值 %",s.MemoryThreshold,1,100);disk=Number(computer,"系统盘阈值 %",s.DiskThreshold,1,100);
   Section(agent,"固定指标","");
   AddTiles(agent,new[]{"quota","quota_week","agent","codex_running","codex_waiting","pocket"},s);
   Span(agent,new Label{Text="仅限已授权工作区；未知数据显示为 —。",Dock=DockStyle.Fill,ForeColor=Muted,TextAlign=ContentAlignment.MiddleLeft},42);
   Section(server,"AWS CLI 连接","");
   profile=Field(server,"CLI profile",s.AwsProfile);region=Field(server,"区域 Region",s.AwsRegion);instance=Field(server,"EC2 实例 ID",s.AwsInstance);
   Span(server,new Label{Text="填写范例（仅供参考，不会自动填入）\r\nCLI profile：default\r\n区域 Region：ap-southeast-2\r\nEC2 实例 ID：i-0123456789abcdef0",Dock=DockStyle.Fill,ForeColor=Muted,TextAlign=ContentAlignment.MiddleLeft},90);
   var switchLabel=new Label{Text="启用云服务器监测",Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft,Font=new Font("Microsoft YaHei UI",10,FontStyle.Bold),ForeColor=Ink};
   cloudSwitch=new CloudSwitch{AccessibleName="启用云服务器监测",Dock=DockStyle.Left,Width=110,Height=32};
   AddPair(server,switchLabel,cloudSwitch,42);
   cloudHint=new Label{Dock=DockStyle.Fill,ForeColor=Muted,TextAlign=ContentAlignment.MiddleLeft};Span(server,cloudHint,52);
   cloudOptions=new TableLayoutPanel{Dock=DockStyle.Top,AutoSize=true,AutoSizeMode=AutoSizeMode.GrowAndShrink,ColumnCount=2,BackColor=Bg,Margin=new Padding(0)};
   cloudOptions.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,52));cloudOptions.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,48));
   Section(cloudOptions,"固定云端指标","");
   AddTiles(cloudOptions,awsKeys,s);
   awsInterval=Number(cloudOptions,"云端刷新间隔（秒）",s.AwsRefreshSeconds,30,3600);awsCpu=Number(cloudOptions,"云端 CPU 阈值 %",s.AwsCpuThreshold,1,100);awsMem=Number(cloudOptions,"云端内存阈值 %",s.AwsMemoryThreshold,1,100);awsDisk=Number(cloudOptions,"云端磁盘阈值 %",s.AwsDiskThreshold,1,100);awsSwap=Number(cloudOptions,"云端 Swap 阈值 %",s.AwsSwapThreshold,1,100);
   terminal=Shortcut(cloudOptions,s.AwsTerminal,"终端快捷方式…","Connect-Cloud-Terminal.cmd");buddy=Shortcut(cloudOptions,s.AwsBuddy,"WorkBuddy 快捷方式…","Open-Cloud-WorkBuddy.cmd");
   int optRow=Row(server,0,true);server.Controls.Add(cloudOptions,0,optRow);server.SetColumnSpan(cloudOptions,2);
   Section(alert,"通知方式","");Span(alert,new Label{Text="默认仅提醒一次；正常持续 30 秒后重新触发。",Dock=DockStyle.Fill,ForeColor=Muted,TextAlign=ContentAlignment.MiddleLeft},25);
   alerts=AlertSwitch(alert,"启用告警",s.Alerts);
   windowsAlerts=AlertSwitch(alert,"Windows 系统通知",s.WindowsNotifications);
   repeatAlerts=AlertSwitch(alert,"持续重复告警",s.RepeatAlerts);
   alertCooldown=Number(alert,"重复间隔（分钟）",s.AlertCooldownMinutes,1,1440);
   Section(alert,"暂时静音（到期自动恢复）","");
   alertMute=Number(alert,"静音时长（分钟）",s.AlertMuteMinutes,1,1440);muteUntil=s.AlertMutedUntil;
   alertSnooze=Btn("开始静音",110);alertResume=Btn("立即恢复",110);alertSnooze.Dock=alertResume.Dock=DockStyle.Fill;AddPair(alert,alertSnooze,alertResume,35);
   muteHint=new Label{Dock=DockStyle.Fill,ForeColor=Muted,TextAlign=ContentAlignment.MiddleLeft};Span(alert,muteHint,28);
   alertSnooze.Click+=(o,e)=>{if(!alerts.Checked||!windowsAlerts.Checked)return;muteUntil=Store.Epoch()+(double)alertMute.Value*60000;RefreshAlertControls();};
   alertResume.Click+=(o,e)=>{muteUntil=0;RefreshAlertControls();};
   alerts.CheckedChanged+=(o,e)=>RefreshAlertControls();windowsAlerts.CheckedChanged+=(o,e)=>RefreshAlertControls();repeatAlerts.CheckedChanged+=(o,e)=>RefreshAlertControls();
   RefreshAlertControls();
   var controls=new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.LeftToRight,WrapContents=false,Padding=new Padding(0,5,0,0)};
   top=new CloudSwitch{Caption="置顶悬浮",AccessibleName="置顶悬浮",Checked=s.Topmost,AutoSize=false,Width=125,Height=32,Margin=new Padding(0,0,12,0)};
   controls.Controls.Add(top);root.Controls.Add(controls,0,2);
   var buttons=new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.RightToLeft,WrapContents=false,Padding=new Padding(0,5,0,0)};
   okButton=Btn("保存",82);okButton.BackColor=Accent;okButton.ForeColor=OnAccent;var cancel=Btn("取消",82);cancel.DialogResult=DialogResult.Cancel;buttons.Controls.Add(okButton);buttons.Controls.Add(cancel);root.Controls.Add(buttons,1,2);AcceptButton=okButton;CancelButton=cancel;
   foreach(string key in s.Order.Where(s.Pinned.Contains))if(!key.StartsWith("aws_")||s.AwsMonitoringEnabled())order.Items.Add(new Entry(key));
   cloudSwitch.Checked=s.AwsMonitoringEnabled();
   profile.TextChanged+=(o,e)=>RefreshCloudGate(false);region.TextChanged+=(o,e)=>RefreshCloudGate(false);instance.TextChanged+=(o,e)=>RefreshCloudGate(false);
   cloudSwitch.CheckedChanged+=(o,e)=>RefreshCloudGate(true);
   RefreshCloudGate(false);
   okButton.Click+=(o,e)=>SaveSettings();
   Controls.Add(root);
   AddPhoneTab(home,root,right,controls,buttons,cancel);
   AddMiscTab(s,checkUpdate);
   tabs.SelectedIndex=Math.Max(0,Math.Min(selectedTab,tabs.PageCount-1));ApplySettingsTheme();
  }
  Panel Page(string title){return tabs.AddPage(title);}
  TableLayoutPanel Body(Panel page){
   var scroll=new SettingsScrollPanel{Dock=DockStyle.Fill,AutoScroll=true,BackColor=Bg};scroll.Apply(light);
   var table=new TableLayoutPanel{Dock=DockStyle.Top,AutoSize=true,AutoSizeMode=AutoSizeMode.GrowAndShrink,ColumnCount=2,BackColor=Bg,Padding=new Padding(5,5,8,8),Margin=new Padding(0)};
   table.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,52));table.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,48));scroll.Controls.Add(table);page.Controls.Add(scroll);return table;
  }
  int Row(TableLayoutPanel p,int height,bool automatic=false){int n=p.RowCount++;p.RowStyles.Add(new RowStyle(automatic?SizeType.AutoSize:SizeType.Absolute,height));return n;}
  void Span(TableLayoutPanel p,Control c,int height){int row=Row(p,height);p.Controls.Add(c,0,row);p.SetColumnSpan(c,2);}
  void AddPair(TableLayoutPanel p,Control a,Control b,int h){int row=Row(p,h);p.Controls.Add(a,0,row);p.Controls.Add(b,1,row);}
  void Section(TableLayoutPanel p,string title,string text){
   Span(p,new Label{Text=title,ForeColor=Ink,Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft,Font=new Font("Microsoft YaHei UI",11,FontStyle.Bold)},32);
   if(text!="")Span(p,new Label{Text=text,ForeColor=Muted,Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft},42);
  }
  void AddTiles(TableLayoutPanel p,string[] keys,Settings s){
   for(int i=0;i<keys.Length;i+=2){
    int row=Row(p,38);
    for(int j=0;j<2&&i+j<keys.Length;j++){
     string key=keys[i+j];var tile=new RoundedChoice{Text=key=="agent"?"Pocket 任务":key=="codex_running"?"Codex 运行":key=="codex_waiting"?"Codex 待确认":key=="aws_workbuddy"?"WorkBuddy":key=="aws_codex"?"AWS Codex":Tiles.Name(key),Appearance=Appearance.Button,FlatStyle=FlatStyle.Flat,TextAlign=ContentAlignment.MiddleLeft,Dock=DockStyle.Fill,Margin=new Padding(3,3,3,3),Padding=new Padding(10,0,0,0),ForeColor=Ink,AccessibleName="固定 "+Tiles.Name(key),Tag=key,Checked=s.Pinned.Contains(key)};
     tile.UseVisualStyleBackColor=false;tile.FlatAppearance.BorderSize=0;TileColor(tile);tile.CheckedChanged+=(o,e)=>Toggle(tile);tiles[key]=tile;p.Controls.Add(tile,j,row);
    }
   }
  }
  Button Btn(string text,int width){var b=new RoundedButton{Text=text,Width=width,Height=30,FlatStyle=FlatStyle.Flat,BackColor=Surface,ForeColor=Ink,Cursor=Cursors.Hand,UseVisualStyleBackColor=false};b.FlatAppearance.BorderSize=0;b.FlatAppearance.MouseOverBackColor=Track;return b;}
  void TileColor(CheckBox c){c.BackColor=c.Checked?Accent:Surface;c.ForeColor=c.Enabled?(c.Checked?OnAccent:Ink):Muted;c.FlatAppearance.CheckedBackColor=Accent;c.FlatAppearance.MouseOverBackColor=Track;c.FlatAppearance.BorderColor=c.Checked?AccentInk:Edge;c.FlatAppearance.BorderSize=c.Checked&&PocketPalette.Contrast(Accent,Bg)<3?1:0;}
  void Toggle(CheckBox c){
   TileColor(c);if(updatingGate||order==null)return;
   string key=(string)c.Tag;var found=order.Items.Cast<Entry>().FirstOrDefault(x=>x.Key==key);
   bool show=c.Checked&&(!key.StartsWith("aws_")||CloudEnabled());
   if(show&&found==null)order.Items.Add(new Entry(key));if(!show&&found!=null)order.Items.Remove(found);
  }
  AwsConfig CloudConfig(){return new AwsConfig(profile.Text.Trim(),region.Text.Trim(),instance.Text.Trim());}
  bool CloudEnabled(){return cloudSwitch.Checked&&CloudConfig().Valid();}
  void RefreshCloudGate(bool changedBySwitch){
   if(updatingGate)return;updatingGate=true;
   try{
    bool valid=CloudConfig().Valid();if(!valid)cloudSwitch.Checked=false;
    cloudSwitch.Enabled=valid;
    bool on=CloudEnabled();
    if(on&&changedBySwitch&&!awsKeys.Any(k=>tiles[k].Checked)){
     foreach(var k in new[]{"aws_state","aws_cpu","aws_memory","aws_disk"})tiles[k].Checked=true;
    }
    cloudOptions.Visible=on;
    cloudHint.Text=!valid?"填写有效的 CLI 连接信息后方可启用。":!on?"监测已关闭。不会访问 AWS API、读取快照或显示云端指标。":CliAwsRunner.Executable()==null?"已开启选项；未找到官方 AWS CLI v2，无法读取实时数据。":"仅固定的云端指标会调用已授权 AWS CLI；可能产生使用量。";
    cloudHint.ForeColor=on?AccentInk:Muted;
    foreach(var k in awsKeys){
     var c=tiles[k];c.Enabled=on;TileColor(c);
     var found=order.Items.Cast<Entry>().FirstOrDefault(e=>e.Key==k);
     if(!on&&found!=null)order.Items.Remove(found);
    }
    if(on)foreach(var k in settings.Order.Where(x=>x.StartsWith("aws_")).Concat(awsKeys).Distinct()){
     if(tiles[k].Checked&&!order.Items.Cast<Entry>().Any(e=>e.Key==k))order.Items.Add(new Entry(k));
    }
   }finally{updatingGate=false;}
  }
  void ChangeTheme(bool value){ChangeAppearance(value,appearance);}
  void ChangeAppearance(bool value,string key,bool refresh=false){
   key=PocketPalette.Normalize(key);if(value==light&&key==appearance&&!refresh)return;
   var oldBg=Bg;var oldSurface=Surface;var oldTrack=Track;var oldInk=Ink;var oldMuted=Muted;var oldAccent=Accent;var oldAccentInk=AccentInk;
   Palette(value,key);
   foreach(Control c in AllControls(this)){
    if(c.BackColor==oldBg)c.BackColor=Bg;else if(c.BackColor==oldSurface)c.BackColor=Surface;else if(c.BackColor==oldTrack)c.BackColor=Track;else if(c.BackColor==oldAccent)c.BackColor=Accent;
    if(c.ForeColor==oldInk)c.ForeColor=Ink;else if(c.ForeColor==oldMuted)c.ForeColor=Muted;else if(c.ForeColor==oldBg)c.ForeColor=Bg;else if(c.ForeColor==oldAccent||c.ForeColor==oldAccentInk)c.ForeColor=AccentInk;
    var b=c as ButtonBase;if(b!=null){b.FlatAppearance.MouseOverBackColor=Track;b.FlatAppearance.BorderColor=Edge;}
   }
   if(!refresh)SyncCustomFields();ApplySettingsTheme();if(preview!=null)preview(value,appearance,CustomBg,CustomAccent);
  }
  IEnumerable<Control> AllControls(Control root){yield return root;foreach(Control child in root.Controls)foreach(var c in AllControls(child))yield return c;}
  void ApplySettingsTheme(){
   BackColor=Bg;ForeColor=Ink;CaptionPalette();foreach(var frame in AllControls(this).OfType<PocketInputFrame>())frame.Apply(CurrentPalette());foreach(var scroll in AllControls(this).OfType<SettingsScrollPanel>())scroll.Apply(light);
   tabs.ApplyPalette(Bg,Surface,Accent,Ink,OnAccent,AccentInk);
   PhonePalette();
   foreach(var tile in tiles.Values)TileColor(tile);
   cloudSwitch.SetPalette(Bg,Track,Muted,Accent,Ink,OnAccent,AccentInk);((CloudSwitch)top).SetPalette(Bg,Track,Muted,Accent,Ink,OnAccent,AccentInk);((CloudSwitch)alerts).SetPalette(Bg,Track,Muted,Accent,Ink,OnAccent,AccentInk);
   ((CloudSwitch)windowsAlerts).SetPalette(Bg,Track,Muted,Accent,Ink,OnAccent,AccentInk);((CloudSwitch)repeatAlerts).SetPalette(Bg,Track,Muted,Accent,Ink,OnAccent,AccentInk);((CloudSwitch)autoUpdate).SetPalette(Bg,Track,Muted,Accent,Ink,OnAccent,AccentInk);
   themeLight.BackColor=light?Accent:Surface;themeLight.ForeColor=light?OnAccent:Ink;themeDark.BackColor=light?Surface:Accent;themeDark.ForeColor=light?Ink:OnAccent;
   var selectedHover=AccentHover;themeLight.FlatAppearance.MouseOverBackColor=light?selectedHover:Track;themeDark.FlatAppearance.MouseOverBackColor=light?Track:selectedHover;PrimaryBorder(themeLight,light);PrimaryBorder(themeDark,!light);
   okButton.BackColor=Accent;okButton.ForeColor=OnAccent;okButton.FlatAppearance.MouseOverBackColor=selectedHover;PrimaryBorder(okButton,true);cloudHint.ForeColor=CloudEnabled()?AccentInk:Muted;order.Theme(CurrentPalette());UpdateMiscTheme();
   Invalidate(true);
  }
  CloudSwitch AlertSwitch(TableLayoutPanel p,string label,bool on){
   var sw=new CloudSwitch{AccessibleName=label,Dock=DockStyle.Left,Width=110,Height=32,Checked=on};
   AddPair(p,new Label{Text=label,Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft,ForeColor=Ink},sw,32);
   return sw;
  }
  void RefreshAlertControls(){
   if(windowsAlerts==null||repeatAlerts==null||alertCooldown==null||muteHint==null)return;
   windowsAlerts.Enabled=alerts.Checked;repeatAlerts.Enabled=alerts.Checked&&windowsAlerts.Checked;alertCooldown.Enabled=repeatAlerts.Enabled&&repeatAlerts.Checked;
   bool enabled=alerts.Checked&&windowsAlerts.Checked,muted=muteUntil>Store.Epoch();
   string disabled=!alerts.Checked?"告警已关闭":!windowsAlerts.Checked?"Windows 通知已关闭":"";
   muteHint.Text=enabled?(muted?"静音至 "+Store.AlertMuteEnd(muteUntil)+"（保存后生效）":"当前未设置静音"):disabled+(muted?" · 静音至 "+Store.AlertMuteEnd(muteUntil):"");
   muteHint.ForeColor=enabled&&muted?AccentInk:Muted;
   alertSnooze.Enabled=enabled;alertSnooze.Text=muted?"重新静音":"开始静音";
   alertResume.Enabled=muted;alertResume.Text=enabled?"立即恢复":"清除静音";
  }
  void SaveSettings(){
   if(appearance=="custom"&&!ValidCustomInputs())return;
   var cfg=CloudConfig();bool on=CloudEnabled();
   if(on&&(!settings.AwsMonitoringEnabled()||cfg.Key!=new AwsConfig(settings.AwsProfile,settings.AwsRegion,settings.AwsInstance).Key)){
    if(MessageBox.Show(this,"开启后仅固定的 AWS 指标通过现有 CLI 查询 EC2/SSM 等接口，可能产生 AWS 使用量；不创建资源。确认开启？","云服务器监测",MessageBoxButtons.YesNo,MessageBoxIcon.Warning)!=DialogResult.Yes)return;
   }
   var fixedKeys=order.Items.Cast<Entry>().Select(x=>x.Key).ToArray();
   var hiddenCloud=on?new string[0]:settings.Order.Where(k=>k.StartsWith("aws_")&&tiles[k].Checked).ToArray();
   var saved=fixedKeys.Concat(hiddenCloud).Distinct().ToArray();settings.Order=saved.Concat(settings.Order.Where(k=>!saved.Contains(k))).ToArray();settings.Pinned=saved;
   settings.AutoUpdate=autoUpdate.Checked;settings.LightTheme=light;settings.ThemeAccent=appearance;SaveCustom(settings);settings.RefreshSeconds=(int)refresh.Value;settings.CpuThreshold=(int)cpu.Value;settings.MemoryThreshold=(int)mem.Value;settings.DiskThreshold=(int)disk.Value;settings.Topmost=top.Checked;settings.Alerts=alerts.Checked;settings.WindowsNotifications=windowsAlerts.Checked;settings.RepeatAlerts=repeatAlerts.Checked;settings.AlertCooldownMinutes=(int)alertCooldown.Value;settings.AlertMuteMinutes=(int)alertMute.Value;settings.AlertMutedUntil=muteUntil;
   settings.AwsActive=on;settings.AwsProfile=cfg.Profile;settings.AwsRegion=cfg.Region;settings.AwsInstance=cfg.Instance;settings.AwsRefreshSeconds=(int)awsInterval.Value;settings.AwsCpuThreshold=(int)awsCpu.Value;settings.AwsMemoryThreshold=(int)awsMem.Value;settings.AwsDiskThreshold=(int)awsDisk.Value;settings.AwsSwapThreshold=(int)awsSwap.Value;settings.AwsTerminal=terminal.Text;settings.AwsBuddy=buddy.Text;
   DialogResult=DialogResult.OK;Close();
  }
  NumericUpDown Number(TableLayoutPanel p,string name,int n,int lo,int hi){
   // Direct Monitor panel layout: make minus/value/plus real child controls, not clipped table cells.
   var row=new Panel{Dock=DockStyle.Fill,Margin=new Padding(4,3,4,3),BackColor=Surface,Size=new Size(180,30)};
   var field=new Panel{BackColor=Surface};
   var f=new NumericUpDown{Minimum=lo,Maximum=hi,Value=Math.Max(lo,Math.Min(hi,n)),Increment=lo==30?30:1,BackColor=Surface,ForeColor=Ink,BorderStyle=BorderStyle.None,TextAlign=HorizontalAlignment.Center,AccessibleName=name};
   var minus=Btn("−",28);var plus=Btn("+",28);minus.TabStop=plus.TabStop=false;minus.AccessibleName="减少 "+name;plus.AccessibleName="增加 "+name;
   minus.Click+=(o,e)=>f.DownButton();plus.Click+=(o,e)=>f.UpButton();
   field.Controls.Add(f);row.Controls.Add(field);row.Controls.Add(minus);row.Controls.Add(plus);
   Action arrange=()=>{int width=Math.Max(58,row.ClientSize.Width),height=Math.Max(20,row.ClientSize.Height);int button=28,fw=width-button*2;minus.Bounds=new Rectangle(0,0,button,height);plus.Bounds=new Rectangle(width-button,0,button,height);field.Bounds=new Rectangle(button,0,fw,height);f.Bounds=new Rectangle(0,Math.Max(0,(height-f.PreferredHeight)/2),fw+18,f.PreferredHeight);};
   row.SizeChanged+=(o,e)=>arrange();arrange();
   AddPair(p,new Label{Text=name,Dock=DockStyle.Fill,ForeColor=Ink,TextAlign=ContentAlignment.MiddleLeft},row,35);return f;
  }
  PocketInputFrame FrameInput(TextBox input){var frame=new PocketInputFrame(input);frame.Apply(CurrentPalette());return frame;}
  TextBox Field(TableLayoutPanel p,string title,string value){var f=new TextBox{Text=value??"",AccessibleName=title};AddPair(p,new Label{Text=title,Dock=DockStyle.Fill,ForeColor=Ink,TextAlign=ContentAlignment.MiddleLeft},FrameInput(f),36);return f;}
  TextBox Shortcut(TableLayoutPanel p,string value,string name,string expected){
   var f=new TextBox{Text=value??"",ReadOnly=true,AccessibleName=name+" 路径"};
   var b=Btn(name,120);b.Dock=DockStyle.Fill;b.Click+=(o,e)=>{using(var d=new OpenFileDialog{Filter="已有授权快捷脚本|"+expected,CheckFileExists=true})if(d.ShowDialog(this)==DialogResult.OK){if(SettingsForm.ValidShortcut(d.FileName,expected))f.Text=d.FileName;else MessageBox.Show(this,"请选择名称匹配的本机已有脚本");}};
   AddPair(p,FrameInput(f),b,36);return f;
  }
  public class Entry{public string Key;public Entry(string key){Key=key;}public override string ToString(){return Tiles.Name(Key)+(Key=="pocket"?" · 状态栏":"");}}
  sealed class TabStrip:Panel{
   readonly TableLayoutPanel header=new TableLayoutPanel{Dock=DockStyle.Top,Height=36,RowCount=1,ColumnCount=6};
   readonly Panel content=new Panel{Dock=DockStyle.Fill,Padding=new Padding(0,6,0,0)};
   readonly List<Panel> pages=new List<Panel>();readonly List<PageTabButton> buttons=new List<PageTabButton>();
   Color bg,surface,accent,ink,onAccent,accentInk;int selected;
   public TabStrip(){AccessibleRole=AccessibleRole.PageTabList;for(int i=0;i<6;i++)header.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100f/6));Controls.Add(content);Controls.Add(header);}
   public event Action Changed;
   public int PageCount{get{return pages.Count;}}
   public int SelectedIndex{get{return selected;}set{if(value<0||value>=pages.Count)return;selected=value;for(int i=0;i<pages.Count;i++){pages[i].Visible=i==selected;if(i==selected)pages[i].BringToFront();}PaintSelection();if(Changed!=null)Changed();}}
   public Panel AddPage(string title){
    int i=pages.Count;var page=new Panel{Dock=DockStyle.Fill,Padding=new Padding(3),BackColor=Color.FromArgb(14,16,19),AccessibleName=title};pages.Add(page);content.Controls.Add(page);
    var b=new PageTabButton{Text=title,Dock=DockStyle.Fill,FlatStyle=FlatStyle.Flat,Margin=new Padding(0,0,i==5?0:3,0),UseVisualStyleBackColor=false,Cursor=Cursors.Hand,AccessibleRole=AccessibleRole.PageTab,AccessibleName=title};
    b.FlatAppearance.BorderSize=0;b.Click+=(o,e)=>SelectedIndex=i;
    b.KeyDown+=(o,e)=>{if(e.KeyCode==Keys.Left||e.KeyCode==Keys.Right){SelectedIndex=(selected+(e.KeyCode==Keys.Left?pages.Count-1:1))%pages.Count;buttons[selected].Focus();e.Handled=true;e.SuppressKeyPress=true;}};
    buttons.Add(b);b.SetSelected(i==selected);header.Controls.Add(b,i,0);page.Visible=i==selected;return page;
   }
   public void ApplyPalette(Color background,Color card,Color teal,Color text,Color onColor,Color label){bg=background;surface=card;accent=teal;ink=text;onAccent=onColor;accentInk=label;BackColor=header.BackColor=content.BackColor=bg;foreach(var page in pages)page.BackColor=bg;PaintSelection();}
   void PaintSelection(){for(int i=0;i<buttons.Count;i++){var b=buttons[i];b.SetSelected(i==selected);b.BackColor=i==selected?accent:surface;b.ForeColor=i==selected?onAccent:ink;b.FlatAppearance.MouseOverBackColor=i==selected?accent:surface;b.FlatAppearance.BorderColor=accentInk;b.FlatAppearance.BorderSize=i==selected&&PocketPalette.Contrast(accent,bg)<3?1:0;}}
  }
  sealed class PageTabButton:RoundedButton {
   bool selected;
   public void SetSelected(bool active){bool changed=selected!=active;selected=active;TabStop=active;if(changed&&IsHandleCreated)AccessibilityNotifyClients(AccessibleEvents.StateChange,-1);}
   protected override bool IsInputKey(Keys keyData){Keys key=keyData&Keys.KeyCode;return (keyData&Keys.Modifiers)==Keys.None&&(key==Keys.Left||key==Keys.Right)||base.IsInputKey(keyData);}
   protected override AccessibleObject CreateAccessibilityInstance(){return new PageAccessibleObject(this);}
   sealed class PageAccessibleObject:ButtonBase.ButtonBaseAccessibleObject {
    readonly PageTabButton tab;
    public PageAccessibleObject(PageTabButton owner):base(owner){tab=owner;}
    public override AccessibleStates State{get{var state=base.State|AccessibleStates.Selectable;return tab.selected?state|AccessibleStates.Selected:state&~AccessibleStates.Selected;}}
   }
  }
  sealed class CloudSwitch:CheckBox{
   Color bg,track,muted,accent,ink,onAccent,accentInk;
   public string Caption {get;set;}
   public CloudSwitch(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);AutoSize=false;Cursor=Cursors.Hand;TabStop=true;Text="启用云服务器监测";}
   public void SetPalette(Color background,Color line,Color disabled,Color highlight,Color text,Color onColor,Color label){bg=background;track=line;muted=disabled;accent=highlight;ink=text;onAccent=onColor;accentInk=label;Invalidate();}
   protected override void OnPaint(PaintEventArgs e){
    var g=e.Graphics;g.Clear(bg);g.SmoothingMode=SmoothingMode.AntiAlias;Func<int,int> px=v=>(int)Math.Round(v*g.DpiX/96f);int h=Math.Max(px(16),Math.Min(px(22),Height-px(8))),w=h*2;
    Rectangle r=new Rectangle(px(2),(Height-h)/2,w,h);
    using(var path=new GraphicsPath()){path.AddArc(r.Left,r.Top,h,h,90,180);path.AddArc(r.Right-h,r.Top,h,h,270,180);path.CloseFigure();using(var b=new SolidBrush(Enabled&&Checked?accent:track))g.FillPath(b,path);if(Enabled&&Checked&&PocketPalette.Contrast(accent,bg)<3)using(var outline=new Pen(accentInk,Math.Max(1f,g.DpiX/96f)))g.DrawPath(outline,path);}
    int d=h-px(6);int x=Checked?r.Right-d-px(3):r.Left+px(3);using(var brush=new SolidBrush(Enabled?(Checked?onAccent:ink):muted))g.FillEllipse(brush,x,r.Top+px(3),d,d);
    OpticalText.Draw(g,Caption??(Checked?"开启":"关闭"),Font,new Rectangle(r.Right+px(7),0,Math.Max(1,Width-r.Right-px(7)),Height),Enabled&&Checked?accentInk:muted,false);
    if(Focused&&ShowFocusCues)ControlPaint.DrawFocusRectangle(g,ClientRectangle,ink,bg);
   }
   protected override void OnCheckedChanged(EventArgs e){base.OnCheckedChanged(e);Invalidate();}
  }
  public void Reorder(int delta){int i=order.SelectedIndex,j=i+delta;if(i<0||j<0||j>=order.Items.Count)return;order.MoveToInsertion(i,j>i?j+1:j);}
 }

 public static partial class Program {
  static partial void Verify(string output);
  static partial void AttachChecks(HudForm form,Settings settings,string profile,string output);
  [DllImport("user32.dll")]static extern bool SetProcessDPIAware();
  public static void Run(string profile,bool test,string output,bool forceShow,bool launch){
   PhoneStatus.AppRoot=Environment.CurrentDirectory;
   SetProcessDPIAware();if(test)Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);if(test)Verify(output);
   string cfg=Path.Combine(profile,"hud-settings.json");bool firstLaunch=!File.Exists(cfg);var settings=Store.Load(cfg);
   string identity;using(var sha=SHA256.Create())identity=Convert.ToBase64String(sha.ComputeHash(Encoding.UTF8.GetBytes(Path.GetFullPath(profile).TrimEnd(Path.DirectorySeparatorChar,Path.AltDirectorySeparatorChar).ToLowerInvariant()))).Replace("/","_");
   bool first;using(var mutex=new Mutex(true,"Local\\PocketHud-"+identity,out first))using(var showEvent=new EventWaitHandle(false,EventResetMode.AutoReset,"Local\\PocketHudShow-"+identity)){if(!first&&!test){if(forceShow)showEvent.Set();return;}try{
    if(!test){settings.Enabled=true;if(forceShow)settings.Hidden=false;Store.Save(cfg,settings);}
    var form=new HudForm(profile,settings,test);
    RegisteredWaitHandle register=null;if(!test){form.Shown+=(o,e)=>{register=ThreadPool.RegisterWaitForSingleObject(showEvent,(_,timedOut)=>{if(!form.IsDisposed)try{form.BeginInvoke((Action)(()=>form.ShowHud()));}catch(InvalidOperationException){}},null,-1,false);};}
    if(test)AttachChecks(form,settings,profile,output);
    else if(launch)form.Shown+=(o,e)=>{
     if(firstLaunch||File.Exists(Path.Combine(profile,"application.dpapi")))form.BeginInvoke((Action)(()=>form.EditSettings(4)));
     else form.CheckStartup(profile);
    };
    try{Application.Run(form);}finally{if(register!=null)register.Unregister(null);}
   }finally{if(first)mutex.ReleaseMutex();}}
  }
 }
}
