/* IQRA notification worker. No caching or Firebase/auth modifications. */
'use strict';
// Shared expiry policy (epoch milliseconds, independent of display timezone).
const iqAlertSnoozed=e=>String(e?.id||'').includes(':snooze:');
function iqAlertExpiry(e){
 if(!e||!Number.isFinite(e.at))return -Infinity;
 if(iqAlertSnoozed(e))return Number.isFinite(e.snoozeDeadline)?Math.min(e.at+120000,e.snoozeDeadline):-Infinity;
 if(String(e.id||'').startsWith('night-plan:')){const d=String(e.id).split(':')[1];const midnight=Date.parse(d+'T00:00:00+05:30');return Math.min(e.at+600000,e.at>=midnight?midnight+10*3600000:midnight)}
 const end=e.at+(e.kind==='test'?300000:120000);
 return e.offset>0&&Number.isFinite(e.target)?Math.min(end,e.target):end;
}
const iqAlertFresh=(e,now=Date.now())=>!!e&&Number.isFinite(e.at)&&e.at<=now&&now<iqAlertExpiry(e);
function iqAlertSnoozeDeadline(e){
 if(iqAlertSnoozed(e))return Number.isFinite(e.snoozeDeadline)?e.snoozeDeadline:-Infinity;
 if(Number.isFinite(e.target))return e.offset>0?e.target:e.target+17*60000;
 return e.at+17*60000;
}
function iqAlertMakeSnooze(e,minutes,now=Date.now()){
 if(!iqAlertFresh(e,now))return null;
 const at=now+minutes*60000,deadline=iqAlertSnoozeDeadline(e);
 if(at>=deadline)return null;
 const title=String(e.title).replace(/^Snoozed: /,'').replace(/^In \d+ min: /i,'').replace(/^Starting now: /i,'').replace(/ Salah (?:in \d+ min|now)$/i,' Salah');
 return {...e,id:String(e.id).split(':snooze:')[0].slice(0,270)+':snooze:'+at,at,title:'Snoozed: '+title,offset:undefined,target:undefined,snoozeDeadline:deadline};
}

