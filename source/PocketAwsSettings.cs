using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
namespace PocketHud {
 public sealed class AwsSettingsForm:Form {
  static readonly Color Bg=Color.FromArgb(26,30,36),Ink=Color.FromArgb(239,242,245),Surface=Color.FromArgb(40,45,52),Accent=Color.FromArgb(111,202,161);
  readonly Settings settings;readonly CheckBox enable;
  readonly TextBox profile,region,instance,terminal,buddy;
  readonly NumericUpDown interval,cpu,mem,disk,swap;
  readonly TableLayoutPanel details;readonly Label cli;
  public AwsSettingsForm(Settings s){
   settings=s;Text="Pocket 状态中心 · AWS";Size=new Size(500,s.AwsActive?595:300);MinimumSize=new Size(500,300);StartPosition=FormStartPosition.CenterParent;BackColor=Bg;ForeColor=Ink;Font=new Font("Microsoft YaHei UI",9);
   var main=new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.TopDown,WrapContents=false,AutoScroll=true,Padding=new Padding(14),BackColor=Bg};
   main.Controls.Add(new Label{Text="可选 AWS 实时监控",ForeColor=Ink,Font=new Font("Microsoft YaHei UI",13,FontStyle.Bold),AutoSize=true});
   enable=new CheckBox{Text="明确启用（调用 EC2/SSM，可能产生使用量）",Checked=s.AwsActive,Width=445,Height=32,ForeColor=Ink};
   main.Controls.Add(enable);
   cli=new Label{Text=CliAwsRunner.Executable()==null?"官方 AWS CLI v2 未找到；启用后也不会自动安装。":"已找到官方 CLI；授权由 AWS CLI 管理。",ForeColor=Accent,Width=445,Height=35};main.Controls.Add(cli);
   details=new TableLayoutPanel{Width=445,Height=310,ColumnCount=2,RowCount=9,BackColor=Bg};details.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,44));details.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,56));
   for(int n=0;n<9;n++)details.RowStyles.Add(new RowStyle(SizeType.Absolute,34));
   profile=TextField(details,0,"CLI profile",s.AwsProfile);region=TextField(details,1,"Region",s.AwsRegion);instance=TextField(details,2,"EC2 instance ID",s.AwsInstance);
   interval=Number(details,3,"AWS 刷新（秒）",s.AwsRefreshSeconds,30,3600);cpu=Number(details,4,"AWS CPU %",s.AwsCpuThreshold,1,100);mem=Number(details,5,"AWS 内存 %",s.AwsMemoryThreshold,1,100);disk=Number(details,6,"AWS 磁盘 %",s.AwsDiskThreshold,1,100);swap=Number(details,7,"AWS Swap %",s.AwsSwapThreshold,1,100);
   details.Controls.Add(new Label{Text="不创建资源；仅读指标。",ForeColor=Accent,AutoSize=true},0,8);details.SetColumnSpan(details.GetControlFromPosition(0,8),2);main.Controls.Add(details);
   var shortcuts=new TableLayoutPanel{Width=445,Height=80,ColumnCount=2,RowCount=2};shortcuts.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,75));shortcuts.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,25));
   terminal=Shortcut(shortcuts,0,s.AwsTerminal,"终端…","Connect-Cloud-Terminal.cmd");buddy=Shortcut(shortcuts,1,s.AwsBuddy,"WorkBuddy…","Open-Cloud-WorkBuddy.cmd");main.Controls.Add(shortcuts);
   var buttons=new FlowLayoutPanel{Width=445,Height=34,FlowDirection=FlowDirection.RightToLeft};var ok=Make("保存",86);var cancel=Make("取消",86);cancel.DialogResult=DialogResult.Cancel;buttons.Controls.Add(ok);buttons.Controls.Add(cancel);main.Controls.Add(buttons);Controls.Add(main);CancelButton=cancel;
   details.Visible=enable.Checked;enable.CheckedChanged+=(o,e)=>{details.Visible=enable.Checked;Height=enable.Checked?595:300;};
   ok.Click+=(o,e)=>{
    if(enable.Checked){
     var cfg=new AwsConfig(profile.Text.Trim(),region.Text.Trim(),instance.Text.Trim());
     if(!cfg.Valid()){MessageBox.Show(this,"请输入有效profile、region和instance ID。");return;}
     if(!s.AwsActive||cfg.Key!=new AwsConfig(s.AwsProfile,s.AwsRegion,s.AwsInstance).Key){
      if(MessageBox.Show(this,"启用后，仅在固定AWS指标时通过现有CLI调用 EC2/SSM 读取指标（可能产生AWS使用量）；不会创建资源。是否启用？","确认可选实时 AWS",MessageBoxButtons.YesNo,MessageBoxIcon.Warning)!=DialogResult.Yes)return;
     }
    }
    s.AwsActive=enable.Checked;s.AwsProfile=profile.Text.Trim();s.AwsRegion=region.Text.Trim();s.AwsInstance=instance.Text.Trim();s.AwsRefreshSeconds=(int)interval.Value;
    s.AwsCpuThreshold=(int)cpu.Value;s.AwsMemoryThreshold=(int)mem.Value;s.AwsDiskThreshold=(int)disk.Value;s.AwsSwapThreshold=(int)swap.Value;s.AwsTerminal=terminal.Text;s.AwsBuddy=buddy.Text;DialogResult=DialogResult.OK;Close();
   };
  }
  static Button Make(string text,int width){return new Button{Text=text,Width=width,Height=30,FlatStyle=FlatStyle.Flat,BackColor=Surface,ForeColor=Ink};}
  static TextBox TextField(TableLayoutPanel panel,int row,string label,string value){panel.Controls.Add(new Label{Text=label,Dock=DockStyle.Fill,ForeColor=Ink,TextAlign=ContentAlignment.MiddleLeft},0,row);var f=new TextBox{Text=value??"",BackColor=Surface,ForeColor=Ink,Dock=DockStyle.Fill};panel.Controls.Add(f,1,row);return f;}
  static NumericUpDown Number(TableLayoutPanel panel,int row,string label,int value,int lo,int hi){panel.Controls.Add(new Label{Text=label,ForeColor=Ink,Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleLeft},0,row);var f=new NumericUpDown{Minimum=lo,Maximum=hi,Value=Math.Max(lo,Math.Min(hi,value)),BackColor=Surface,ForeColor=Ink,Dock=DockStyle.Fill};panel.Controls.Add(f,1,row);return f;}
  static TextBox Shortcut(TableLayoutPanel panel,int row,string value,string label,string expected){var f=new TextBox{Text=value??"",ReadOnly=true,Dock=DockStyle.Fill,BackColor=Surface,ForeColor=Ink,AccessibleName=label+"已配置脚本"};var b=Make(label,110);b.Dock=DockStyle.Fill;b.Click+=(o,e)=>{using(var file=new OpenFileDialog{Filter="已有授权快捷脚本|"+expected,CheckFileExists=true})if(file.ShowDialog()==DialogResult.OK){if(ValidShortcut(file.FileName,expected))f.Text=file.FileName;else MessageBox.Show("请选择名称匹配的本机既有脚本");}};panel.Controls.Add(f,0,row);panel.Controls.Add(b,1,row);return f;}
  public static bool ValidShortcut(string path,string expected){try{return !String.IsNullOrWhiteSpace(path)&&Path.IsPathRooted(path)&&!path.StartsWith(@"\\")&&Path.GetFileName(path).Equals(expected,StringComparison.OrdinalIgnoreCase)&&File.Exists(path)&&(File.GetAttributes(path)&FileAttributes.ReparsePoint)==0;}catch(ArgumentException){return false;}catch(IOException){return false;}catch(UnauthorizedAccessException){return false;}}
 }
}

