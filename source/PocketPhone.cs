using System;
using System.IO;
using System.Drawing;
using System.Diagnostics;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace PocketHud {
 internal sealed class PhoneStatus {
  public static string AppRoot;
  public string state{get;set;} public string error{get;set;} public string codex{get;set;}
  public bool configured{get;set;} public bool first{get;set;} public bool launch{get;set;}
  public string url{get;set;} public string[] qr{get;set;} public string code{get;set;}
  public static PhoneStatus Read(string home,string action,string mode="",string address="",string credential=""){
   var app=AppRoot;
   var ps=new ProcessStartInfo(Path.Combine(app,"bin","node.exe"),"--no-warnings phone.cjs"){
    WorkingDirectory=app,CreateNoWindow=true,UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true
   };
   ps.EnvironmentVariables["POCKET_HOME"]=home;
   var json=new JavaScriptSerializer();
   var payload=json.Serialize(new{action,mode,address,credential,approved=action=="connect"});
   try{
    using(var p=Process.Start(ps)){
     var output=p.StandardOutput.ReadToEndAsync();var error=p.StandardError.ReadToEndAsync();
     var data=Encoding.UTF8.GetBytes(payload);
     p.StandardInput.BaseStream.Write(data,0,data.Length);p.StandardInput.Close();
     if(!p.WaitForExit(60000)){p.Kill();return new PhoneStatus{error="timeout"};}
     if(p.ExitCode!=0||error.Result.Length!=0)return new PhoneStatus{error="runtime"};
     var reply=json.Deserialize<PhoneStatus>(output.Result)??new PhoneStatus{error="runtime"};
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
   }catch(System.ComponentModel.Win32Exception){return new PhoneStatus{error="runtime"};}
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
  string phoneHome,verifiedUrl;bool selfHost,checking,committing;
  Panel phonePage,phoneSide;
  TableLayoutPanel setupBox,connectedBox;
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

   claimMode=PhoneButton("使用邀请 · 推荐",()=>SelectMode(false));selfMode=PhoneButton("自建入口",()=>SelectMode(true));
   AddPair(setupBox,claimMode,selfMode,39);
   accessHint=PhoneLabel("");Span(setupBox,accessHint,49);
   addressLabel=PhoneLabel("");secretLabel=PhoneLabel("");
   hostInput=new TextBox{Dock=DockStyle.Fill,BorderStyle=BorderStyle.FixedSingle,MaxLength=262,BackColor=Surface,ForeColor=Ink};
   credentialInput=new TextBox{Dock=DockStyle.Fill,BorderStyle=BorderStyle.FixedSingle,UseSystemPasswordChar=true,MaxLength=4096,BackColor=Surface,ForeColor=Ink};
   Span(setupBox,addressLabel,24);Span(setupBox,hostInput,32);Span(setupBox,secretLabel,24);Span(setupBox,credentialInput,32);
   connect=PhoneButton("授权并连接",ConfirmConnection);Span(setupBox,connect,42);
   connectedBox=new TableLayoutPanel{Dock=DockStyle.Top,ColumnCount=2,AutoSize=true,Margin=Padding.Empty};
   connectedBox.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50));connectedBox.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,50));
   // The two views share one slot so hidden fields never reserve scroll space.
   Row(page,272);
   var slot=new Panel{Dock=DockStyle.Fill,Margin=Padding.Empty};
   slot.Controls.AddRange(new Control[]{setupBox,connectedBox});page.Controls.Add(slot,0,2);page.SetColumnSpan(slot,2);
   serverText=PhoneLabel("");Span(connectedBox,serverText,60);
   copyUrl=PhoneButton("复制地址",CopyAddress);
   openUrl=PhoneButton("在浏览器打开",OpenAddress);AddPair(connectedBox,copyUrl,openUrl,40);
   issue=PhoneButton("生成首次设置引导码",()=>CheckPhone("invite"));Span(connectedBox,issue,42);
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
   SelectMode(false);
   tabs.Changed+=()=>{
    bool phone=tabs.SelectedIndex==4;
    phoneSide.Visible=refreshPhone.Visible=phone;
    orderPanel.Visible=footer.Visible=okButton.Visible=!phone;
    AcceptButton=phone?null:okButton;cancel.Text=phone?"关闭":"取消";
    if(!phone){ClearCode();credentialInput.Clear();}
    else if(Visible&&phoneHome!=null)CheckPhone("status");
   };
   Shown+=(o,e)=>{if(tabs.SelectedIndex==4&&phoneHome!=null)CheckPhone("status");};
   FormClosing+=(o,e)=>{if(committing)e.Cancel=true;};
   FormClosed+=(o,e)=>{expiry.Dispose();if(qrBox.Image!=null)qrBox.Image.Dispose();};
  }
  void ClearCode(){expiry.Stop();firstCode.Text="";}
  void EnableConnect(){
   connect.Enabled=!checking&&(phoneState.Tag as string)=="ok"&&hostInput.Text.Trim().Length>0&&credentialInput.Text.Trim().Length>0;
  }
  void SelectMode(bool self){
   selfHost=self;credentialInput.Clear();hostInput.Clear();
   addressLabel.Text=hostInput.AccessibleName=self?"你的节点 HTTPS 域名":"管理员 HTTPS 域名";
   secretLabel.Text=credentialInput.AccessibleName=self?"专用 Tunnel 令牌":"管理员发放的一次性邀请";
   accessHint.Text=self?"先在 Cloudflare 授权专用域名和 Tunnel，仅路由到 http://127.0.0.1:38765。":"使用管理员提供的地址和一次性邀请，请先核对域名。";
   PhonePalette();
  }
  void PhonePalette(){
   if(claimMode==null)return;
   foreach(var b in new[]{claimMode,selfMode,connect}){
    bool selected=b==connect?connect.Enabled:(selfHost?b==selfMode:b==claimMode);
    b.BackColor=selected?Accent:Surface;b.ForeColor=selected?Bg:Ink;
    b.FlatAppearance.MouseOverBackColor=selected?(light?Color.FromArgb(0,103,80):Color.FromArgb(130,232,190)):Track;
   }
  }
  void ConfirmConnection(){
   if(!System.Text.RegularExpressions.Regex.IsMatch(hostInput.Text.Trim(),@"^(?:https://)?[A-Za-z0-9.-]+/?$",System.Text.RegularExpressions.RegexOptions.IgnoreCase)){
    phoneHint.Text="请填写管理站或节点域名，不要包含凭据、路径或参数。";return;
   }
   string what=selfHost?"使用已获授权的专用 Tunnel，让手机通过此域名访问本机。":"将一次性邀请发送给此管理站，并启动其分配的专用 Tunnel。";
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
   checking=true;committing=action=="connect"||action=="invite"||action=="start";
   string address=hostInput.Text,credential=action=="connect"?credentialInput.Text:"",mode=selfHost?"self":"claim";
   if(committing)credentialInput.Clear();
   refreshPhone.Enabled=setupBox.Enabled=connectedBox.Enabled=false;
   tabs.Enabled=!committing;
   ClearCode();HideAddress();
   phoneState.Text=committing?"设置中…":"正在检测…";phoneHint.Text="正在核对本机服务、Codex 和受保护的访问地址。";
   var result=await Task.Run(()=>PhoneStatus.Read(phoneHome,action,mode,address,credential));
   if(IsDisposed||Disposing)return;
   checking=committing=false;refreshPhone.Enabled=setupBox.Enabled=connectedBox.Enabled=tabs.Enabled=true;
   DisplayPhone(result);
  }
  void HideAddress(){
   verifiedUrl=null;serverText.Text="";qrBox.Visible=issue.Visible=copyUrl.Visible=openUrl.Visible=false;
   if(qrBox.Image!=null){var image=qrBox.Image;qrBox.Image=null;image.Dispose();}
   sideHint.Text="1    在电脑上授权连接\r\n\r\n2    用手机相机扫描二维码\r\n\r\n3    首次设置账户\r\n\r\n仅用本机可关闭此页。";
  }
  void DisplayPhone(PhoneStatus r){
   HideAddress();ClearCode();
   bool ready=r.state=="ready",local=r.state=="local";
   phoneState.Tag=r.codex;
   phoneState.Text=ready?"远程就绪":local?"本地运行":!r.configured&&r.codex!=null?"手机连接未配置":"无法确认连接";
   phoneState.ForeColor=ready?Accent:Ink;
   phoneHint.Text=r.codex=="ok"?"Codex 已登录。":r.codex=="login"?"请先在官方 Codex 客户端登录，再重新检测。":r.codex=="missing"?"未找到 Codex，请安装官方客户端后重新检测。":"无法确认 Codex 登录状态。";
   setupBox.Visible=!r.configured;connectedBox.Visible=r.configured;
   refreshPhone.Text=r.configured&&!local&&!ready&&r.error=="local"?"启动并检测":"重新检测";
   if(local)serverText.Text="本机已响应，公网地址尚未通过核验。请检查 Tunnel 路由，稍后重新检测。";
   if(!r.configured&&r.codex=="ok")phoneHint.Text+="  本机状态中心已启动，远程连接可选。";
   if(ready){
    verifiedUrl=r.url;serverText.Text=r.url;phoneHint.Text+="  "+DateTime.Now.ToString("HH:mm:ss")+" 已核验 HTTPS。";
    copyUrl.Text="复制地址";openUrl.Text="在浏览器打开";copyUrl.Visible=openUrl.Visible=true;
    qrBox.Image=RenderQR(r.qr,Math.Min(qrBox.ClientSize.Width,qrBox.ClientSize.Height));qrBox.Visible=true;
    sideHint.Text=r.first?"扫描后点「首次设置」。在电脑上生成引导码，由本人设置用户名和密码。":"用手机相机扫码，输入此节点的账户和密码。二维码仅包含网址。";
    issue.Visible=r.first;
    if(r.code!=null&&tabs.SelectedIndex==4){firstCode.Text="引导码  "+r.code+"    ·    10 分钟内有效";expiry.Start();}
   }
   switch(r.error){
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
