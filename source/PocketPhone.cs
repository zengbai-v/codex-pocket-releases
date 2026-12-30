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
  public bool configured{get;set;} public bool first{get;set;} public bool launch{get;set;}
  public string url{get;set;} public string[] qr{get;set;} public string code{get;set;} public string nodeId{get;set;} public double codeExpires{get;set;}
  public bool discard{get;set;} public bool pending{get;set;} public string host{get;set;}
  public static PhoneStatus Read(string home,string action,string mode="",string address="",string credential="",ConnectionRequest create=null,bool includeHistory=false){
   var app=AppRoot;
   var ps=new ProcessStartInfo(Path.Combine(app,"bin","node.exe"),"--no-warnings phone.cjs"){
    WorkingDirectory=app,CreateNoWindow=true,UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true
   };
   ps.EnvironmentVariables["POCKET_HOME"]=home;
   var json=new JavaScriptSerializer();
   var file=Path.Combine(home,"application.dpapi");
   try{
    var application=ConnectionRequest.Load(file,create);
    var payload=json.Serialize(new{action,mode,address,credential,application,includeHistory,approved=action=="connect"||action=="apply"});
    using(var p=Process.Start(ps)){
     var output=p.StandardOutput.ReadToEndAsync();var error=p.StandardError.ReadToEndAsync();
     var data=Encoding.UTF8.GetBytes(payload);
     p.StandardInput.BaseStream.Write(data,0,data.Length);p.StandardInput.Close();
     if(!p.WaitForExit(60000)){p.Kill();return new PhoneStatus{error="timeout"};}
     if(p.ExitCode!=0||error.Result.Length!=0)return new PhoneStatus{error="runtime"};
     var reply=json.Deserialize<PhoneStatus>(output.Result)??new PhoneStatus{error="runtime"};
     if(application!=null){
      if(reply.discard)File.Delete(file);
      reply.pending=!reply.discard&&!reply.configured;
      reply.host=application.prefix+"."+application.zone;
     }
     if(reply.state=="ready"){if(!reply.first)GuideCodeCache.Clear(home);else if(reply.code!=null)GuideCodeCache.Save(home,reply.nodeId,reply.code,reply.codeExpires);else{double expiry;string cached=GuideCodeCache.Load(home,reply.nodeId,out expiry);if(expiry==reply.codeExpires)reply.code=cached;}}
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
   }catch(CryptographicException){return new PhoneStatus{error="receipt"};}
   catch(UnauthorizedAccessException){return new PhoneStatus{error="receipt"};}
   catch(System.ComponentModel.Win32Exception){return new PhoneStatus{error="runtime"};}
   catch(IOException){return new PhoneStatus{error="runtime"};}
   catch(InvalidOperationException){return new PhoneStatus{error="runtime"};}
   catch(ArgumentException){return new PhoneStatus{error="runtime"};}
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
  string phoneHome,verifiedUrl;bool selfHost,checking,committing,autoGuideRequested;
  Panel phonePage,phoneSide;
  TableLayoutPanel setupBox,connectedBox,applyBox,advancedBox,waitingBox;
  TextBox prefixInput,portalInput,zoneInput;
  Label previewHost,consent,waitingHost,waitingText;
  Button apply,cancelRequest;CheckBox historyChoice;
  readonly Timer poll=new Timer{Interval=15000};
  Label phoneState,phoneHint,accessHint,addressLabel,secretLabel,serverText,sideHint,firstCode;
  TextBox hostInput,credentialInput;
  Button claimMode,selfMode,connect,refreshPhone,issue,copyUrl,openUrl;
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
   setupBox=new TableLayoutPanel{Dock=DockStyle.Top,ColumnCount=2,AutoSize=true,Margin=Padding.Empty};
   setupBox.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50));setupBox.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50));

   claimMode=PhoneButton("使用邀请",()=>SelectMode(false));selfMode=PhoneButton("自建入口",()=>SelectMode(true));
   AddPair(setupBox,claimMode,selfMode,39);
   accessHint=PhoneLabel("");Span(setupBox,accessHint,49);
   addressLabel=PhoneLabel("");secretLabel=PhoneLabel("");
   hostInput=new TextBox{Dock=DockStyle.Fill,BorderStyle=BorderStyle.FixedSingle,MaxLength=262,BackColor=Surface,ForeColor=Ink};
   credentialInput=new TextBox{Dock=DockStyle.Fill,BorderStyle=BorderStyle.FixedSingle,UseSystemPasswordChar=true,MaxLength=4096,BackColor=Surface,ForeColor=Ink};
   Span(setupBox,addressLabel,24);Span(setupBox,hostInput,32);Span(setupBox,secretLabel,24);Span(setupBox,credentialInput,32);
   connect=PhoneButton("授权并连接",ConfirmConnection);AddPair(setupBox,PhoneButton("返回申请",()=>ShowBox(applyBox)),connect,42);
   connectedBox=new TableLayoutPanel{Dock=DockStyle.Top,ColumnCount=2,AutoSize=true,Margin=Padding.Empty};
   connectedBox.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50));connectedBox.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50));
   // The two views share one slot so hidden fields never reserve scroll space.
   Row(page,272);
   var slot=new Panel{Dock=DockStyle.Fill,Margin=Padding.Empty};
   page.Controls.Add(slot,0,2);page.SetColumnSpan(slot,2);
   applyBox=PhonePanel();advancedBox=PhonePanel();waitingBox=PhonePanel();
   slot.Controls.AddRange(new Control[]{setupBox,connectedBox,applyBox,advancedBox,waitingBox});
   var preset=ConnectionRequest.Preset();
   prefixInput=PhoneField("用户名或域名前缀",48);
   portalInput=PhoneField("管理站 HTTPS 域名",253);portalInput.Text=preset.portal;
   zoneInput=PhoneField("分配的域名后缀",251);zoneInput.Text=preset.zone;
   Span(applyBox,PhoneLabel(prefixInput.AccessibleName),26);Span(applyBox,prefixInput,35);
   previewHost=PhoneLabel("");Span(applyBox,previewHost,42);
   consent=PhoneLabel("");Span(applyBox,consent,62);
    historyChoice=new CloudSwitch{Text="授权本人已有 Codex 会话",AccessibleName="授权本人已有 Codex 会话",Caption="授权本人已有 Codex 会话（可取消）",Checked=true,Dock=DockStyle.Fill};Span(applyBox,historyChoice,34);
   apply=PhoneButton("申请连接",()=>CheckPhone("apply"));
   AddPair(applyBox,PhoneButton("高级设置",()=>ShowBox(advancedBox)),apply,44);
   foreach(var field in new[]{portalInput,zoneInput}){
    Span(advancedBox,PhoneLabel(field.AccessibleName),26);Span(advancedBox,field,34);
   }
   Span(advancedBox,PhoneLabel("请核对管理员提供的地址。只向你信任的管理站申请。"),44);
   AddPair(advancedBox,PhoneButton("已有邀请或自建",()=>SelectMode(false)),PhoneButton("返回申请",()=>ShowBox(applyBox)),42);
   waitingHost=PhoneLabel("",true);Span(waitingBox,waitingHost,58);
   waitingText=PhoneLabel("");Span(waitingBox,waitingText,64);
   cancelRequest=PhoneButton("取消申请",()=>CheckPhone("cancel"));Span(waitingBox,cancelRequest,40);
   foreach(var field in new[]{prefixInput,portalInput,zoneInput})field.TextChanged+=(o,e)=>EnableConnect();
   prefixInput.KeyDown+=(o,e)=>{if(e.KeyCode==Keys.Enter){e.SuppressKeyPress=true;apply.PerformClick();}};
   poll.Tick+=(o,e)=>{if(tabs.SelectedIndex==4&&!checking)CheckPhone("poll");};
   serverText=PhoneLabel("");Span(connectedBox,serverText,60);
   copyUrl=PhoneButton("复制地址",CopyAddress);
   openUrl=PhoneButton("在浏览器打开",OpenAddress);AddPair(connectedBox,copyUrl,openUrl,40);
   issue=PhoneButton("刷新引导码",()=>CheckPhone("invite"));Span(connectedBox,issue,42);
   firstCode=PhoneLabel("",true);Span(connectedBox,firstCode,62);
   expiry.Tick+=(o,e)=>ClearCode();
   refreshPhone=Btn("重新检测",110);
   refreshPhone.Click+=(o,e)=>CheckPhone(refreshPhone.Text=="启动并检测"?"start":"status");
   buttons.Controls.Add(refreshPhone);
   root.Controls.Remove(orderPanel);
   var side=new Panel{Dock=DockStyle.Fill};root.Controls.Add(side,1,1);
   phoneSide=new Panel{Dock=DockStyle.Fill,Padding=new Padding(14,6,0,0),BackColor=Bg};
   side.Controls.AddRange(new Control[]{orderPanel,phoneSide});
   var guide=PhoneLabel("在手机上使用",true);guide.Dock=DockStyle.Top;guide.Height=36;
   qrBox=new PictureBox{Dock=DockStyle.Top,Height=192,SizeMode=PictureBoxSizeMode.CenterImage,AccessibleName="已验证的工作站网址二维码"};
   sideHint=PhoneLabel("");sideHint.TextAlign=ContentAlignment.TopLeft;sideHint.Padding=new Padding(0,12,0,0);
   phoneSide.Controls.AddRange(new Control[]{sideHint,qrBox,guide});
   hostInput.TextChanged+=(o,e)=>EnableConnect();credentialInput.TextChanged+=(o,e)=>EnableConnect();
   connect.EnabledChanged+=(o,e)=>PhonePalette();
   ShowBox(applyBox);
   tabs.Changed+=()=>{
    bool phone=tabs.SelectedIndex==4;
    phoneSide.Visible=refreshPhone.Visible=phone;
    orderPanel.Visible=footer.Visible=okButton.Visible=!phone;
    AcceptButton=phone?null:okButton;cancel.Text=phone?"关闭":"取消";
    if(!phone){poll.Stop();ClearCode();credentialInput.Clear();}
    else if(Visible&&phoneHome!=null)CheckPhone("status");
   };
   Shown+=(o,e)=>{if(tabs.SelectedIndex==4&&phoneHome!=null)CheckPhone(File.Exists(Path.Combine(home,"application.dpapi"))?"boot":"status");};
   FormClosing+=(o,e)=>{if(committing)e.Cancel=true;};
   FormClosed+=(o,e)=>{poll.Dispose();expiry.Dispose();if(qrBox.Image!=null)qrBox.Image.Dispose();};
  }
  TableLayoutPanel PhonePanel(){
   var p=new TableLayoutPanel{Dock=DockStyle.Top,ColumnCount=2,AutoSize=true,Margin=Padding.Empty};
   p.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50));p.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50));return p;
  }
  TextBox PhoneField(string name,int limit){
   return new TextBox{AccessibleName=name,Dock=DockStyle.Fill,MaxLength=limit,BorderStyle=BorderStyle.FixedSingle,BackColor=Surface,ForeColor=Ink};
  }
  void ShowBox(TableLayoutPanel panel){
   foreach(var p in new[]{setupBox,connectedBox,applyBox,advancedBox,waitingBox})p.Visible=p==panel;
   if((phoneState.Tag as string)=="ok"&&(panel==advancedBox||panel==setupBox||panel==applyBox)){
    phoneState.Text=panel==advancedBox?"高级设置":panel==setupBox?"已有连接方式":"申请专属网址";
    phoneHint.Text=panel==applyBox?"选一个简短的名字，作为设备名和网址前缀。":panel==advancedBox?"可以更换管理站，或使用已有邀请和自建入口。":"先选择连接方式，再核对目标地址。";
   }
   if(panel!=setupBox)credentialInput.Clear();
   EnableConnect();
  }
  static string DomainText(TextBox f){return Regex.Replace(f.Text.Trim().ToLowerInvariant(),@"^https://","").TrimEnd('/');}
  void ClearCode(){expiry.Stop();firstCode.Text="";}
  void EnableConnect(){
   connect.Enabled=!checking&&(phoneState.Tag as string)=="ok"&&hostInput.Text.Trim().Length>0&&credentialInput.Text.Trim().Length>0;
   var prefix=prefixInput.Text.Trim().ToLowerInvariant();
   string portal=DomainText(portalInput),zone=DomainText(zoneInput);
   bool valid=Regex.IsMatch(prefix,@"^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$");
   bool configured=Regex.IsMatch(portal,@"^[a-z0-9.-]+\.[a-z]+$")&&Regex.IsMatch(zone,@"^[a-z0-9.-]+\.[a-z]+$");
   previewHost.Text=!configured?"请在高级设置中填写管理站和域名后缀。":valid?"https://"+prefix+"."+zone+"/":prefix.Length>0?"仅限英文字母、数字和中间的短横线。":"例如  studio-01."+zone;
   previewHost.ForeColor=valid&&configured?Accent:Muted;
   consent.Text=configured?"管理站  "+portal+"\r\n申请即授权本机在批准后连接专用隧道，手机仍需登录。":"已有一次性邀请或专用隧道？可在高级设置中连接。";
   apply.Enabled=!checking&&valid&&configured&&(phoneState.Tag as string)=="ok";
   PhonePalette();
  }
  void SelectMode(bool self){
   ShowBox(setupBox);
   selfHost=self;credentialInput.Clear();hostInput.Clear();
   addressLabel.Text=hostInput.AccessibleName=self?"你的节点 HTTPS 域名":"管理员 HTTPS 域名";
   secretLabel.Text=credentialInput.AccessibleName=self?"专用 Tunnel 令牌":"管理员发放的一次性邀请";
   accessHint.Text=self?"先在 Cloudflare 授权专用域名和 Tunnel，仅路由到 http://127.0.0.1:38765。":"使用管理员提供的地址和一次性邀请，请先核对域名。";
   PhonePalette();
  }
  void PhonePalette(){
   if(claimMode==null)return;if(historyChoice is CloudSwitch)((CloudSwitch)historyChoice).SetPalette(Bg,Track,Muted,Accent,Ink);
   foreach(var b in new[]{claimMode,selfMode,connect,apply}){
    bool selected=b==connect||b==apply?b.Enabled:(selfHost?b==selfMode:b==claimMode);
    b.BackColor=selected?Accent:Surface;b.ForeColor=selected?Bg:Ink;
    b.FlatAppearance.MouseOverBackColor=selected?(light?Color.FromArgb(0,103,80):Color.FromArgb(130,232,190)):Track;
   }
  }
  void ConfirmConnection(){
   if(!System.Text.RegularExpressions.Regex.IsMatch(hostInput.Text.Trim(),@"^(?:https://)?[A-Za-z0-9.-]+/?$",System.Text.RegularExpressions.RegexOptions.IgnoreCase)){
    phoneHint.Text="请填写管理站或节点域名，不要包含凭据、路径或参数。";return;
   }
   string what=(historyChoice.Checked?"将授权本人已有 Codex 会话。\n":"仅授权 Pocket 新建会话。\n")+(selfHost?"使用已获授权的专用 Tunnel，让手机通过此域名访问本机。":"将一次性邀请发送给此管理站，并启动其分配的专用 Tunnel。");
   if(MessageBox.Show(this,what+"\n\n"+hostInput.Text.Trim()+"\n\n仅开放 Pocket 登录页，工作区需登录后访问。继续吗？","确认手机连接",MessageBoxButtons.OKCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.OK)return;
   CheckPhone("connect");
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
  async void CheckPhone(string action){
   if(checking||phoneHome==null)return;
   poll.Stop();
   checking=true;committing=action=="connect"||action=="invite"||action=="start"||action=="apply"||action=="cancel"||File.Exists(Path.Combine(phoneHome,"application.dpapi"));
   var create=action=="apply"?new ConnectionRequest{portal=DomainText(portalInput),zone=DomainText(zoneInput),prefix=prefixInput.Text.Trim().ToLowerInvariant(),includeHistory=historyChoice.Checked}:null;
   string address=hostInput.Text,credential=action=="connect"?credentialInput.Text:"",mode=selfHost?"self":"claim";
   if(committing)credentialInput.Clear();
   refreshPhone.Enabled=setupBox.Enabled=connectedBox.Enabled=applyBox.Enabled=advancedBox.Enabled=waitingBox.Enabled=false;
   tabs.Enabled=!committing;
   if(action!="poll"){ClearCode();HideAddress();}
   if(action!="poll"){
    phoneState.Text=action=="apply"?"正在提交申请…":committing?"设置中…":"正在检测…";phoneHint.Text="正在核对本机服务、Codex 和受保护的访问地址。";
   }
   bool includeHistory=historyChoice.Checked;var result=await Task.Run(()=>PhoneStatus.Read(phoneHome,action,mode,address,credential,create,includeHistory));
   if(IsDisposed||Disposing)return;
   checking=committing=false;refreshPhone.Enabled=setupBox.Enabled=connectedBox.Enabled=applyBox.Enabled=advancedBox.Enabled=waitingBox.Enabled=tabs.Enabled=true;
   DisplayPhone(result);
  }
  void HideAddress(){
   verifiedUrl=null;serverText.Text="";qrBox.Visible=issue.Visible=copyUrl.Visible=openUrl.Visible=false;
   if(qrBox.Image!=null){var image=qrBox.Image;qrBox.Image=null;image.Dispose();}
   sideHint.Text="1    申请专属网址\r\n\r\n2    批准后在这里扫码\r\n\r\n3    首次设置账户\r\n\r\n仅本机使用可直接关闭。";
  }
  void DisplayPhone(PhoneStatus r){
   HideAddress();ClearCode();
   bool ready=r.state=="ready",local=r.state=="local";
   phoneState.Tag=r.codex;
   phoneState.Text=ready?"远程就绪":local?"本地运行":!r.configured&&r.codex!=null?"手机连接未配置":"无法确认连接";
   phoneState.ForeColor=ready?Accent:Ink;
   phoneHint.Text=r.codex=="ok"?"Codex 已登录。":r.codex=="login"?"请先在官方 Codex 客户端登录，再重新检测。":r.codex=="missing"?"未找到 Codex，请安装官方客户端后重新检测。":"无法确认 Codex 登录状态。";
   poll.Stop();
   if(r.pending){
    ShowBox(waitingBox);waitingHost.Text=r.host;
    phoneState.Text=r.error!=null?"申请暂未确认":r.state=="creating"?"已批准 · 正在创建连接":"等待管理员批准";
    if(r.codex=="ok")phoneHint.Text="申请仅由这台电脑领取，重启后可继续查看。";
    waitingText.Text="保持此页打开，每 15 秒自动检查一次。\r\n批准后 10 分钟内可自动领取并连接。";
    cancelRequest.Visible=r.state=="pending";
    if(phoneHome!=null&&tabs.SelectedIndex==4&&r.codex=="ok")poll.Start();
   }else if(r.configured)ShowBox(connectedBox);
   else if(!setupBox.Visible&&!advancedBox.Visible||r.discard)ShowBox(applyBox);
   refreshPhone.Text=r.configured&&!local&&!ready&&r.error=="local"?"启动并检测":"重新检测";
   if(local)serverText.Text="本机已响应，公网地址尚未通过核验。请检查 Tunnel 路由，稍后重新检测。";
   if(!r.configured&&!r.pending&&r.codex=="ok"&&!setupBox.Visible&&!advancedBox.Visible){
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
    issue.Visible=r.first;
     if(r.first&&r.code==null&&!autoGuideRequested&&tabs.SelectedIndex==4){autoGuideRequested=true;BeginInvoke((Action)(()=>{if(!IsDisposed&&tabs.SelectedIndex==4)CheckPhone("invite");}));}
    if(r.code!=null&&tabs.SelectedIndex==4){autoGuideRequested=true;firstCode.Text="引导码  "+r.code+"    ·    10 分钟内有效";expiry.Interval=Math.Max(1,(int)Math.Min(600000,Math.Max(1,r.codeExpires-GuideCodeCache.Now)));expiry.Start();}
   }
   if(tabs.SelectedIndex==4&&r.configured&&(!ready||r.first))poll.Start();
    switch(r.error){
    case "history":phoneHint.Text="无法读取当前 Codex 工作区，请重新检查登录状态。";break;
     case "prefix":phoneHint.Text="前缀不可用或后缀不匹配，请换一个前缀或核对高级设置。";break;
    case "limited":phoneHint.Text="请求过多，稍后将自动核对申请状态。";break;
    case "interrupted":phoneHint.Text="暂时无法确认申请进度，恢复连接后将自动查询。";break;
    case "receipt":phoneHint.Text="无法读取本机申请。请用原 Windows 用户打开并检查目录权限。";break;
    case "runtime":phoneHint.Text="运行组件不可用。请完整解压原包，再重新检测。";break;
    case "invite":phoneHint.Text="邀请无效、过期或已使用。请核对管理员地址和邀请。";break;
    case "domain":phoneHint.Text="请输入合法的公网 HTTPS 域名，不含端口、路径或参数。";break;
    case "token":case "response":phoneHint.Text="无法验证专用 Tunnel 或邀请响应。请核对授权。";break;
    case "existing":case "incomplete":phoneHint.Text="发现已有节点资料，已停止配置以保护原数据。";break;
    case "legacy":serverText.Text="此配置由管理员或 Access 保护，请沿用原授权入口。";break;
    case "local":serverText.Text="尚未确认本机服务。请检查登录状态和端口占用，再启动并检测。";break;
    case "identity":serverText.Text="无法核对节点身份，已隐藏访问地址。";break;
    case "failed":case "timeout":phoneHint.Text="未完成核验。请检查网络和配置，邀请可能已使用，请先核对。";break;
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
