'use strict';
const el=id=>document.getElementById(id),form=el('sign'),error=el('error'),reload=el('reload');
const modes=['login','register','recover'];
let mode='login',locked=false;
el('domain').textContent=location.host;
function lock(value){
 locked=value;
 for(const field of form.elements)field.disabled=value;
 for(const id of modes)el(id).disabled=value;
}
function select(key){
 if(locked)return;
 mode=key;form.reset();error.textContent='';
 const login=key==='login',recover=key==='recover';
 el('heading').textContent=login?'登录工作站':recover?'恢复账户':'创建节点账户';
 el('code').hidden=el('confirm').hidden=login;
 el('code').firstChild.textContent=recover?'恢复码':'一次性引导码 · 8 位数字';
 form.elements.code.inputMode=recover?'text':'numeric';
 form.elements.password.minLength=login?0:8;
 el('username').hidden=recover;
 form.elements.user.required=!recover;
 form.elements.code.required=form.elements.repeat.required=!login;
 form.elements.password.autocomplete=login?'current-password':'new-password';
 el('password').textContent=login?'密码':'新密码 · 至少 8 个字符';
 form.querySelector('button').textContent=login?'登录':recover?'重置密码并撤销旧登录':'创建账户';
 for(const id of modes)el(id).hidden=id===key;
 el('heading').focus();
}
for(const id of modes)el(id).onclick=()=>select(id);
reload.onclick=()=>location.reload();
function unknown(){
 form.reset();
 error.textContent='操作结果待确认。请重新加载后使用相应密码登录核对，未重新提交。';
 reload.hidden=false;
 reload.focus();
}
function recoveryFallback(code){
 const section=document.createElement('section');
 section.id='auth-recovery-fallback';section.className='stack';
 section.innerHTML='<h2>保存恢复码</h2><p>操作已成功。新恢复码仅在此处显示一次，请妥善保存。</p><input readonly aria-label="恢复码" autocomplete="off" spellcheck="false"><p role="status"></p><div class="bar recovery-actions"><button type="button">复制恢复码</button><button type="button" class="new-chat">已保存</button></div>';
 const field=section.querySelector('input'),status=section.querySelector('[role=status]'),[copy,done]=section.querySelectorAll('button');
 field.value=code;form.after(section);field.focus();
 copy.onclick=async()=>{try{await navigator.clipboard.writeText(field.value);status.textContent='已复制，请保存到安全位置。'}catch{field.select();status.textContent='请手动复制。'}};
 return new Promise(resolve=>{done.onclick=()=>{field.value='';code='';section.remove();resolve()}});
}
form.onsubmit=async e=>{
 e.preventDefault();
 if(locked)return;
 const operation=mode,d=Object.fromEntries(new FormData(form));
 if(operation!=='login'&&d.password!==d.repeat){error.textContent='两次密码不一致';return}
 delete d.repeat;
 lock(true);error.textContent='正在处理…';
 const controller=new AbortController();let timer;
 const expired=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Authentication deadline'))},45000)});
 let result,r;
 try{
  const request=(async()=>{
   const response=await fetch('/auth/'+operation,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d),signal:controller.signal});
   if(controller.signal.aborted)throw Error('Authentication expired');
   const data=await response.json();
   if(controller.signal.aborted)throw Error('Authentication expired');
   return {response,data};
  })();
  const settled=await Promise.race([request,expired]);r=settled.response;result=settled.data;
 }catch{unknown();return}
 finally{clearTimeout(timer);d.password=d.code=''}
 if(!r.ok){
  if(r.status>=400&&r.status<500&&r.status!==408&&typeof result?.error==='string'&&result.error){error.textContent=result.error;lock(false)}
  else unknown();
  return;
 }
 const object=!!result&&typeof result==='object'&&!Array.isArray(result);
 if(!object||(operation==='login'?Object.keys(result).length!==0:Object.keys(result).length!==1||typeof result.recovery!=='string'||!/^[A-Za-z0-9_-]{22}$/.test(result.recovery))){unknown();return}
 form.reset();error.textContent='';
 if(result.recovery){
  try{await showRecovery(result.recovery)}catch{await recoveryFallback(result.recovery)}
  result.recovery='';
 }
 location.reload();
};
