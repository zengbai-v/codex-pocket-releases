'use strict';
const el=id=>document.getElementById(id),form=el('sign');
let mode='login';
el('domain').textContent=location.host;
function select(key){
 mode=key;form.reset();el('error').textContent='';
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
 for(const id of ['login','register','recover'])el(id).hidden=id===key;
}
for(const id of ['login','register','recover'])el(id).onclick=()=>select(id);
form.onsubmit=async e=>{
 e.preventDefault();
 const d=Object.fromEntries(new FormData(form));
 if(mode!=='login'&&d.password!==d.repeat){el('error').textContent='两次密码不一致';return}
 delete d.repeat;
 const button=form.querySelector('button');button.disabled=true;
 try{
  const r=await fetch('/auth/'+mode,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});
  const result=await r.json();
  if(!r.ok){el('error').textContent=result.error;return}
  form.reset();
  if(result.recovery)await showRecovery(result.recovery);
  location.reload();
 }catch{el('error').textContent='连接中断，请重新登录确认账户状态'}
 finally{button.disabled=false}
};
