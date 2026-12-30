using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
namespace PocketHud {
 public sealed class AwsConfig {
  public string Profile,Region,Instance;
  public AwsConfig(string profile,string region,string instance){Profile=profile??"";Region=region??"";Instance=instance??"";}
  public bool Valid(){return Regex.IsMatch(Profile,@"^[A-Za-z0-9_-]{1,64}$")&&Regex.IsMatch(Region,@"^[a-z]{2}(?:-[a-z0-9]+){1,4}-[0-9]{1,2}$")&&Regex.IsMatch(Instance,@"^i-[a-f0-9]{8,17}$");}
  public string Key{get{return Profile+"|"+Region+"|"+Instance;}}
 }
 public sealed class AwsCallException:Exception {public readonly bool Auth;public AwsCallException(string message,bool auth=false):base(message){Auth=auth;}}
 public interface IAwsRunner {Dictionary<string,object> Run(AwsConfig config,string region,string[] args);}
 public sealed class CliAwsRunner:IAwsRunner {
  static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
  public static string Executable(){
   return new[]{Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),@"Amazon\AWSCLIV2\aws.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),@"Programs\Amazon\AWSCLIV2\aws.exe")}.FirstOrDefault(File.Exists);
  }
  // Windows command-line quoting; no shell used for API calls.
  public static string Quote(string arg){
   var s=new StringBuilder("\"");int slash=0;
   foreach(char c in arg){if(c=='\\'){slash++;continue;}if(c=='\"'){s.Append('\\',slash*2+1);s.Append(c);}else{s.Append('\\',slash);s.Append(c);}slash=0;}
   s.Append('\\',slash*2);return s.Append('"').ToString();
  }
  public Dictionary<string,object> Run(AwsConfig config,string region,string[] args){
   if(!config.Valid())throw new AwsCallException("AWS配置无效");
   string exe=Executable();if(exe==null)throw new AwsCallException("未找到官方 AWS CLI v2");
   var argv=args.Concat(new[]{"--profile",config.Profile,"--region",region,"--no-cli-pager","--output","json","--cli-connect-timeout","8","--cli-read-timeout","12"});
   var start=new ProcessStartInfo(exe,String.Join(" ",argv.Select(Quote))){UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true};
   start.EnvironmentVariables["AWS_PAGER"]="";start.EnvironmentVariables["AWS_CLI_AUTO_PROMPT"]="off";
   using(var process=Process.Start(start)){
    var output=process.StandardOutput.ReadToEndAsync();var error=process.StandardError.ReadToEndAsync();
    if(!process.WaitForExit(25000)){try{process.Kill();}catch(InvalidOperationException){}throw new AwsCallException("AWS请求超时");}
    var stderr=error.Result.ToLowerInvariant();
    if(process.ExitCode!=0){
     if(stderr.Contains("invocationdoesnotexist"))return new Dictionary<string,object>();
     bool auth=new[]{"expired","token has","sso","credential","unauthorized","accessdenied","login","invalidclienttokenid"}.Any(stderr.Contains);
     throw new AwsCallException(auth?"AWS授权失效或无权限，请重新授权":"AWS请求失败",auth);
    }
    if(output.Result.Length>1024*1024)throw new AwsCallException("AWS响应过大");
    try{return Json.DeserializeObject(output.Result) as Dictionary<string,object>;}catch(ArgumentException){throw new AwsCallException("AWS响应无效");}catch(InvalidOperationException){throw new AwsCallException("AWS响应无效");}
   }
  }
 }
 public sealed class AwsSample {
  public double At;public string State="未知",Health="",Error="",WorkBuddy="未知",Codex="未知";
  public double? Cpu,Memory,Disk,Swap,Uptime;public bool SwapAbsent;
 }
 public sealed class AwsCredit {public double At;public double? Amount;public string Plan="",Expiry="",Error="";}
 public sealed class AwsCollector {
  readonly IAwsRunner runner;readonly Action<int> wait;
  static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
  // Constant read-only Linux metadata script: no installation, writes, secret or task-content reads.
  public const string MetricsScript=@"export LC_ALL=C
cpu_sample() { awk '/^cpu /{t=0; for(i=2;i<=NF;i++)t+=$i; print t,$5+$6; exit}' /proc/stat; }
set -- $(cpu_sample); total1=$1; idle1=$2
sleep 1
set -- $(cpu_sample); total2=$1; idle2=$2
cpu=$(awk -v a=""$total1"" -v b=""$total2"" -v c=""$idle1"" -v d=""$idle2"" 'BEGIN{if(b>a)printf ""%.2f"",100*(1-(d-c)/(b-a));else print ""null""}')
mem=$(awk '/^MemTotal:/{t=$2}/^MemAvailable:/{a=$2}END{if(t>0&&a>=0&&a<=t)printf ""%.2f"",100*(t-a)/t;else print ""null""}' /proc/meminfo)
swap=$(awk '/^SwapTotal:/{t=$2}/^SwapFree:/{f=$2}END{if(t==0)print ""null"";else if(t>0&&f>=0&&f<=t)printf ""%.2f"",100*(t-f)/t;else print ""null""}' /proc/meminfo)
swapAbsent=$(awk '/^SwapTotal:/{if($2==0)print ""true"";else print ""false""}' /proc/meminfo)
disk=$(df -Pk / | awk 'NR==2{gsub(/%/,"""",$5);if($5~/^[0-9]+$/)print $5;else print ""null""}')
up=$(awk '{printf ""%.0f"",$1}' /proc/uptime)
wb=unknown
if command -v systemctl >/dev/null 2>&1; then
 for svc in workbuddy-switch.service workbuddy.service; do
  if [ ""$(systemctl show -p LoadState --value ""$svc"" 2>/dev/null)"" = loaded ]; then
   if systemctl is-active --quiet ""$svc""; then wb=active; else wb=inactive; fi
   break
  fi
 done
fi
codex=unknown
if command -v pgrep >/dev/null 2>&1; then if pgrep -x codex >/dev/null 2>&1; then codex=present; else rc=$?; if [ ""$rc"" -eq 1 ]; then codex=absent; fi; fi; fi
printf '{""cpu"":%s,""memory"":%s,""disk"":%s,""swap"":%s,""swapAbsent"":%s,""uptime"":%s,""workBuddy"":""%s"",""codex"":""%s""}\n' ""${cpu:-null}"" ""${mem:-null}"" ""${disk:-null}"" ""${swap:-null}"" ""${swapAbsent:-false}"" ""${up:-null}"" ""$wb"" ""$codex""
";
  public AwsCollector(IAwsRunner runner,Action<int> wait){this.runner=runner;this.wait=wait;}
  static double? Pct(Dictionary<string,object>d,string key){var n=Store.Num(d,key);return n>=0&&n<=100?n:null;}
  public AwsSample Collect(AwsConfig config,Func<bool> active){
   var sample=new AwsSample();
   try{
    if(!config.Valid()||!active())throw new AwsCallException("未启用/配置无效");
    var status=runner.Run(config,config.Region,new[]{"ec2","describe-instance-status","--instance-ids",config.Instance,"--include-all-instances","--query","InstanceStatuses[0].{State:InstanceState.Name,System:SystemStatus.Status,Instance:InstanceStatus.Status}"});
    sample.State=Store.Str(status,"State");
    if(!new[]{"pending","running","stopping","stopped","shutting-down","terminated"}.Contains(sample.State))sample.State="未知";
    sample.Health=Store.Str(status,"System")=="ok"&&Store.Str(status,"Instance")=="ok"?"检查正常":"检查未知/异常";
    if(sample.State!="running")return sample;
    if(!active())throw new AwsCallException("实时采样已停用");
    string parameters=Json.Serialize(new Dictionary<string,string[]>{{"commands",new[]{MetricsScript}}});
    var sent=runner.Run(config,config.Region,new[]{"ssm","send-command","--instance-ids",config.Instance,"--document-name","AWS-RunShellScript","--timeout-seconds","30","--parameters",parameters,"--query","Command"});
    Guid command;if(!Guid.TryParse(Store.Str(sent,"CommandId"),out command))throw new AwsCallException("SSM命令未确认");
    for(int i=0;i<8;i++){
     if(!active())throw new AwsCallException("实时采样已停用");
     wait(1500);
     if(!active())throw new AwsCallException("实时采样已停用");
     var result=runner.Run(config,config.Region,new[]{"ssm","get-command-invocation","--instance-id",config.Instance,"--command-id",command.ToString()});
     string state=Store.Str(result,"Status");
     if(state=="Success"){
      var data=Json.DeserializeObject(Store.Str(result,"StandardOutputContent")) as Dictionary<string,object>;
      sample.Cpu=Pct(data,"cpu");sample.Memory=Pct(data,"memory");sample.Disk=Pct(data,"disk");sample.Swap=Pct(data,"swap");
      sample.SwapAbsent=Store.Flag(data,"swapAbsent");var up=Store.Num(data,"uptime");if(up>=0&&up<3153600000)sample.Uptime=up;
      string wb=Store.Str(data,"workBuddy"),cx=Store.Str(data,"codex");
      sample.WorkBuddy=wb=="active"?"运行":wb=="inactive"?"未运行":"未知";sample.Codex=cx=="present"?"进程存在":cx=="absent"?"未检测到":"未知";
      return sample;
     }
     if(new[]{"Failed","Cancelled","TimedOut","Cancelling"}.Contains(state))throw new AwsCallException("SSM指标读取失败");
    }
    throw new AwsCallException("SSM指标读取超时");
   }catch(AwsCallException e){sample.Error=e.Message;}catch(ArgumentException){sample.Error="AWS响应格式无效";}catch(InvalidOperationException){sample.Error="AWS响应格式无效";}
   finally{sample.At=Store.Epoch();}
   return sample;
  }
  public AwsCredit Credit(AwsConfig config,Func<bool> active){
   var result=new AwsCredit{At=Store.Epoch()};
   try{
    if(!active())return result;
    var data=runner.Run(config,"us-east-1",new[]{"freetier","get-account-plan-state"});
    var amount=Store.Num(Store.Obj(data,"accountPlanRemainingCredits"),"amount");if(amount>=0&&amount<1000000)result.Amount=amount;
    string plan=Store.Str(data,"accountPlanType");result.Plan=plan=="FREE"?"FREE":plan=="PAID"?"PAID":"未知";
    DateTimeOffset expiry;if(DateTimeOffset.TryParse(Store.Str(data,"accountPlanExpirationDate"),out expiry))result.Expiry=expiry.ToLocalTime().ToString("yyyy-MM-dd");
   }catch(AwsCallException e){result.Error=e.Message;}
   return result;
  }
 }
 public sealed class ActiveAwsCache {
  readonly AwsCollector collector;readonly object guard=new object();
  string key="";bool enabled,busy;double next,creditNext;AwsSample latest;AwsCredit credit;
  public ActiveAwsCache(AwsCollector collector){this.collector=collector;}
  public void Request(Settings settings,bool requested,bool force){
   var config=new AwsConfig(settings.AwsProfile,settings.AwsRegion,settings.AwsInstance);var configKey=config.Key;
   bool want=settings.AwsActive&&requested&&config.Valid();double now=Store.Epoch();
   lock(guard){
    if(!want||configKey!=key){latest=null;credit=null;next=0;creditNext=0;key=configKey;}
    enabled=want;
    if(!want||busy||(!force&&now<next))return;
    busy=true;next=now+settings.AwsRefreshSeconds*1000;
   }
   int interval=settings.AwsRefreshSeconds;bool wantsResource=settings.Pinned.Any(k=>k.StartsWith("aws_")&&k!="aws_credit"&&k!="aws_expiry");bool wantsCredit=settings.Pinned.Contains("aws_credit")||settings.Pinned.Contains("aws_expiry");
   ThreadPool.QueueUserWorkItem(_=>{
    Func<bool> allowed=()=>{lock(guard)return enabled&&key==configKey;};
    AwsSample s=null;AwsCredit c=null;
    try{
     if(wantsResource)s=collector.Collect(config,allowed);
     bool need;lock(guard)need=enabled&&key==configKey&&wantsCredit&&(credit==null||now>=creditNext);
     if(need&&allowed()&&(s==null||s.Error.Length==0))c=collector.Credit(config,allowed);
    }catch{ s=new AwsSample{At=Store.Epoch(),Error="AWS采样失败"};}
    lock(guard){
     if(enabled&&key==configKey){next=Store.Epoch()+interval*1000;if(s!=null)latest=s;if(c!=null){credit=c;creditNext=now+(c.Error.Length>0?60000:6*3600000);}}
     busy=false;
    }
   });
  }
  public bool Busy{get{lock(guard)return busy;}}
  public AwsSample Latest{get{lock(guard)return latest;}}
  public AwsCredit Credit{get{lock(guard)return credit;}}
 }
}

