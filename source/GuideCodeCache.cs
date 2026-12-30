using System;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

namespace PocketHud {
 public static class GuideCodeCache {
  static readonly byte[] Entropy=Encoding.UTF8.GetBytes("PocketHud.GuideCodeCache.v1");
  static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
  static readonly DateTime Epoch=new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc);
  static string FilePath(string profile){return Path.Combine(profile,"phone-guide.dpapi");}
  static bool Valid(string code){return code!=null&&System.Text.RegularExpressions.Regex.IsMatch(code,@"\A[0-9]{8}\z");}
  public static void Save(string profile,string nodeId,string code,double expiresUnixMs){
   if(String.IsNullOrEmpty(profile)||String.IsNullOrEmpty(nodeId)||!Valid(code)||expiresUnixMs<=Now)return;
   string file=FilePath(profile),temp=file+"."+Guid.NewGuid().ToString("N")+".tmp";
   try{var raw=Encoding.UTF8.GetBytes(Json.Serialize(new[]{nodeId,code,expiresUnixMs.ToString("R",CultureInfo.InvariantCulture)}));
    File.WriteAllBytes(temp,ProtectedData.Protect(raw,Entropy,DataProtectionScope.CurrentUser));
    if(File.Exists(file))File.Replace(temp,file,null);else File.Move(temp,file);
   }catch{}finally{try{if(File.Exists(temp))File.Delete(temp);}catch{}}
  }
  public static double Now{get{return (DateTime.UtcNow-Epoch).TotalMilliseconds;}}
  public static string Load(string profile,string nodeId,out double expiresUnixMs){
   expiresUnixMs=0;
   if(String.IsNullOrEmpty(profile)||String.IsNullOrEmpty(nodeId))return null;
   try{var raw=ProtectedData.Unprotect(File.ReadAllBytes(FilePath(profile)),Entropy,DataProtectionScope.CurrentUser);var a=Json.Deserialize<string[]>(Encoding.UTF8.GetString(raw));double exp;
    if(a==null||a.Length!=3||a[0]!=nodeId||!Valid(a[1])||!Double.TryParse(a[2],NumberStyles.Float,CultureInfo.InvariantCulture,out exp)||exp<=Now)return null;
    expiresUnixMs=exp;return a[1];
   }catch{return null;}
  }
  public static void Clear(string profile){if(!String.IsNullOrEmpty(profile))try{File.Delete(FilePath(profile));}catch{}}
 }
}
