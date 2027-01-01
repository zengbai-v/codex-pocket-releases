using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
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
 public interface IAwsTimedRunner:IAwsRunner {Dictionary<string,object> Run(AwsConfig config,string region,string[] args,int timeoutMs);}
 public sealed class CliAwsRunner:IAwsTimedRunner {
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
  static bool MissingInvocation(string[] args,string error){
   return args.Length>=2&&args[0]=="ssm"&&args[1]=="get-command-invocation"&&Regex.IsMatch(error,@"(?m)^\s*an error occurred \(invocationdoesnotexist\) when calling the getcommandinvocation operation:",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
  }
  public Dictionary<string,object> Run(AwsConfig config,string region,string[] args){return Run(config,region,args,25000);}
  public Dictionary<string,object> Run(AwsConfig config,string region,string[] args,int timeoutMs){
   if(!config.Valid())throw new AwsCallException("AWS配置无效");
   string exe=Executable();if(exe==null)throw new AwsCallException("未找到官方 AWS CLI v2");
   var argv=args.Concat(new[]{"--profile",config.Profile,"--region",region,"--no-cli-pager","--output","json","--cli-connect-timeout","8","--cli-read-timeout","12"});
   var start=new ProcessStartInfo(exe,String.Join(" ",argv.Select(Quote))){UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true};
   start.EnvironmentVariables["AWS_PAGER"]="";start.EnvironmentVariables["AWS_CLI_AUTO_PROMPT"]="off";
   timeoutMs=Math.Max(1,Math.Min(25000,timeoutMs));var elapsed=Stopwatch.StartNew();
   using(var process=Process.Start(start)){
    var output=process.StandardOutput.ReadToEndAsync();var error=process.StandardError.ReadToEndAsync();
    if(!process.WaitForExit(Math.Max(0,timeoutMs-(int)elapsed.ElapsedMilliseconds))){try{process.Kill();}catch(InvalidOperationException){}throw new AwsCallException("AWS请求超时");}
    bool drained;try{drained=System.Threading.Tasks.Task.WaitAll(new System.Threading.Tasks.Task[]{output,error},Math.Max(0,timeoutMs-(int)elapsed.ElapsedMilliseconds));}
    catch(AggregateException){throw new AwsCallException("AWS \u54cd\u5e94\u8bfb\u53d6\u5931\u8d25");}
    if(!drained)throw new AwsCallException("AWS \u54cd\u5e94\u8d85\u65f6");
    var stderr=error.Result.ToLowerInvariant();
    if(process.ExitCode!=0){
     if(MissingInvocation(args,stderr))return new Dictionary<string,object>();
     bool auth=new[]{"expired","token has","sso","credential","unauthorized","accessdenied","login","invalidclienttokenid"}.Any(stderr.Contains);
     throw new AwsCallException(auth?"AWS授权失效或无权限，请重新授权":"AWS请求失败",auth);
    }
    if(output.Result.Length>1024*1024)throw new AwsCallException("AWS响应过大");
    try{var data=Json.DeserializeObject(output.Result) as Dictionary<string,object>;if(data==null)throw new AwsCallException("AWS响应无效");return data;}catch(ArgumentException){throw new AwsCallException("AWS响应无效");}catch(InvalidOperationException){throw new AwsCallException("AWS响应无效");}
   }
  }
 }
 public sealed class AwsSample {
  public double At;public string State="未知",Health="",Error="",WorkBuddy="未知",Codex="未知";
  public double? Cpu,Memory,Disk,Swap,Uptime;public bool SwapAbsent;
 }
 public sealed class AwsCredit {
  public double At;public double? Amount,ExpiryAt;
  public string Plan="",Status="",Expiry="",ExpiryTimestamp="",Error="";
  public bool AmountInvalid,ExpiryInvalid;
  public bool NeedsRetry{get{return AmountInvalid||ExpiryInvalid||Status.Length==0||Plan=="未知"||(Status=="ACTIVE"&&Plan=="FREE"&&!ExpiryAt.HasValue);}}
  public string PlanState(double now){
   if(Status=="EXPIRED"||(Status=="ACTIVE"&&ExpiryAt.HasValue&&now>=ExpiryAt.Value))return "已过期";
   if(Status=="NOT_STARTED")return "未开始";
   if(Status=="ACTIVE")return "生效中";
   return "状态未确认";
  }
 }
 public sealed class AwsCollector {
  readonly IAwsRunner runner;readonly Action<int> wait;readonly Func<double> elapsed;
  static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
  // Constant read-only Linux metadata script: no installation, writes, secret or task-content reads.
  public const string MetricsScript=@"export LC_ALL=C
# Linux guest/guest_nice are already accounted in user/nice.
cpu_sample() { awk '$1==""cpu""{if(NF<9)exit 1; for(i=2;i<=9;i++){if($i!~/^[0-9]+$/||$i+0>9007199254740991)exit 1; printf ""%s%s"",$i,(i==9?ORS:"" "")} found=1; exit} END{if(!found)exit 1}' /proc/stat; }
cpu=null
if first=$(cpu_sample) && sleep 1 && second=$(cpu_sample); then
 cpu=$(awk -v first=""$first"" -v second=""$second"" 'BEGIN{if(split(first,a,"" "")!=8||split(second,b,"" "")!=8)exit 1;dt=di=0;for(i=1;i<=8;i++){if(a[i]!~/^[0-9]+$/||b[i]!~/^[0-9]+$/||a[i]+0>9007199254740991||b[i]+0>9007199254740991)exit 1;d=(b[i]+0)-(a[i]+0);if(d<0)exit 1;dt+=d;if(i==4||i==5)di+=d}if(dt<=0||di>dt)exit 1;printf ""%.2f"",100*(dt-di)/dt}') || cpu=null
fi
mem=$(awk '$1==""MemTotal:""{if(++ht!=1||$2!~/^[0-9]+$/)exit 1;t=$2} $1==""MemAvailable:""{if(++ha!=1||$2!~/^[0-9]+$/)exit 1;a=$2} END{if(ht!=1||ha!=1||t<=0||a>t)exit 1;printf ""%.2f"",100*(t-a)/t}' /proc/meminfo) || mem=null
swap=null
swapAbsent=false
if value=$(awk '$1==""SwapTotal:""{if(++ht!=1||$2!~/^[0-9]+$/)exit 1;t=$2} $1==""SwapFree:""{if(++hf!=1||$2!~/^[0-9]+$/)exit 1;f=$2} END{if(ht!=1||hf!=1||f>t)exit 1;if(t==0)print ""absent"";else printf ""%.2f"",100*(t-f)/t}' /proc/meminfo); then
 case ""$value"" in absent) swapAbsent=true;; *) swap=$value;; esac
