using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Runtime.InteropServices;
using System.Windows.Forms;
namespace PocketHud {
 internal sealed class PocketPalette {
  public static readonly string[] Keys={"jade","ocean","iris","sand","graphite","custom"};
  public static readonly string[] Names={"翡翠绿","雾海蓝","鸢尾紫","暖砂金","石墨灰","自定义"};
  public Color Bg,Surface,Track,Ink,Muted,Accent,Edge,Pressed,Hover,Warning,Red,OnAccent,AccentInk;
  static readonly int[][] Light={new[]{0xf8fafb,0xffffff,0xdbe3e6,0x14202a,0x50606d,0x007a5e,0xc6d1d8,0xbfcfd6},new[]{0xf5f8fc,0xffffff,0xdde7f2,0x1b2c43,0x53667d,0x2f61a7,0xc3d2e2,0xcbd9e8},new[]{0xf8f6fc,0xffffff,0xe8e0f1,0x30283c,0x665c77,0x7553a3,0xd7cde7,0xded2eb},new[]{0xfbf8f2,0xffffff,0xeae1d1,0x3a3024,0x73634f,0x8b602a,0xdfd2bf,0xe5d6bf},new[]{0xf5f6f7,0xffffff,0xe0e3e6,0x202833,0x5a646f,0x505b6b,0xcdd3da,0xd2d8df}};
  static readonly int[][] Dark={new[]{0x0e1013,0x202429,0x31373d,0xf3f6f8,0xa9b2bc,0x63deb3,0x2f343a,0x424a52},new[]{0x141c28,0x222d3c,0x34445a,0xf0f5fc,0xa9bbd1,0x83b4ff,0x33455b,0x475e79},new[]{0x1b1724,0x2b2538,0x403550,0xf8f2ff,0xc0b5d0,0xc7a5f3,0x473b58,0x524364},new[]{0x201b16,0x332a22,0x4a3d2d,0xfff8eb,0xc6b59f,0xe7b46b,0x514333,0x614e38},new[]{0x17191d,0x292d33,0x424851,0xf6f8fa,0xadb5bf,0xbfc9d7,0x40464f,0x505862}};
  static Color Rgb(int rgb){return Color.FromArgb((rgb>>16)&255,(rgb>>8)&255,rgb&255);}
  public static string Normalize(string value){return Keys.Contains(value)?value:Keys[0];}
  public static string Name(string key){return Names[Array.IndexOf(Keys,Normalize(key))];}
  public static Color Mix(Color a,Color b,double part){return Color.FromArgb((int)Math.Round(a.R+(b.R-a.R)*part),(int)Math.Round(a.G+(b.G-a.G)*part),(int)Math.Round(a.B+(b.B-a.B)*part));}
  public static string DefaultBg(bool light){return light?"#F8FAFB":"#0E1013";}
  public static string DefaultAccent(bool light){return light?"#007A5E":"#63DEB3";}
  public static bool TryHex(string value,out Color color){
   color=Color.Empty;string hex=(value??"").Trim();if(hex.StartsWith("#"))hex=hex.Substring(1);if(hex.Length==3)hex=String.Concat(hex.Select(c=>new string(c,2)));
   int rgb;if(hex.Length!=6||hex.Any(c=>!Uri.IsHexDigit(c))||!Int32.TryParse(hex,System.Globalization.NumberStyles.HexNumber,System.Globalization.CultureInfo.InvariantCulture,out rgb))return false;
   color=Rgb(rgb);return true;
  }
  public static string Hex(Color c){return String.Format("#{0:X2}{1:X2}{2:X2}",c.R,c.G,c.B);}
  public static string NormalizeHex(string value,string fallback){Color c;return TryHex(value,out c)?Hex(c):fallback;}
  static double Linear(byte channel){double x=channel/255d;return x<=.04045?x/12.92:Math.Pow((x+.055)/1.055,2.4);}
  static double Lum(Color c){return .2126*Linear(c.R)+.7152*Linear(c.G)+.0722*Linear(c.B);}
  public static double Contrast(Color a,Color b){double x=Lum(a),y=Lum(b);return (Math.Max(x,y)+.05)/(Math.Min(x,y)+.05);}
  static Color BestInk(Color bg){return Contrast(Color.Black,bg)>=Contrast(Color.White,bg)?Color.Black:Color.White;}
  static Color Readable(Color preferred,Color bg,Color surface,Color fallback){for(int i=0;i<=20;i++){Color c=Mix(preferred,fallback,i/20d);if(Contrast(c,bg)>=4.5&&Contrast(c,surface)>=4.5)return c;}return fallback;}
  static Color SurfaceStep(Color bg,Color ink,double part){Color c=Mix(bg,ink,part);return Contrast(c,ink)>=4.5?c:Mix(bg,ink==Color.Black?Color.White:Color.Black,part);}
  public static PocketPalette For(bool light,string key,string customBg=null,string customAccent=null){
   key=Normalize(key);var p=new PocketPalette();
   if(key=="custom"){
    Color bg,accent;TryHex(NormalizeHex(customBg,DefaultBg(light)),out bg);TryHex(NormalizeHex(customAccent,DefaultAccent(light)),out accent);
    Color ink=BestInk(bg);p.Bg=bg;p.Accent=accent;p.Ink=ink;p.Surface=SurfaceStep(bg,ink,.055);p.Track=SurfaceStep(bg,ink,.15);p.Edge=Mix(bg,ink,.25);p.Pressed=SurfaceStep(bg,ink,.20);p.Muted=Readable(Mix(ink,bg,.28),bg,p.Surface,ink);p.Warning=Readable(Rgb(ink==Color.Black?0x9e5a00:0xffc564),bg,p.Surface,ink);p.Red=Readable(Rgb(ink==Color.Black?0xbd2c30:0xff7b78),bg,p.Surface,ink);
   }else{
    var v=(light?Light:Dark)[Array.IndexOf(Keys,key)];p=new PocketPalette{Bg=Rgb(v[0]),Surface=Rgb(v[1]),Track=Rgb(v[2]),Ink=Rgb(v[3]),Muted=Rgb(v[4]),Accent=Rgb(v[5]),Edge=Rgb(v[6]),Pressed=Rgb(v[7]),Warning=Rgb(light?0x9e5a00:0xffc564),Red=Rgb(light?0xbd2c30:0xff7b78)};
   }
   p.OnAccent=key=="custom"?BestInk(p.Accent):p.Bg;p.AccentInk=Readable(p.Accent,p.Bg,p.Surface,p.Ink);p.Hover=Mix(p.Accent,key=="custom"?(p.OnAccent==Color.Black?Color.White:Color.Black):(light?Color.Black:Color.White),.13);
   if(Contrast(p.Hover,p.OnAccent)<4.5)p.Hover=p.Accent;return p;
  }

 }
 internal sealed class ThemeChoice:Button {
  PocketPalette own,current;bool selected,hot;
  public Action<int> Navigate;
  public ThemeChoice(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);FlatStyle=FlatStyle.Flat;FlatAppearance.BorderSize=0;UseVisualStyleBackColor=false;Cursor=Cursors.Hand;AccessibleRole=AccessibleRole.RadioButton;}
  public void Apply(PocketPalette selectedPalette,PocketPalette swatch,bool active){bool changed=selected!=active;current=selectedPalette;own=swatch;selected=active;TabStop=active;Invalidate();if(changed&&IsHandleCreated)AccessibilityNotifyClients(AccessibleEvents.StateChange,-1);}
  protected override AccessibleObject CreateAccessibilityInstance(){return new ChoiceAccessibleObject(this);}
  sealed class ChoiceAccessibleObject:ButtonBase.ButtonBaseAccessibleObject {
   readonly ThemeChoice choice;
   public ChoiceAccessibleObject(ThemeChoice owner):base(owner){choice=owner;}
   public override AccessibleStates State{get{return choice.selected?base.State|AccessibleStates.Checked:base.State&~AccessibleStates.Checked;}}
  }
  static int Direction(Keys key){switch(key){case Keys.Left:return -1;case Keys.Right:return 1;case Keys.Up:return -2;case Keys.Down:return 2;case Keys.Home:return -3;case Keys.End:return 3;default:return 0;}}
  protected override bool IsInputKey(Keys keyData){return Navigate!=null&&(keyData&Keys.Modifiers)==Keys.None&&Direction(keyData&Keys.KeyCode)!=0||base.IsInputKey(keyData);}
  protected override void OnKeyDown(KeyEventArgs e){
   int step=Direction(e.KeyCode);if(Navigate!=null&&Enabled&&e.Modifiers==Keys.None&&step!=0){e.Handled=true;e.SuppressKeyPress=true;Navigate(step);return;}base.OnKeyDown(e);
  }
  protected override void OnMouseEnter(EventArgs e){base.OnMouseEnter(e);hot=true;Invalidate();}
  protected override void OnMouseLeave(EventArgs e){base.OnMouseLeave(e);hot=false;Invalidate();}
  protected override void OnEnabledChanged(EventArgs e){base.OnEnabledChanged(e);if(!Enabled)hot=false;Invalidate();}
  Color TileFill(){
   if(!hot||!Enabled)return current.Surface;
   Color candidate=PocketPalette.Mix(current.Surface,current.Ink,.075);
   return PocketPalette.Contrast(candidate,current.Ink)>=4.5&&(!selected||PocketPalette.Contrast(candidate,current.AccentInk)>=3)?candidate:current.Surface;
  }
  protected override void OnPaint(PaintEventArgs e){
   if(current==null||own==null)return;var g=e.Graphics;g.Clear(current.Bg);g.SmoothingMode=SmoothingMode.AntiAlias;float scale=g.DpiX/96f;Func<int,int> px=v=>(int)Math.Round(v*scale);var box=new Rectangle(px(1),px(1),Math.Max(2,Width-px(3)),Math.Max(2,Height-px(3)));
   Color fill=TileFill();Color outline=selected||(hot&&Enabled)?current.AccentInk:current.Edge;
   using(var path=RoundedButton.PathFor(box,px(9)))using(var b=new SolidBrush(fill))using(var edge=new Pen(outline,(selected?2:1)*scale)){g.FillPath(b,path);g.DrawPath(edge,path);}
   int size=px(20),y=(Height-size)/2;using(var brush=new SolidBrush(own.Accent))g.FillEllipse(brush,px(13),y,size,size);if(PocketPalette.Contrast(own.Accent,fill)<3)using(var edge=new Pen(current.AccentInk,scale))g.DrawEllipse(edge,px(13),y,size,size);
   OpticalText.Draw(g,Text,Font,new Rectangle(px(42),0,Math.Max(px(10),Width-px(73)),Height),current.Ink,false);
   if(selected)using(var pen=new Pen(current.AccentInk,2.2f*scale)){pen.StartCap=pen.EndCap=LineCap.Round;g.DrawLines(pen,new[]{new Point(Width-px(27),Height/2),new Point(Width-px(23),Height/2+px(4)),new Point(Width-px(16),Height/2-px(4))});}
   if(Focused&&ShowFocusCues)ControlPaint.DrawFocusRectangle(g,Rectangle.Inflate(box,-px(4),-px(4)),current.Ink,fill);
  }
 }
 internal sealed class ThemePreview:Control {
  PocketPalette p;string name="";bool light;
  public ThemePreview(){SetStyle(ControlStyles.UserPaint|ControlStyles.AllPaintingInWmPaint|ControlStyles.OptimizedDoubleBuffer,true);AccessibleRole=AccessibleRole.Graphic;AccessibleName="配色预览，示例数值";}
  public void Apply(PocketPalette colors,string selected,bool mode){p=colors;name=PocketPalette.Name(selected);light=mode;Invalidate();}
  protected override void OnPaint(PaintEventArgs e){
   if(p==null)return;var g=e.Graphics;g.Clear(p.Bg);g.SmoothingMode=SmoothingMode.AntiAlias;float scale=g.DpiX/96f;Func<int,int> px=v=>(int)Math.Round(v*scale);int w=Math.Max(px(60),Width-px(5));var rect=new Rectangle(px(2),px(2),w,Math.Max(px(60),Height-px(6)));
   using(var border=RoundedButton.PathFor(rect,px(13)))using(var b=new SolidBrush(p.Surface))using(var pen=new Pen(p.Edge,scale)){g.FillPath(b,border);g.DrawPath(pen,border);}
   using(var bold=new Font(Font,FontStyle.Bold)){TextRenderer.DrawText(g,"状态中心",bold,new Rectangle(px(15),px(13),w-px(30),px(26)),p.Ink,TextFormatFlags.Left|TextFormatFlags.VerticalCenter);TextRenderer.DrawText(g,"预览",Font,new Rectangle(w-px(54),px(13),px(49),px(26)),p.AccentInk,TextFormatFlags.Right|TextFormatFlags.VerticalCenter);TextRenderer.DrawText(g,"5h 额度",Font,new Rectangle(px(15),px(53),w-px(30),px(24)),p.Muted,TextFormatFlags.Left|TextFormatFlags.VerticalCenter);TextRenderer.DrawText(g,"64%",bold,new Rectangle(px(15),px(53),w-px(24),px(24)),p.Ink,TextFormatFlags.Right|TextFormatFlags.VerticalCenter);}
   using(var track=RoundedButton.PathFor(new Rectangle(px(15),px(82),Math.Max(px(20),w-px(29)),px(7)),px(3)))using(var b=new SolidBrush(p.Track))g.FillPath(b,track);
   using(var track=RoundedButton.PathFor(new Rectangle(px(15),px(82),Math.Max(px(12),(int)((w-px(29))*.64)),px(7)),px(3)))using(var b=new SolidBrush(p.AccentInk))g.FillPath(b,track);
   TextRenderer.DrawText(g,"待确认  1",Font,new Rectangle(px(15),px(104),w-px(24),px(26)),p.Warning,TextFormatFlags.VerticalCenter|TextFormatFlags.Left);TextRenderer.DrawText(g,name+" · "+(light?"浅色":"深色"),Font,new Rectangle(px(15),Math.Max(px(140),Height-px(41)),w-px(24),px(30)),p.Muted,TextFormatFlags.VerticalCenter|TextFormatFlags.Left|TextFormatFlags.EndEllipsis);
  }
 }
 public partial class SettingsForm {
  readonly Dictionary<string,ThemeChoice> themeChoices=new Dictionary<string,ThemeChoice>();
  Panel miscSide,miscUpdateBox;ThemePreview themePreview;Button updateButton;
  TableLayoutPanel customPanel;TextBox customBgInput,customAccentInput;Label customStatus;bool writingCustom;
  string customLightBg,customLightAccent,customDarkBg,customDarkAccent;
  string CustomBg{get{return light?customLightBg:customDarkBg;}}
  string CustomAccent{get{return light?customLightAccent:customDarkAccent;}}
  void LoadCustom(Settings s){customLightBg=PocketPalette.NormalizeHex(s.CustomLightBg,PocketPalette.DefaultBg(true));customLightAccent=PocketPalette.NormalizeHex(s.CustomLightAccent,PocketPalette.DefaultAccent(true));customDarkBg=PocketPalette.NormalizeHex(s.CustomDarkBg,PocketPalette.DefaultBg(false));customDarkAccent=PocketPalette.NormalizeHex(s.CustomDarkAccent,PocketPalette.DefaultAccent(false));}
  void SaveCustom(Settings s){s.CustomLightBg=customLightBg;s.CustomLightAccent=customLightAccent;s.CustomDarkBg=customDarkBg;s.CustomDarkAccent=customDarkAccent;}
  PocketPalette CurrentPalette(){return PocketPalette.For(light,appearance,CustomBg,CustomAccent);}
  void PrimaryBorder(ButtonBase b,bool selected){b.FlatAppearance.BorderColor=selected?AccentInk:Edge;b.FlatAppearance.BorderSize=selected&&(PocketPalette.Contrast(Accent,Bg)<3||PocketPalette.Contrast(Accent,Surface)<3)?1:0;}
  bool ValidCustomInputs(){Color bg,accent;return customBgInput!=null&&PocketPalette.TryHex(customBgInput.Text,out bg)&&PocketPalette.TryHex(customAccentInput.Text,out accent);}
  void SyncCustomFields(){if(customBgInput==null)return;writingCustom=true;try{customBgInput.Text=CustomBg;customAccentInput.Text=CustomAccent;}finally{writingCustom=false;}}
  void CustomChanged(){
   if(writingCustom||appearance!="custom")return;Color bg,accent;
   if(!PocketPalette.TryHex(customBgInput.Text,out bg)||!PocketPalette.TryHex(customAccentInput.Text,out accent)){customStatus.Text="请输入有效 HEX 色号，例如 #123ABC。";customStatus.ForeColor=CurrentPalette().Red;okButton.Enabled=false;return;}
   if(light){customLightBg=PocketPalette.Hex(bg);customLightAccent=PocketPalette.Hex(accent);}else{customDarkBg=PocketPalette.Hex(bg);customDarkAccent=PocketPalette.Hex(accent);}
   ChangeAppearance(light,"custom",true);
  }
  [DllImport("dwmapi.dll")]static extern int DwmSetWindowAttribute(IntPtr handle,int attr,ref int value,int size);
  [DllImport("user32.dll")]static extern bool ReleaseCapture();
  [DllImport("user32.dll")]static extern IntPtr SendMessage(IntPtr hwnd,int msg,IntPtr wParam,IntPtr lParam);
  protected override CreateParams CreateParams{get{var cp=base.CreateParams;cp.Style|=0x00040000|0x00080000;cp.Style&=~0x00c00000;return cp;}}
  protected override void OnHandleCreated(EventArgs e){base.OnHandleCreated(e);CaptionPalette();}
  protected override void OnPaint(PaintEventArgs e){base.OnPaint(e);if(ClientSize.Width>1&&ClientSize.Height>1)using(var pen=new Pen(Edge.IsEmpty?SystemColors.ControlDark:Edge))e.Graphics.DrawRectangle(pen,0,0,ClientSize.Width-1,ClientSize.Height-1);}
  protected override void OnResize(EventArgs e){base.OnResize(e);Invalidate();}
  protected override void WndProc(ref Message m){
   if(m.Msg==0x83){m.Result=IntPtr.Zero;return;} // eliminate the standard Win32 non-client caption and frame
   base.WndProc(ref m);
   if(m.Msg!=0x84||m.Result.ToInt32()!=1||WindowState!=FormWindowState.Normal)return;
   int packed=unchecked((int)m.LParam.ToInt64());var pt=PointToClient(new Point((short)(packed&0xffff),(short)(packed>>16)));int edge=6;
   bool l=pt.X<edge,r=pt.X>=ClientSize.Width-edge,t=pt.Y<edge,b=pt.Y>=ClientSize.Height-edge;
   if(t)m.Result=new IntPtr(l?13:r?14:12);else if(b)m.Result=new IntPtr(l?16:r?17:15);else if(l||r)m.Result=new IntPtr(l?10:11);
  }
  void CaptionPalette(){if(!IsHandleCreated)return;int dark=light?0:1,round=2,edge=Edge.R|(Edge.G<<8)|(Edge.B<<16),bg=Bg.R|(Bg.G<<8)|(Bg.B<<16);try{DwmSetWindowAttribute(Handle,20,ref dark,4);DwmSetWindowAttribute(Handle,33,ref round,4);DwmSetWindowAttribute(Handle,34,ref edge,4);DwmSetWindowAttribute(Handle,35,ref bg,4);}catch(DllNotFoundException){}catch(EntryPointNotFoundException){} }
  void DragTitle(object sender,MouseEventArgs e){if(e.Button!=MouseButtons.Left)return;ReleaseCapture();SendMessage(Handle,0xa1,new IntPtr(2),IntPtr.Zero);}
  void AddTitle(TableLayoutPanel root){
   var titleRow=new Panel{Dock=DockStyle.Fill,BackColor=Bg};var icon=new PictureBox{Image=PocketIcons.Caption.ToBitmap(),SizeMode=PictureBoxSizeMode.CenterImage,Dock=DockStyle.Left,Width=28,BackColor=Bg};
   var heading=new Label{Text="状态中心设置",Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft,Padding=new Padding(5,0,0,0),Font=new Font("Microsoft YaHei UI",15,FontStyle.Bold),ForeColor=Ink};
   titleRow.Controls.Add(heading);titleRow.Controls.Add(icon);root.Controls.Add(titleRow,0,0);titleRow.MouseDown+=DragTitle;heading.MouseDown+=DragTitle;icon.MouseDown+=DragTitle;FormClosed+=(o,e)=>{if(icon.Image!=null)icon.Image.Dispose();};
   var right=new Panel{Dock=DockStyle.Fill,BackColor=Bg};var close=Btn("×",36);close.Font=new Font("Segoe UI",16);close.Height=34;close.AccessibleName="关闭设置";close.Anchor=AnchorStyles.Top|AnchorStyles.Right;close.Location=new Point(Math.Max(0,right.Width-36),7);right.SizeChanged+=(o,e)=>close.Location=new Point(Math.Max(0,right.Width-36),7);close.Click+=(o,e)=>{if(!committing){DialogResult=DialogResult.Cancel;Close();}};right.MouseDown+=DragTitle;right.Controls.Add(close);root.Controls.Add(right,1,0);
  }
  Panel CreateMiscSide(){
   var p=new Panel{Dock=DockStyle.Fill,Padding=new Padding(12,4,0,0),BackColor=Bg};
   var title=new Label{Text="主题预览",Dock=DockStyle.Top,Height=32,Font=new Font("Microsoft YaHei UI",11,FontStyle.Bold),ForeColor=Ink,TextAlign=ContentAlignment.MiddleLeft};
   themePreview=new ThemePreview{Dock=DockStyle.Top,Height=172,BackColor=Bg};
   var note=new Label{Text="悬浮条与展开窗同步预览。\r\n保存后生效，取消恢复。",Dock=DockStyle.Top,Height=73,ForeColor=Muted,Padding=new Padding(2,10,6,0)};
   miscUpdateBox=new Panel{Dock=DockStyle.Top,Height=110,BackColor=Bg,Padding=new Padding(2,7,3,0)};p.Controls.Add(miscUpdateBox);p.Controls.Add(note);p.Controls.Add(themePreview);p.Controls.Add(title);return p;
  }
  void AddMiscTab(Settings s,Action<IWin32Window> checkUpdate){
   var misc=Body(Page("杂项"));Section(misc,"外观","");
   themeLight=Btn("浅色",84);themeDark=Btn("深色",84);themeLight.Dock=themeDark.Dock=DockStyle.Fill;themeLight.Margin=themeDark.Margin=new Padding(3);
   themeLight.Click+=(o,e)=>ChangeTheme(true);themeDark.Click+=(o,e)=>ChangeTheme(false);AddPair(misc,themeLight,themeDark,42);
   Section(misc,"配色","");
   for(int i=0;i<PocketPalette.Keys.Length;i+=2){int row=Row(misc,49);for(int j=0;j<2&&i+j<PocketPalette.Keys.Length;j++){
    string key=PocketPalette.Keys[i+j];var choice=new ThemeChoice{Text=PocketPalette.Name(key),AccessibleName="选择 "+PocketPalette.Name(key),Dock=DockStyle.Fill,Margin=new Padding(3,3,3,3)};choice.Click+=(o,e)=>ChangeAppearance(light,key);choice.Navigate=step=>MoveThemeChoice(key,step);themeChoices[key]=choice;misc.Controls.Add(choice,j,row);
   }}
   customPanel=new TableLayoutPanel{Dock=DockStyle.Top,AutoSize=true,AutoSizeMode=AutoSizeMode.GrowAndShrink,ColumnCount=2,BackColor=Bg,Margin=Padding.Empty};customPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,40));customPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,60));
   customBgInput=Field(customPanel,"背景色 HEX",CustomBg);customAccentInput=Field(customPanel,"强调按钮色 HEX",CustomAccent);customBgInput.MaxLength=customAccentInput.MaxLength=7;
   customStatus=new Label{Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft,ForeColor=Muted};Span(customPanel,customStatus,34);
   customBgInput.TextChanged+=(o,e)=>CustomChanged();customAccentInput.TextChanged+=(o,e)=>CustomChanged();int rowCustom=Row(misc,0,true);misc.Controls.Add(customPanel,0,rowCustom);misc.SetColumnSpan(customPanel,2);customPanel.Visible=appearance=="custom";
   var updateTitle=new Label{Text="软件更新",Dock=DockStyle.Top,Height=28,ForeColor=Ink,Font=new Font("Microsoft YaHei UI",11,FontStyle.Bold),TextAlign=ContentAlignment.MiddleLeft};
   autoUpdate=new CloudSwitch{Text="自动检查更新",AccessibleName="自动检查并提醒更新",Caption="自动检查更新",Dock=DockStyle.Top,Height=30,Checked=s.AutoUpdate};
   updateButton=Btn("检查更新",120);updateButton.Dock=DockStyle.Top;updateButton.Height=31;updateButton.Click+=(o,e)=>{if(checkUpdate!=null)checkUpdate(this);};miscUpdateBox.Controls.Add(updateButton);miscUpdateBox.Controls.Add(autoUpdate);miscUpdateBox.Controls.Add(updateTitle);
  }
  internal void SetUpdateChecking(bool busy){if(IsDisposed||updateButton==null)return;updateButton.Text=busy?"正在检查…":"检查更新";updateButton.Enabled=!busy;}
  void MoveThemeChoice(string key,int step){
   int count=PocketPalette.Keys.Length,index=Array.IndexOf(PocketPalette.Keys,key);
   if(index<0)return;
   int next=index,row=index/2,col=index%2,rows=(count+1)/2;
   if(step==-3)next=0;else if(step==3)next=count-1;
   else if(step==-1||step==1){int newCol=col+step;if(newCol<0||newCol>1)return;next=row*2+newCol;}
   else {int logical=col*rows+row+Math.Sign(step);if(logical<0||logical>=count)return;next=(logical%rows)*2+logical/rows;}
   if(next<0||next>=count||next==index)return;string name=PocketPalette.Keys[next];ThemeChoice choice;
   if(!themeChoices.TryGetValue(name,out choice)||!choice.Enabled)return;
   ChangeAppearance(light,name);if(choice.CanFocus)choice.Focus();
  }
  void UpdateMiscTheme(){var p=CurrentPalette();foreach(var pair in themeChoices)pair.Value.Apply(p,PocketPalette.For(light,pair.Key,CustomBg,CustomAccent),pair.Key==appearance);if(themePreview!=null)themePreview.Apply(p,appearance,light);
   if(customPanel!=null){customPanel.Visible=appearance=="custom";bool valid=appearance!="custom"||ValidCustomInputs();okButton.Enabled=valid;customStatus.ForeColor=valid?Muted:p.Red;customStatus.Text=valid?(PocketPalette.Contrast(p.Accent,p.Bg)<3?"颜色保留，自动增强文字及描边对比。":"输入有效，文字颜色自动适配。"):"请输入有效 HEX 色号，例如 #123ABC。";}
  }
 }
}
