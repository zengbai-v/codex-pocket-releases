using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
namespace PocketHud {
 public sealed class FixtureAwsRunner:IAwsRunner {
  public readonly List<string> Calls=new List<string>();
  public bool FailAuth,Stopped;int reads;
  public Dictionary<string,object> Run(AwsConfig config,string region,string[] args){
   Calls.Add(args[0]+" "+args[1]);
   if(FailAuth)throw new AwsCallException("AWS授权失效或无权限，请重新授权",true);
   if(args[0]=="ec2")return new Dictionary<string,object>{{"State",Stopped?"stopped":"running"},{"System","ok"},{"Instance","ok"}};
   if(args[0]=="freetier")return new Dictionary<string,object>{{"accountPlanRemainingCredits",new Dictionary<string,object>{{"amount",42.50}}},{"accountPlanExpirationDate","2027-01-15T00:00:00Z"},{"accountPlanType","FREE"}};
   if(args[1]=="send-command"){
    if(!args.Contains("AWS-RunShellScript")||!args.Contains(config.Instance)||!args.Contains("--parameters"))throw new Exception("fixture: incorrect AWS request");
    return new Dictionary<string,object>{{"CommandId","12345678-1234-1234-1234-123456789012"}};
   }
   if(args[1]=="get-command-invocation"){
    if(reads++%2==0)return new Dictionary<string,object>{{"Status","InProgress"}};
    return new Dictionary<string,object>{{"Status","Success"},{"StandardOutputContent","{\"cpu\":36,\"memory\":64,\"disk\":81,\"swap\":null,\"swapAbsent\":true,\"uptime\":123456,\"workBuddy\":\"active\",\"codex\":\"present\"}"}};
   }
   throw new Exception("fixture: unexpected AWS request");
  }
  public static Settings Options(){
   var s=new Settings{AwsActive=true,AwsProfile="synthetic_profile",AwsRegion="ap-southeast-2",AwsInstance="i-0123456789abcdef0",AwsRefreshSeconds=120};
   s.Pinned=new[]{"pocket","aws_state","aws_cpu","aws_memory","aws_disk","aws_swap","aws_uptime","aws_workbuddy","aws_codex","aws_credit","aws_expiry"};s.Normalize();return s;
  }
  static void Assert(bool yes,string message){if(!yes)throw new Exception("AWS mock: "+message);}
  public static void Verify(){
   var fake=new FixtureAwsRunner();var collector=new AwsCollector(fake,_=>{});
   var config=new AwsConfig("synthetic_profile","ap-southeast-2","i-0123456789abcdef0");
   Assert(config.Valid()&&!new AwsConfig("a;\"bad","region","i-1").Valid(),"configuration validation");
   var options=Options();options.AwsActive=false;var cache=new ActiveAwsCache(collector);cache.Request(options,true,true);Thread.Sleep(30);Assert(fake.Calls.Count==0,"default/off makes no call");
   options.AwsActive=true;cache.Request(options,true,true);
   for(int i=0;i<100&&cache.Busy;i++)Thread.Sleep(10);
   var sample=cache.Latest;Assert(sample!=null&&sample.Cpu==36&&sample.Memory==64&&sample.Disk==81&&sample.SwapAbsent&&sample.WorkBuddy=="运行"&&sample.Codex=="进程存在","mock metrics");
   Assert(cache.Credit!=null&&cache.Credit.Amount==42.5&&cache.Credit.Expiry.Length>0,"mock credit");
   Assert(fake.Calls.Count(x=>x=="ssm send-command")==1,"one SSM dispatch");
   int count=fake.Calls.Count;cache.Request(options,true,false);Assert(fake.Calls.Count==count,"refresh throttling");
   options.AwsActive=false;cache.Request(options,true,true);Assert(cache.Latest==null,"disabling clears cache");
   var creditOnly=Options();creditOnly.Pinned=new[]{"aws_credit"};var creditFake=new FixtureAwsRunner();var creditCache=new ActiveAwsCache(new AwsCollector(creditFake,_=>{}));creditCache.Request(creditOnly,true,true);for(int i=0;i<100&&creditCache.Busy;i++)Thread.Sleep(10);Assert(creditFake.Calls.SequenceEqual(new[]{"freetier get-account-plan-state"}),"credit-only avoids EC2/SSM");
   fake.FailAuth=true;var bad=collector.Collect(config,()=>true);Assert(bad.Error.Contains("授权")&&bad.Cpu==null,"auth failure");
   fake.FailAuth=false;fake.Stopped=true;int previous=fake.Calls.Count;var stopped=collector.Collect(config,()=>true);Assert(stopped.State=="stopped"&&fake.Calls.Count==previous+1,"stopped instance does not invoke SSM");
   Assert(CliAwsRunner.Quote("file://a b")=="\"file://a b\"","argv quoting");
  }
 }
}

