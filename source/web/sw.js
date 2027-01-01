'use strict';
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
self.addEventListener('push',event=>{
 let data={};try{data=event.data?.json()||{}}catch{}
 const text=data.kind==='approval'?'任务需要在电脑端确认授权或输入。':data.kind==='stopped'?'任务已停止，请查看会话。':'任务已完成，可以查看结果。';
 const id=uuid.test(data.threadId||'')?data.threadId:null,nodeId=typeof data.nodeId==='string'&&uuid.test(data.nodeId)?data.nodeId:null;
 event.waitUntil((async()=>{
  if(typeof relayNotificationMatches==='function'&&!await relayNotificationMatches(nodeId))return;
  await self.registration.showNotification('Codex Pocket',{body:text,icon:'/icon-192.png',tag:'pocket-'+(id||'task')+'-'+(data.kind||'update'),data:{id,nodeId}});
 })())
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();const id=event.notification.data?.id,target=new URL(uuid.test(id||'')?'/?thread='+id:'/',self.location.origin);
 event.waitUntil((async()=>{const relay=typeof relayNotificationMatches==='function',nodeId=event.notification.data?.nodeId;if(relay){if(!await relayNotificationMatches(nodeId))return;target.searchParams.set('pocket-notification-node',nodeId)}const url=target.href,windows=await clients.matchAll({type:'window',includeUncontrolled:true});for(const client of windows){if(new URL(client.url).origin===self.location.origin){if(relay&&!await relayNotificationMatches(nodeId))return;try{const next=await client.navigate(url);if(next){await next.focus();return}}catch{}}}if(!relay||await relayNotificationMatches(nodeId))await clients.openWindow(url)})())
});
