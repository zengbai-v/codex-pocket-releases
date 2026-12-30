using System;
using System.IO;
using System.Windows.Forms;
using System.Reflection;

[assembly: AssemblyTitle("Pocket")]
[assembly: AssemblyProduct("Codex Pocket")]
[assembly: AssemblyInformationalVersion("3.5.0-rc.12")]
[assembly: AssemblyFileVersion("3.5.0.12")]

namespace PocketHud {
 public static partial class Program {
  [STAThread]
  public static void Main(string[] args){
   try{
    string app=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app");
    if(!File.Exists(Path.Combine(app,"bin","node.exe"))||!File.Exists(Path.Combine(app,"phone.cjs")))
     throw new FileNotFoundException();
    string root=Environment.GetEnvironmentVariable("POCKET_HOME");
    if(String.IsNullOrWhiteSpace(root))root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),".pocket-workstation");
    root=Path.GetFullPath(root);
    Environment.CurrentDirectory=app;
    Environment.SetEnvironmentVariable("POCKET_HOME",root);
    Directory.CreateDirectory(Path.Combine(root,"work"));
    Run(root,false,null,args.Length==0||args[0]=="--show",args.Length==0);
   }catch(FileNotFoundException){
    MessageBox.Show("请先完整解压 Pocket 压缩包，保留同目录的 app 文件夹。","Pocket");
   }catch(Exception){
    MessageBox.Show("无法启动状态中心。请检查本机配置和目录写入权限，保留原配置后重试。","Pocket");
   }
  }
 }
}
