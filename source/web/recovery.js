'use strict';
function showRecovery(code){
 const dialog=document.createElement('dialog');
 dialog.className='pocket-dialog stack';
 dialog.setAttribute('aria-labelledby','recovery-title');
 dialog.innerHTML=`<h2 id="recovery-title">保存恢复码</h2>
 <p>仅显示一次。请妥善保存，旧恢复码已失效。</p>
 <input readonly aria-label="恢复码" autocomplete="off" spellcheck="false">
 <p role="status"></p>
 <div class="bar recovery-actions"><button type="button">复制恢复码</button><button class="new-chat" type="button">已保存</button></div>`;
 const field=dialog.querySelector('input'),status=dialog.querySelector('[role=status]');
 const [copy,done]=dialog.querySelectorAll('button');
 field.value=code;
 copy.onclick=async()=>{
  try{
   await navigator.clipboard.writeText(code);
   status.textContent='已复制，保存后请清理剪贴板。';
  }catch{
   status.textContent='未能自动复制，请点击复制或长按上方恢复码手动复制。';
   field.select();
  }
 };
 dialog.oncancel=e=>e.preventDefault();
 document.body.append(dialog);
 try{dialog.showModal()}catch(e){field.value='';dialog.remove();throw e}
 copy.click();
 return new Promise(resolve=>{
  done.onclick=()=>{field.value='';dialog.close();dialog.remove();resolve()};
 });
}
