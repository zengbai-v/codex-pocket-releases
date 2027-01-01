using System;
using System.IO;
using System.Drawing;
using System.Diagnostics;
using System.Linq;
using System.Text;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace PocketHud {
 internal sealed class ConnectionRequest {
  public string portal{get;set;} public string zone{get;set;}
  public string prefix{get;set;} public string receipt{get;set;} public bool includeHistory{get;set;}
  public static ConnectionRequest Preset(){
   var path=Path.Combine(PhoneStatus.AppRoot??"","portal.json");
   if(File.Exists(path))return new JavaScriptSerializer().Deserialize<ConnectionRequest>(File.ReadAllText(path));
   return new ConnectionRequest();
  }
  public static ConnectionRequest Load(string file,ConnectionRequest create){
   var json=new JavaScriptSerializer();
   if(create!=null){
    var random=new byte[32];
    using(var rng=RandomNumberGenerator.Create())rng.GetBytes(random);
    create.receipt=Convert.ToBase64String(random).TrimEnd('=').Replace('+','-').Replace('/','_');
    var data=ProtectedData.Protect(Encoding.UTF8.GetBytes(json.Serialize(create)),null,DataProtectionScope.CurrentUser);
    using(var stream=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
     stream.Write(data,0,data.Length);stream.Flush(true);
    }
    return create;
   }
   if(!File.Exists(file))return null;
   var bytes=ProtectedData.Unprotect(File.ReadAllBytes(file),null,DataProtectionScope.CurrentUser);
   return json.Deserialize<ConnectionRequest>(Encoding.UTF8.GetString(bytes));
  }
 }
 internal sealed class PhoneStatus {
  public static string AppRoot;
  public string state{get;set;} public string error{get;set;} public string codex{get;set;}
  public bool relayEnabled{get;set;} public bool relayOnline{get;set;} public string relayUrl{get;set;} public string[] relayQr{get;set;}
  public bool configured{get;set;} public bool first{get;set;} public bool launch{get;set;}
  public string url{get;set;} public string[] qr{get;set;} public string code{get;set;} public string nodeId{get;set;} public double codeExpires{get;set;}
  public bool discard{get;set;} public bool pending{get;set;} public bool ackPending{get;set;} public bool receiptCleanupPending{get;set;} public string host{get;set;}
  static PhoneStatus Failure(string file,string error,ConnectionRequest application){
   var result=new PhoneStatus{error=error,pending=File.Exists(file)};
   if(!result.pending)return result;
   if(application==null){
    try{application=ConnectionRequest.Load(file,null);}
    catch(CryptographicException){result.error="receipt";}
    catch(UnauthorizedAccessException){result.error="receipt";}
    catch(IOException){result.error="receipt";}
    catch(ArgumentException){result.error="receipt";}
    catch(InvalidOperationException){result.error="receipt";}
   }
   if(application!=null)result.host=application.prefix+"."+application.zone;
   return result;
  }
  public static PhoneStatus Read(string home,string action,string mode="",string address="",string credential="",ConnectionRequest create=null,bool includeHistory=false){
   var app=AppRoot;
   var ps=new ProcessStartInfo(Path.Combine(app,"bin","node.exe"),"--no-warnings phone.cjs"){
    WorkingDirectory=app,CreateNoWindow=true,UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true
   };
   ps.EnvironmentVariables["POCKET_HOME"]=home;
   var json=new JavaScriptSerializer();
   var file=Path.Combine(home,"application.dpapi");
   ConnectionRequest application=null;
   try{
    // An uncertain existing request is authoritative; never create another receipt.
    if(create!=null&&File.Exists(file))return Failure(file,"existing-request",null);
    application=ConnectionRequest.Load(file,create);
    var payload=json.Serialize(new{action,mode,address,credential,application,includeHistory,approved=action=="connect"||action=="apply"});
    using(var p=Process.Start(ps)){
     var output=p.StandardOutput.ReadToEndAsync();var error=p.StandardError.ReadToEndAsync();
     var data=Encoding.UTF8.GetBytes(payload);
     p.StandardInput.BaseStream.Write(data,0,data.Length);p.StandardInput.Close();
     if(!p.WaitForExit(60000)){try{p.Kill();}catch(InvalidOperationException){}return Failure(file,"timeout",application);}
     if(!Task.WaitAll(new Task[]{output,error},2000)||p.ExitCode!=0||error.Result.Length!=0)return Failure(file,"runtime",application);
     var reply=json.Deserialize<PhoneStatus>(output.Result);
     if(reply==null||String.IsNullOrEmpty(reply.state))return Failure(file,"runtime",application);
     if(application!=null){
      if(reply.discard){
       try{File.Delete(file);}
       catch(IOException){if(!reply.configured)return Failure(file,"receipt",application);reply.receiptCleanupPending=true;}
       catch(UnauthorizedAccessException){if(!reply.configured)return Failure(file,"receipt",application);reply.receiptCleanupPending=true;}
      }
      reply.pending=!reply.discard&&!reply.configured;
      reply.host=application.prefix+"."+application.zone;
     }
     if(reply.state=="ready"||(reply.state=="local"&&reply.relayOnline&&reply.error==null&&!String.IsNullOrEmpty(reply.nodeId))){if(!reply.first)GuideCodeCache.Clear(home);else if(reply.code!=null)GuideCodeCache.Save(home,reply.nodeId,reply.code,reply.codeExpires);else{double expiry;string cached=GuideCodeCache.Load(home,reply.nodeId,out expiry);if(expiry==reply.codeExpires)reply.code=cached;}}
     if(!reply.launch||action=="wait")return reply;
     // Start from the desktop, not a short-lived console whose exit also closes PowerShell.
     var runner=new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0\powershell.exe"),
       "-NoProfile -NonInteractive -File \""+Path.Combine(app,"Pocket.ps1")+"\" run -FromCenter"){
       WorkingDirectory=app,UseShellExecute=false,CreateNoWindow=true
     };
     runner.EnvironmentVariables["POCKET_HOME"]=home;
     using(var service=Process.Start(runner)){
      return Read(home,"wait");
     }
    }
   }catch(CryptographicException){return Failure(file,"receipt",application);}
   catch(UnauthorizedAccessException){return Failure(file,"receipt",application);}
   catch(System.ComponentModel.Win32Exception){return Failure(file,"runtime",application);}
   catch(IOException){return Failure(file,"runtime",application);}
   catch(InvalidOperationException){return Failure(file,"runtime",application);}
   catch(ArgumentException){return Failure(file,"runtime",application);}
   catch(AggregateException){return Failure(file,"runtime",application);}
  }
 }
 public partial class HudForm {
  public async void CheckStartup(string home){
   var reply=await Task.Run(()=>PhoneStatus.Read(home,"boot"));
   if(IsDisposed||!IsHandleCreated)return;
   if(reply.error!=null||reply.codex!="ok"||reply.state=="local")Notice("请检查手机连接");
  }
 }
 public partial class SettingsForm {
  string phoneHome,verifiedUrl,portalHost,zoneSuffix,guideNode,lastPhoneAction="status";
  bool checking,committing,guideSatisfied,guideAwaitingVerification,relayPairShown,phonePolling;
  int guideRevision,guideAttempts;
  Panel phonePage,phoneSide;
  TableLayoutPanel connectedBox,applyBox,waitingBox;
  TextBox prefixInput;
  Label previewHost,consent,waitingHost,waitingText;
  Button apply,cancelRequest;CheckBox historyChoice;
  readonly Timer poll=new Timer{Interval=15000};
  Label phoneState,phoneHint,serverText,sideHint,firstCode;
  Button refreshPhone,issue,copyUrl,openUrl,relayToggle,relayPair; bool relayEnabled;
  PictureBox qrBox;
  readonly Timer expiry=new Timer{Interval=600000};
  Label PhoneLabel(string text,bool heading=false){
   var l=new Label{Dock=DockStyle.Fill,Text=text,TextAlign=ContentAlignment.MiddleLeft,ForeColor=heading?Ink:Muted};
   if(heading)l.Font=new Font("Microsoft YaHei UI",11,FontStyle.Bold);
   return l;
  }
  Button PhoneButton(string text,Action click){
   var b=Btn(text,118);b.Dock=DockStyle.Fill;b.Click+=(o,e)=>click();return b;
  }
  void AddPhoneTab(string home,TableLayoutPanel root,TableLayoutPanel orderPanel,FlowLayoutPanel footer,FlowLayoutPanel buttons,Button cancel){
   phoneHome=home;phonePage=Page("手机连接");
   var page=Body(phonePage);
   phoneState=PhoneLabel("本地状态中心",true);Span(page,phoneState,32);
   phoneHint=PhoneLabel("正在检查组件和 Codex 登录状态…");Span(page,phoneHint,46);
   connectedBox=new TableLayoutPanel{Dock=DockStyle.Top,ColumnCount=2,AutoSize=true,Margin=Padding.Empty};
   connectedBox.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50));connectedBox.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50));
   // The two views share one slot so hidden fields never reserve scroll space.
   Row(page,250);
   var slot=new Panel{Dock=DockStyle.Fill,Margin=Padding.Empty};
   page.Controls.Add(slot,0,2);page.SetColumnSpan(slot,2);
   applyBox=PhonePanel();waitingBox=PhonePanel();
   slot.Controls.AddRange(new Control[]{connectedBox,applyBox,waitingBox});
   var preset=ConnectionRequest.Preset();
   prefixInput=PhoneField("用户名或域名前缀",48);
   portalHost=DomainText(preset.portal);zoneSuffix=DomainText(preset.zone);
   Span(applyBox,PhoneLabel(prefixInput.AccessibleName),26);Span(applyBox,FrameInput(prefixInput),35);
   previewHost=PhoneLabel("");Span(applyBox,previewHost,42);
   consent=PhoneLabel("");Span(applyBox,consent,42);
    historyChoice=new CloudSwitch{Text="授权本人已有 Codex 会话",AccessibleName="授权本人已有 Codex 会话",Caption="授权本人已有 Codex 会话",Checked=true,Dock=DockStyle.Fill};Span(applyBox,historyChoice,34);
   apply=PhoneButton("申请连接",()=>CheckPhone("apply"));
   Span(applyBox,apply,44);
   waitingHost=PhoneLabel("",true);Span(waitingBox,waitingHost,58);
   waitingText=PhoneLabel("");Span(waitingBox,waitingText,64);
   cancelRequest=PhoneButton("取消申请",()=>CheckPhone("cancel"));Span(waitingBox,cancelRequest,40);
   prefixInput.TextChanged+=(o,e)=>EnableConnect();
   prefixInput.KeyDown+=(o,e)=>{if(e.KeyCode==Keys.Enter){e.SuppressKeyPress=true;apply.PerformClick();}};
   poll.Tick+=(o,e)=>PollPhone();
   serverText=PhoneLabel("");Span(connectedBox,serverText,60);
   copyUrl=PhoneButton("复制地址",CopyAddress);
   openUrl=PhoneButton("在浏览器打开",OpenAddress);AddPair(connectedBox,copyUrl,openUrl,40);
   issue=PhoneButton("刷新引导码",()=>CheckPhone("invite"));Span(connectedBox,issue,42);
   firstCode=PhoneLabel("",true);Span(connectedBox,firstCode,62);
   relayToggle=PhoneButton("启用加密中继",()=>{
    if(!relayEnabled&&MessageBox.Show(this,"启用管理员授权的加密中继；原 Tunnel 保留。配对码仅供自己的手机使用。","加密中继",MessageBoxButtons.OKCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.OK)return;
    if(relayEnabled&&MessageBox.Show(this,"关闭中继会撤销现有中继配对，Tunnel 不受影响。","关闭加密中继",MessageBoxButtons.OKCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.OK)return;
    CheckPhone(relayEnabled?"relay-disable":"relay-enable");
   });
   relayPair=PhoneButton("中继配对码",()=>CheckPhone("relay-pair"));AddPair(connectedBox,relayToggle,relayPair,42);
   expiry.Tick+=(o,e)=>ClearCode();
   refreshPhone=Btn("重新检测",110);
   refreshPhone.Click+=(o,e)=>CheckPhone(refreshPhone.Text=="启动并检测"?"start":"status");
   buttons.Controls.Add(refreshPhone);
   root.Controls.Remove(orderPanel);
   var side=new Panel{Dock=DockStyle.Fill};root.Controls.Add(side,1,1);
   phoneSide=new Panel{Dock=DockStyle.Fill,Padding=new Padding(14,6,0,0),BackColor=Bg};
   miscSide=CreateMiscSide();side.Controls.AddRange(new Control[]{orderPanel,phoneSide,miscSide});
   var guide=PhoneLabel("在手机上使用",true);guide.Dock=DockStyle.Top;guide.Height=36;
   qrBox=new PictureBox{Dock=DockStyle.Top,Height=192,SizeMode=PictureBoxSizeMode.CenterImage,AccessibleName="已验证的工作站网址二维码"};
   sideHint=PhoneLabel("");sideHint.TextAlign=ContentAlignment.TopLeft;sideHint.Padding=new Padding(0,12,0,0);
   phoneSide.Controls.AddRange(new Control[]{sideHint,qrBox,guide});
   apply.EnabledChanged+=(o,e)=>PhonePalette();
   ShowBox(applyBox);
   tabs.Changed+=()=>{
    guideRevision++;
    bool phone=tabs.SelectedIndex==4,misc=tabs.SelectedIndex==5;
    phoneSide.Visible=refreshPhone.Visible=phone;miscSide.Visible=misc;
    orderPanel.Visible=!phone&&!misc;footer.Visible=okButton.Visible=!phone;
    AcceptButton=phone?null:okButton;cancel.Text=phone?"关闭":"取消";
    if(!phone){SetPhonePolling(false);ClearCode();}
    else if(Visible&&phoneHome!=null)CheckPhone("status");
   };
   Shown+=(o,e)=>{if(tabs.SelectedIndex==4&&phoneHome!=null)CheckPhone(File.Exists(Path.Combine(home,"application.dpapi"))?"boot":"status");};
   FormClosing+=(o,e)=>{if(committing)e.Cancel=true;};
   FormClosed+=(o,e)=>{SetPhonePolling(false);poll.Dispose();expiry.Dispose();if(qrBox.Image!=null)qrBox.Image.Dispose();};
  }
  TableLayoutPanel PhonePanel(){
   var p=new TableLayoutPanel{Dock=DockStyle.Top,ColumnCount=2,AutoSize=true,Margin=Padding.Empty};
   p.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50));p.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50));return p;
  }
  TextBox PhoneField(string name,int limit){
   return new TextBox{AccessibleName=name,Dock=DockStyle.Fill,MaxLength=limit,BorderStyle=BorderStyle.FixedSingle,BackColor=Surface,ForeColor=Ink};
  }
  void ShowBox(TableLayoutPanel panel){
   foreach(var p in new[]{connectedBox,applyBox,waitingBox})p.Visible=p==panel;
   if((phoneState.Tag as string)=="ok"&&panel==applyBox){phoneState.Text="申请专属网址";phoneHint.Text="选一个简短的名字，作为设备名和网址前缀。";}
   EnableConnect();
  }
  static string DomainText(string value){return Regex.Replace((value??"").Trim().ToLowerInvariant(),@"^https://","").TrimEnd('/');}
  void ClearCode(){expiry.Stop();firstCode.Text="";}
  void EnableConnect(){
   var prefix=prefixInput.Text.Trim().ToLowerInvariant();
   bool valid=Regex.IsMatch(prefix,@"^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$");
   bool configured=Regex.IsMatch(portalHost??"",@"^[a-z0-9.-]+\.[a-z]+$")&&Regex.IsMatch(zoneSuffix??"",@"^[a-z0-9.-]+\.[a-z]+$");
   previewHost.Text=!configured?"未配置管理站，请联系管理员获取正确的安装包。":valid?"https://"+prefix+"."+zoneSuffix+"/":prefix.Length>0?"仅限英文字母、数字和中间的短横线。":"例如  studio-01."+zoneSuffix;
   previewHost.ForeColor=valid&&configured?AccentInk:Muted;
   consent.Text=configured?"批准后自动配置，手机仍需登录 Pocket 账号。":"";
   consent.Visible=configured;applyBox.RowStyles[applyBox.GetRow(consent)].SizeType=configured?SizeType.Absolute:SizeType.AutoSize;
   apply.Enabled=!checking&&valid&&configured&&(phoneState.Tag as string)=="ok";
   PhonePalette();
  }
  void PhonePalette(){
   if(apply==null)return;if(historyChoice is CloudSwitch)((CloudSwitch)historyChoice).SetPalette(Bg,Track,Muted,Accent,Ink,OnAccent,AccentInk);
   apply.BackColor=apply.Enabled?Accent:Surface;apply.ForeColor=apply.Enabled?OnAccent:Muted;PrimaryBorder(apply,apply.Enabled);
   apply.FlatAppearance.MouseOverBackColor=apply.Enabled?AccentHover:Track;
  }
  void CopyAddress(){
   if(verifiedUrl==null)return;
   try{Clipboard.SetText(verifiedUrl);copyUrl.Text="已复制";}
   catch(System.Runtime.InteropServices.ExternalException){copyUrl.Text="复制失败，请重试";}
  }
  void OpenAddress(){
   if(verifiedUrl==null)return;
   try{Process.Start(new ProcessStartInfo(verifiedUrl){UseShellExecute=true});}
   catch(System.ComponentModel.Win32Exception){openUrl.Text="请复制到浏览器";}
  }
  // A stopped polling intent also fences a timer message that was already queued.
  void SetPhonePolling(bool active){phonePolling=active;if(active)poll.Start();else poll.Stop();}
  void PollPhone(){if(phonePolling&&!IsDisposed&&!Disposing&&tabs.SelectedIndex==4&&!checking)CheckPhone("poll");}
  async void CheckPhone(string action,bool automaticGuide=false){
   if(checking||phoneHome==null)return;
   guideRevision++;
   string requestedMode=(action=="invite"||action=="poll"||action=="status")&&relayPairShown?"relay":"";
   if(action=="invite"||action=="relay-pair"){
    if(!automaticGuide)guideAttempts=2;
    guideAwaitingVerification=true;
   }
   SetPhonePolling(false);
   checking=true;committing=action=="relay-enable"||action=="relay-disable"||action=="relay-pair"||action=="invite"||action=="start"||action=="apply"||action=="cancel"||(File.Exists(Path.Combine(phoneHome,"application.dpapi"))&&!File.Exists(Path.Combine(phoneHome,"node.json")));
   var create=action=="apply"?new ConnectionRequest{portal=portalHost,zone=zoneSuffix,prefix=prefixInput.Text.Trim().ToLowerInvariant(),includeHistory=historyChoice.Checked}:null;
   refreshPhone.Enabled=connectedBox.Enabled=applyBox.Enabled=waitingBox.Enabled=false;
   tabs.Enabled=!committing;
   if(action!="poll"){ClearCode();HideAddress();}
   if(action!="poll"){
    phoneState.Text=action=="apply"?"正在提交申请…":committing?"设置中…":"正在检测…";phoneHint.Text="正在核对本机服务、Codex 和受保护的访问地址。";
   }
   bool includeHistory=historyChoice.Checked;var result=await Task.Run(()=>PhoneStatus.Read(phoneHome,action,mode:requestedMode,create:create,includeHistory:includeHistory));
   if(IsDisposed||Disposing)return;
   checking=committing=false;refreshPhone.Enabled=connectedBox.Enabled=applyBox.Enabled=waitingBox.Enabled=tabs.Enabled=true;
   lastPhoneAction=action;DisplayPhone(result);
  }
  void HideAddress(){
   relayPairShown=false;verifiedUrl=null;serverText.Text="";qrBox.Visible=issue.Visible=copyUrl.Visible=openUrl.Visible=false;
   if(qrBox.Image!=null){var image=qrBox.Image;qrBox.Image=null;image.Dispose();}
   sideHint.Text="1    申请专属网址\r\n\r\n2    批准后在这里扫码\r\n\r\n3    首次设置账户\r\n\r\n仅本机使用可直接关闭。";
  }
  bool ValidGuide(PhoneStatus r){return r.first&&r.codeExpires>GuideCodeCache.Now&&Regex.IsMatch(r.code??"",@"\A[0-9]{8}\z");}
  void ShowGuide(PhoneStatus r){
   guideSatisfied=true;guideAwaitingVerification=false;
   if(tabs.SelectedIndex!=4)return;
   int remaining=Math.Max(1,(int)Math.Min(600000,Math.Max(1,r.codeExpires-GuideCodeCache.Now)));
   firstCode.Text="引导码  "+r.code+"    ·    "+(remaining<60000?"不足 1 分钟":Math.Ceiling(remaining/60000.0)+" 分钟内有效");
   expiry.Interval=remaining;expiry.Start();
  }
  void ResetGuide(string node){
   guideNode=node;guideAttempts=0;guideSatisfied=guideAwaitingVerification=false;
  }
  void DisplayPhone(PhoneStatus r){
   int revision=++guideRevision;
   HideAddress();ClearCode();
   bool ready=r.state=="ready",local=r.state=="local";
   bool relayReady=local&&r.relayOnline&&r.error==null&&!String.IsNullOrEmpty(r.nodeId);
   if(r.state=="unconfigured"&&!r.configured&&!r.pending&&r.error==null)ResetGuide(null);
   if((ready||local)&&!String.IsNullOrEmpty(r.nodeId)&&guideNode!=r.nodeId)ResetGuide(r.nodeId);
   if((ready||local)&&!r.first&&!String.IsNullOrEmpty(r.nodeId)){guideSatisfied=true;guideAwaitingVerification=false;}
   phoneState.Tag=r.codex;
   phoneState.Text=ready?"远程就绪":relayReady?"中继就绪":local?"本地运行":!r.configured&&r.codex!=null?"手机连接未配置":"无法确认连接";
   phoneState.ForeColor=ready||relayReady?AccentInk:Ink;
   phoneHint.Text=r.codex=="ok"?"Codex 已登录。":r.codex=="login"?"请先在官方 Codex 客户端登录，再重新检测。":r.codex=="missing"?"未找到 Codex，请安装官方客户端后重新检测。":"无法确认 Codex 登录状态。";
   SetPhonePolling(false);
   if(r.pending){
    ShowBox(waitingBox);waitingHost.Text=String.IsNullOrEmpty(r.host)?"已保留本机申请凭据":r.host;
    phoneState.Text=r.error!=null?"申请暂未确认":r.state=="creating"?"已批准 · 正在创建连接":"等待管理员批准";
    if(r.codex=="ok")phoneHint.Text="申请仅由这台电脑领取，重启后可继续查看。";
    bool retry=r.codex=="ok"||(!String.IsNullOrEmpty(r.host)&&(r.error=="runtime"||r.error=="timeout"||r.error=="existing-request"));
    waitingText.Text=retry?"保持此页打开，每 15 秒自动检查一次。\r\n批准后 10 分钟内可自动领取并连接。":"原申请尚未确认。请重新检测，确认前不会重复申请。";
    cancelRequest.Visible=r.state=="pending";
    if(phoneHome!=null&&tabs.SelectedIndex==4&&retry)SetPhonePolling(true);
   }else if(r.configured)ShowBox(connectedBox);
   else ShowBox(applyBox);
   refreshPhone.Text=r.configured&&!local&&!ready&&r.error=="local"?"启动并检测":"重新检测";
   if(local)serverText.Text=relayReady?"加密中继已就绪，公网 Tunnel 尚未核验。":"本机已响应，公网地址尚未通过核验。请检查 Tunnel 路由，稍后重新检测。";
   if(!r.configured&&!r.pending&&r.codex=="ok"){
    phoneState.Text="申请专属网址";phoneHint.Text="选一个简短的名字，作为设备名和网址前缀。";
    switch(r.state){
     case "rejected":phoneHint.Text="管理员已拒绝申请，可更换前缀后重新申请。";break;
     case "cancelled":phoneHint.Text="申请已取消，可以重新申请。";break;
     case "revoked":case "expired":case "complete":phoneHint.Text="申请已失效。可重新申请，已分配的网址请联系管理员重签。";break;
     case "review":phoneHint.Text="创建结果待管理员核对。请勿重复申请此网址。";break;
     case "conflict":phoneHint.Text="此前缀不可用，请换一个。";break;
    }
   }
   if(ready){
    verifiedUrl=r.url;serverText.Text=r.url;phoneHint.Text+="  "+DateTime.Now.ToString("HH:mm:ss")+" 已核验 HTTPS。";
    copyUrl.Text="复制地址";openUrl.Text="在浏览器打开";copyUrl.Visible=openUrl.Visible=true;
    qrBox.Image=RenderQR(r.qr,Math.Min(qrBox.ClientSize.Width,qrBox.ClientSize.Height));qrBox.Visible=true;
    sideHint.Text=r.first?"扫描后点「首次设置」。在电脑上生成引导码，由本人设置用户名和密码。":"用手机相机扫码，输入此节点的账户和密码。二维码仅包含网址。";
   }
   else if(relayReady)sideHint.Text="点击「中继配对码」，在手机上扫码并登录。首次设置使用这里的引导码。";
   if(ready||relayReady){
    issue.Visible=r.first;
    if(ValidGuide(r))ShowGuide(r);
    else if(r.first&&r.codeExpires>GuideCodeCache.Now){
     // The server already has a valid guide: a lost/cached-unavailable reply must not rotate it silently.
     guideSatisfied=true;guideAwaitingVerification=false;
     if(tabs.SelectedIndex==4)firstCode.Text="已有有效引导码；如未显示，请点击刷新引导码。";
    }else if(r.first&&tabs.SelectedIndex==4){
     bool readOnlyPair=r.relayUrl!=null&&(lastPhoneAction=="poll"||lastPhoneAction=="status");
     bool verifiedStatus=r.error==null&&lastPhoneAction!="invite"&&lastPhoneAction!="relay-pair"&&!readOnlyPair;
     if(!guideSatisfied&&guideAttempts<2&&verifiedStatus&&!String.IsNullOrEmpty(guideNode)&&phoneHome!=null&&IsHandleCreated){
      BeginInvoke((Action)(()=>{
       if(IsDisposed||Disposing||tabs.SelectedIndex!=4||checking||revision!=guideRevision)return;
       guideAttempts++;CheckPhone("invite",true);
      }));
     }else if(guideAttempts>=2||guideSatisfied||readOnlyPair){
      guideAwaitingVerification=false;firstCode.Text="引导码未显示，请点击刷新引导码。";
     }else if(guideAwaitingVerification)firstCode.Text="正在核对引导码状态…";
    }
   }
      relayEnabled=r.relayEnabled;
   relayToggle.Text=r.relayEnabled?"关闭加密中继":"启用加密中继";
   relayPair.Enabled=(ready||relayReady)&&r.relayOnline;
   if(r.relayEnabled)serverText.Text+="\r\n中继："+(r.relayOnline?"已连接":"等待连接，点重新检查");
   if((ready||relayReady)&&r.relayOnline&&r.relayUrl!=null&&r.relayQr!=null){
    if(qrBox.Image!=null)qrBox.Image.Dispose();
    qrBox.Image=RenderQR(r.relayQr,Math.Min(qrBox.ClientSize.Width,qrBox.ClientSize.Height));qrBox.Visible=true;
    sideHint.Text=r.first?"加密中继配对码，仅供自己的手机扫描。请勿分享。扫描后使用引导码创建 Pocket 账号。":"Pocket 账号已注册。仅供自己的手机扫码登录，请勿分享配对码。";
    relayPairShown=true;verifiedUrl=r.relayUrl;copyUrl.Text="复制配对链接";copyUrl.Visible=true;openUrl.Visible=false;
    if(ValidGuide(r))ShowGuide(r);
    if(r.first&&tabs.SelectedIndex==4&&phoneHome!=null)SetPhonePolling(true);
   }else if(tabs.SelectedIndex==4&&r.configured&&(!ready||r.first||r.relayEnabled&&!r.relayOnline))SetPhonePolling(true);
   if(guideAwaitingVerification&&tabs.SelectedIndex==4&&phoneHome!=null)SetPhonePolling(true);
    switch(r.error){
    case "relay-authorization":phoneHint.Text="管理站尚未配置或未授权中继，原 Tunnel 不受影响。";break;
    case "history":phoneHint.Text="无法读取当前 Codex 工作区，请重新检查登录状态。";break;
     case "prefix":phoneHint.Text="前缀不可用，请换一个或联系管理员。";break;
    case "limited":phoneHint.Text="请求过多，稍后将自动核对申请状态。";break;
    case "interrupted":phoneHint.Text="暂时无法确认申请进度，恢复连接后将自动查询。";break;
    case "existing-request":phoneHint.Text="已有未确认申请，将继续核对原申请，不会重复创建。";break;
    case "receipt":phoneHint.Text="无法读取本机申请。请用原 Windows 用户打开并检查目录权限。";break;
    case "runtime":phoneHint.Text="运行组件不可用。请完整解压原包，再重新检测。";break;
    case "invite":phoneHint.Text="邀请无效、过期或已使用，请联系管理员。";break;
    case "domain":phoneHint.Text="请输入合法的公网 HTTPS 域名，不含端口、路径或参数。";break;
    case "token":case "response":phoneHint.Text="无法验证专用 Tunnel 或邀请响应。请核对授权。";break;
    case "existing":case "incomplete":phoneHint.Text="发现已有节点资料，已停止配置以保护原数据。";break;
    case "legacy":serverText.Text="此配置由管理员或 Access 保护，请沿用原授权入口。";break;
    case "local":serverText.Text="尚未确认本机服务。请检查登录状态和端口占用，再启动并检测。";break;
    case "identity":serverText.Text="无法核对节点身份，已隐藏访问地址。";break;
    case "failed":case "timeout":phoneHint.Text="未完成核验。请检查网络和配置，邀请可能已使用，请先核对。";break;
   }
   if(r.configured&&(r.ackPending||r.receiptCleanupPending)){
    phoneHint.Text+="  ·  "+(r.receiptCleanupPending?"本地申请记录待清理":"审批记录待同步");
    if(tabs.SelectedIndex==4&&phoneHome!=null)SetPhonePolling(true);
   }
   EnableConnect();
  }
  static Bitmap RenderQR(string[] rows,int available){
   int n=rows.Length,scale=Math.Max(1,available/(n+8));
   var bmp=new Bitmap((n+8)*scale,(n+8)*scale);
   using(var g=Graphics.FromImage(bmp)){
    g.Clear(Color.White);
    for(int y=0;y<n;y++)for(int x=0;x<n;x++)if(rows[y][x]=='1')g.FillRectangle(Brushes.Black,(x+4)*scale,(y+4)*scale,scale,scale);
   }
   return bmp;
  }
 }
}