fi
disk=null
if raw=$(df -Pk /); then
 disk=$(printf '%s\n' ""$raw"" | awk 'NR==2{if($5!~/^[0-9]+%$/)exit 1;sub(/%$/,"""",$5);printf ""%.0f"",$5;found=1}END{if(!found)exit 1}') || disk=null
fi
up=$(awk 'NR==1{if($1!~/^[0-9]+([.][0-9]+)?$/)exit 1;printf ""%.0f"",$1;found=1}END{if(!found)exit 1}' /proc/uptime) || up=null
wb=unknown
if command -v systemctl >/dev/null 2>&1; then
 for svc in workbuddy-switch.service workbuddy.service; do
  if state=$(systemctl show -p LoadState --value ""$svc"" 2>/dev/null) && [ ""$state"" = loaded ]; then
   if systemctl is-active --quiet ""$svc"" >/dev/null 2>&1; then wb=active; else rc=$?; if [ ""$rc"" -eq 3 ]; then wb=inactive; fi; fi
   break
  fi
 done
fi
codex=unknown
if command -v pgrep >/dev/null 2>&1; then if pgrep -x codex >/dev/null 2>&1; then codex=present; else rc=$?; if [ ""$rc"" -eq 1 ]; then codex=absent; fi; fi; fi
printf '{""cpu"":%s,""memory"":%s,""disk"":%s,""swap"":%s,""swapAbsent"":%s,""uptime"":%s,""workBuddy"":""%s"",""codex"":""%s""}\n' ""${cpu:-null}"" ""${mem:-null}"" ""${disk:-null}"" ""${swap:-null}"" ""${swapAbsent:-false}"" ""${up:-null}"" ""$wb"" ""$codex""
";
  public AwsCollector(IAwsRunner runner,Action<int> wait):this(runner,wait,Store.Monotonic){}
  public AwsCollector(IAwsRunner runner,Action<int> wait,Func<double> elapsed){this.runner=runner;this.wait=wait;this.elapsed=elapsed;}
  static Dictionary<string,object> ConfirmStatus(Dictionary<string,object> response,string instance){
   var rows=Store.Val(response,"Rows") as System.Collections.IList;
   var status=rows!=null&&rows.Count==1?rows[0] as Dictionary<string,object>:null;
   if(status==null||!String.Equals(Store.Val(status,"InstanceId") as string,instance,StringComparison.Ordinal))
    throw new AwsCallException("AWS \u5b9e\u4f8b\u8eab\u4efd\u672a\u786e\u8ba4");
   return status;
  }
  static Guid ConfirmCommand(Dictionary<string,object> sent,string instance){
   Guid command;var targets=Store.Val(sent,"InstanceIds") as System.Collections.IList;
   if(!Guid.TryParse(Store.Val(sent,"CommandId") as string,out command)||command==Guid.Empty||targets==null||targets.Count!=1||
      !String.Equals(targets[0] as string,instance,StringComparison.Ordinal))throw new AwsCallException("SSM \u547d\u4ee4\u6216\u76ee\u6807\u672a\u786e\u8ba4");
   return command;
  }
  static void ConfirmInvocation(Dictionary<string,object> result,Guid command,string instance){
   Guid actual;
   if(!Guid.TryParse(Store.Val(result,"CommandId") as string,out actual)||actual!=command||
      !String.Equals(Store.Val(result,"InstanceId") as string,instance,StringComparison.Ordinal))
    throw new AwsCallException("SSM \u7ed3\u679c\u8eab\u4efd\u4e0d\u5339\u914d");
  }
  static double? Pct(Dictionary<string,object>d,string key){var n=Store.Num(d,key);return n>=0&&n<=100?n:null;}
  public AwsSample Collect(AwsConfig config,Func<bool> active){
   var sample=new AwsSample();
   try{
    if(!config.Valid()||!active())throw new AwsCallException("未启用/配置无效");
    var status=ConfirmStatus(runner.Run(config,config.Region,new[]{"ec2","describe-instance-status","--instance-ids",config.Instance,"--include-all-instances","--query","{Rows:InstanceStatuses[].{InstanceId:InstanceId,State:InstanceState.Name,System:SystemStatus.Status,Instance:InstanceStatus.Status}}"}),config.Instance);
    sample.State=Store.Str(status,"State");
    if(!new[]{"pending","running","stopping","stopped","shutting-down","terminated"}.Contains(sample.State))sample.State="未知";
    sample.Health=Store.Str(status,"System")=="ok"&&Store.Str(status,"Instance")=="ok"?"检查正常":"检查未知/异常";
    if(sample.State!="running")return sample;
    if(!active())throw new AwsCallException("实时采样已停用");
    string parameters=Json.Serialize(new Dictionary<string,string[]>{{"commands",new[]{MetricsScript}}});
    var sent=runner.Run(config,config.Region,new[]{"ssm","send-command","--instance-ids",config.Instance,"--document-name","AWS-RunShellScript","--timeout-seconds","30","--parameters",parameters,"--query","Command"});
    Guid command=ConfirmCommand(sent,config.Instance);double pollStart=elapsed();
    const double pollBudget=45000;

    for(int i=0;i<8;i++){
     if(!active())throw new AwsCallException("实时采样已停用");
     double remaining=pollBudget-(elapsed()-pollStart);if(remaining<=0)break;
     wait((int)Math.Min(1500,remaining));
     if(!active())throw new AwsCallException("实时采样已停用");
     remaining=pollBudget-(elapsed()-pollStart);if(remaining<=0)break;
     var args=new[]{"ssm","get-command-invocation","--instance-id",config.Instance,"--command-id",command.ToString()};
     var timed=runner as IAwsTimedRunner;
     var result=timed==null?runner.Run(config,config.Region,args):timed.Run(config,config.Region,args,(int)Math.Min(25000,remaining));
     if(elapsed()-pollStart>=pollBudget)break;
     if(result==null)throw new AwsCallException("SSM响应无效");
     if(result.Count==0)continue; // InvocationDoesNotExist eventual-consistency sentinel
     ConfirmInvocation(result,command,config.Instance);
     string state=Store.Str(result,"Status");
     if(state=="Success"){
      object code=Store.Val(result,"ResponseCode");
      if(!(code is int)||(int)code!=0)throw new AwsCallException("SSM \u54cd\u5e94\u7801\u4e0d\u5339\u914d");
      var data=Json.DeserializeObject(Store.Str(result,"StandardOutputContent")) as Dictionary<string,object>;
      if(data==null)throw new AwsCallException("SSM指标响应无效");
      sample.Cpu=Pct(data,"cpu");sample.Memory=Pct(data,"memory");sample.Disk=Pct(data,"disk");sample.Swap=Pct(data,"swap");
      sample.SwapAbsent=Store.Flag(data,"swapAbsent");var up=Store.Num(data,"uptime");if(up>=0&&up<3153600000)sample.Uptime=up;
      string wb=Store.Str(data,"workBuddy"),cx=Store.Str(data,"codex");
      sample.WorkBuddy=wb=="active"?"运行":wb=="inactive"?"未运行":"未知";sample.Codex=cx=="present"?"进程存在":cx=="absent"?"未检测到":"未知";
      return sample;
     }
     if(new[]{"Failed","Cancelled","TimedOut","Cancelling"}.Contains(state))throw new AwsCallException("SSM指标读取失败");
     if(!new[]{"Pending","InProgress","Delayed"}.Contains(state))throw new AwsCallException("SSM \u72b6\u6001\u672a\u786e\u8ba4");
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
    if(data==null)throw new AwsCallException("AWS额度响应无效");
    var rawCredit=Store.Val(data,"accountPlanRemainingCredits");
    if(rawCredit!=null){var credits=Store.Obj(data,"accountPlanRemainingCredits");var amount=Store.Num(credits,"amount");if(Store.Str(credits,"unit")=="USD"&&amount>=0&&amount<1000000)result.Amount=amount;else result.AmountInvalid=true;}
    string plan=Store.Str(data,"accountPlanType");result.Plan=plan=="FREE"?"FREE":plan=="PAID"?"PAID":"未知";
    string status=Store.Str(data,"accountPlanStatus");
    result.Status=status=="ACTIVE"||status=="EXPIRED"||status=="NOT_STARTED"?status:"";
    var rawExpiry=Store.Val(data,"accountPlanExpirationDate");
    if(rawExpiry!=null){string stamp=rawExpiry as string??"";DateTimeOffset expiry;
     if(Regex.IsMatch(stamp,@"\A[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,7})?(?:Z|[+-][0-9]{2}:[0-9]{2})\z",RegexOptions.CultureInvariant)&&DateTimeOffset.TryParse(stamp,CultureInfo.InvariantCulture,DateTimeStyles.None,out expiry)){
      result.ExpiryAt=(expiry.UtcDateTime-new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc)).TotalMilliseconds;
      result.Expiry=expiry.ToLocalTime().ToString("yyyy-MM-dd",CultureInfo.InvariantCulture);
      result.ExpiryTimestamp=expiry.ToLocalTime().ToString("yyyy-MM-dd HH:mm zzz",CultureInfo.InvariantCulture);
     }else result.ExpiryInvalid=true;
    }
   }catch(AwsCallException e){result.Error=e.Message;}
   return result;
  }
 }
 public sealed class ActiveAwsCache {
  readonly AwsCollector collector;readonly Func<double> elapsed;readonly object guard=new object();
  string key="";bool enabled,busy;long generation;double next,creditNext;AwsSample latest;AwsCredit credit;
  public ActiveAwsCache(AwsCollector collector):this(collector,Store.Monotonic){}
  public ActiveAwsCache(AwsCollector collector,Func<double> elapsed){this.collector=collector;this.elapsed=elapsed;}
  public void Request(Settings settings,bool requested,bool force){
   var config=new AwsConfig(settings.AwsProfile,settings.AwsRegion,settings.AwsInstance);
   int interval=settings.AwsRefreshSeconds;bool wantsResource=settings.Pinned.Any(k=>k.StartsWith("aws_")&&k!="aws_credit"&&k!="aws_expiry");bool wantsCredit=settings.Pinned.Contains("aws_credit")||settings.Pinned.Contains("aws_expiry");
   string configKey=config.Key+"|"+wantsResource+"|"+wantsCredit;
   bool want=settings.AwsActive&&requested&&config.Valid()&&(wantsResource||wantsCredit);double now=elapsed(),wall=Store.Epoch();long version;
   lock(guard){
    if(want!=enabled||configKey!=key){generation++;latest=null;credit=null;next=0;creditNext=0;key=configKey;}
    enabled=want;
    // Wall time is only an observation timestamp; a correction must not strand future-dated data.
    if(latest!=null&&latest.At>wall+5000){latest=null;next=0;}
    if(credit!=null&&credit.At>wall+5000){credit=null;creditNext=0;next=0;}
    if(!want||busy||(!force&&now<next))return;
    version=generation;busy=true;next=now+interval*1000;
   }
   ThreadPool.QueueUserWorkItem(_=>{
    Func<bool> allowed=()=>{lock(guard)return enabled&&generation==version;};
    AwsSample s=null;AwsCredit c=null;
    // Instance/SSM access and account credit permissions are independent.
    try{if(wantsResource)s=collector.Collect(config,allowed);}
    catch{s=new AwsSample{At=Store.Epoch(),Error="AWS采样失败"};}
    bool need;lock(guard)need=enabled&&generation==version&&wantsCredit&&(credit==null||now>=creditNext);
    if(need&&allowed())try{c=collector.Credit(config,allowed);}
    catch{c=new AwsCredit{At=Store.Epoch(),Error="AWS额度读取失败"};}
    lock(guard){
     if(enabled&&generation==version){double finished=elapsed();next=finished+interval*1000;if(s!=null)latest=s;if(c!=null){credit=c;creditNext=finished+(c.Error.Length>0?60000:c.NeedsRetry?6*60000:6*3600000);}}
     busy=false;
    }
   });
  }
  public bool Busy{get{lock(guard)return busy;}}
  public AwsSample Latest{get{lock(guard)return latest;}}
  public AwsCredit Credit{get{lock(guard)return credit;}}
 }
}