const DB='iqra-smart-notification-v2';
const openDB=()=>new Promise((resolve,reject)=>{let r=indexedDB.open(DB,1);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('claims'))r.result.createObjectStore('claims');if(!r.result.objectStoreNames.contains('config'))r.result.createObjectStore('config')};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
async function store(name,mode,fn){let db=await openDB();return new Promise((resolve,reject)=>{let tx=db.transaction(name,mode),s=tx.objectStore(name),out;try{fn(s,v=>out=v)}catch(e){tx.abort();reject(e)}tx.oncomplete=()=>{db.close();resolve(out)};tx.onerror=()=>{db.close();reject(tx.error)};tx.onabort=()=>{db.close();reject(tx.error||Error('Transaction aborted'))}})}
async function claim(id){return store('claims','readwrite',(s,done)=>{let r=s.get(id);r.onsuccess=()=>{if(r.result&&r.result>Date.now()-3*864e5){done(false);return}s.put(Date.now(),id);done(true);let c=s.openCursor();c.onsuccess=()=>{let cur=c.result;if(cur){if(cur.value<Date.now()-3*864e5)cur.delete();cur.continue()}}}})}
const config=()=>store('config','readonly',(s,done)=>{let r=s.get('push');r.onsuccess=()=>done(r.result)});
const valid=e=>e&&typeof e.id==='string'&&e.id.length<400&&typeof e.title==='string'&&typeof e.body==='string'&&Number.isFinite(e.at)&&['salah','task','test','extra'].includes(e.kind);
async function clientsInScope(){return (await self.clients.matchAll({type:'window',includeUncontrolled:true})).filter(c=>c.url.startsWith(self.registration.scope))}
const nightDate=e=>String(e?.id||'').startsWith('night-plan:')?e.id.split(':')[1]:null;
function nightKeep(e){let d=nightDate(e);return !!d&&Date.now()<Date.parse(d+'T10:00:00+05:30')}
async function nightState(){return store('config','readonly',(s,done)=>{let r=s.get('night-state');r.onsuccess=()=>done(r.result)})}
async function nightAllowed(e){let st=await nightState();return !nightDate(e)||st?.enabled!==false&&!st?.reviewed?.includes(nightDate(e))}
async function queueNight(e){let date=nightDate(e),at=Date.now()+300000;if(!date||!nightKeep(e)||!await nightAllowed(e))return false;let pc=await config();if(!pc?.url||!pc?.token||!pc?.subscription)return false;try{let res=await fetch(pc.url+'/night-snooze',{method:'POST',headers:{Authorization:'Bearer '+pc.token,'Content-Type':'application/json'},body:JSON.stringify({subscription:pc.subscription,date,at})});if(!res.ok)return false;let r=await res.json();at=Number(r.scheduledAt)||at;for(let c of await clientsInScope())c.postMessage({type:'iqra-night-snoozed',date,at});return true}catch{return false}}
async function sweepExpired(){try{for(let n of await self.registration.getNotifications()){if(n.data?.event&&(!await nightAllowed(n.data.event)||!iqAlertFresh(n.data.event)&&!nightKeep(n.data.event)))n.close()}}catch{}}
async function deliver(e,desktop=true,snooze=5,source){await sweepExpired();if(!valid(e)||!iqAlertFresh(e)||!await nightAllowed(e))return {delivered:false,desktopShown:false};if(!await claim(e.id))return {delivered:false,desktopShown:false};let desktopShown=false;let list=await clientsInScope();if(!iqAlertFresh(e))return {delivered:false,desktopShown:false};let c=(e.id.startsWith('manual:')?list.find(c=>c.id===source?.id):null)||list.find(c=>c.focused)||list.find(c=>c.visibilityState==='visible')||list.find(c=>c.id===source?.id)||list[0];if(c)c.postMessage({type:'iqra-alert',event:e});if(desktop&&iqAlertFresh(e)){try{await self.registration.showNotification('IQRA · '+e.title,{body:e.body,tag:String(e.id).startsWith('night-plan:')?'night-plan:'+e.id.split(':')[1]:e.id,requireInteraction:String(e.id).startsWith('night-plan:'),...(String(e.id).startsWith('night-plan:')?{icon:new URL('iqra-icon-192.png',self.registration.scope).href,vibrate:[250,120,250,120,450],renotify:true}:{}),data:{event:e,snooze},actions:String(e.id).startsWith('night-plan:')?[{action:'plan',title:'PLAN NOW'},{action:'night-snooze',title:'5 MIN LATER'}]:[{action:'snooze',title:`Snooze ${snooze} min`},{action:'dismiss',title:'Dismiss'}]});desktopShown=true}catch(err){try{await self.registration.showNotification('IQRA · '+e.title,{body:e.body,tag:e.id,data:{event:e,snooze}});desktopShown=true}catch{if(!c)throw err}}}if(desktopShown&&!iqAlertFresh(e))await sweepExpired();return {delivered:true,desktopShown}}
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));self.addEventListener('activate',e=>e.waitUntil(Promise.all([self.clients.claim(),sweepExpired()])));
self.addEventListener('message',e=>{let d=e.data||{},port=e.ports[0];if(d.type==='iqra-deliver')e.waitUntil(deliver(d.event,d.desktop,d.snooze,e.source).then(result=>port?.postMessage({ok:true,...result})).catch(err=>port?.postMessage({ok:false,error:String(err)})));if(d.type==='iqra-night-state')e.waitUntil(store('config','readwrite',(s,done)=>{s.put({reviewed:d.reviewed,enabled:d.enabled},'night-state');done(true)}).then(()=>port?.postMessage({ok:true})).catch(()=>port?.postMessage({ok:false})));if(d.type==='iqra-push-config')e.waitUntil(store('config','readwrite',(s,done)=>{s.put(d.config,'push');done(true)}).then(()=>port?.postMessage({ok:true})).catch(()=>port?.postMessage({ok:false}))) });
self.addEventListener('push',e=>{e.waitUntil((async()=>{let data;try{data=e.data.json()}catch{return}let ev=data.event;if(!valid(ev)||!iqAlertFresh(ev)){await sweepExpired();return;}await deliver(ev,true,[5,10,15].includes(data.snooze)?data.snooze:5)})())});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil((async()=>{let ev=e.notification.data?.event;if(!valid(ev))return;let list=await clientsInScope();let c=list.find(c=>c.focused)||list.find(c=>c.visibilityState==='visible')||list[0];if(String(ev.id).startsWith('night-plan:')){let date=ev.id.split(':')[1];if(!await nightAllowed(ev))return;if(e.action==='night-snooze'&&await queueNight(ev))return;if(c){await c.focus();c.postMessage({type:'iqra-night-open',date});}else await self.clients.openWindow(self.registration.scope+'#iqra-night='+date);return}if(e.action==='dismiss'){for(let cl of list)cl.postMessage({type:'iqra-dismiss',id:ev.id});return}if(e.action==='snooze'){for(let cl of list)cl.postMessage({type:'iqra-dismiss',id:ev.id});if(!iqAlertMakeSnooze(ev,[5,10,15].includes(e.notification.data.snooze)?e.notification.data.snooze:5))return;if(c){c.postMessage({type:'iqra-snooze',event:ev});return}let pc;try{pc=await config();if(pc?.url&&pc?.token&&pc?.subscription){let res=await fetch(pc.url+'/snooze',{method:'POST',headers:{Authorization:'Bearer '+pc.token,'Content-Type':'application/json'},body:JSON.stringify({subscription:pc.subscription,event:ev,minutes:e.notification.data.snooze})});if(res.ok)return}}catch{};let url=new URL('./',self.registration.scope);url.hash='iqra-snooze='+encodeURIComponent(JSON.stringify(ev));await self.clients.openWindow(url.href);return}if(c)await c.focus();else await self.clients.openWindow(self.registration.scope)})())});

// A swipe is not completion. Where the browser reports it, queue a bounded follow-up in the cloud.
self.addEventListener('notificationclose',e=>{const ev=e.notification.data?.event;if(nightDate(ev))e.waitUntil(queueNight(ev).catch(()=>{}))});
