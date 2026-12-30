import {api,cache,kv,InputFile} from 'sdk';
function png(b){
if(b.length<57||b.length>4194304)return false;
const v=new DataView(b.buffer,b.byteOffset,b.length),u=i=>v.getUint32(i);
if(u(0)!==0x89504e47||u(4)!==0x0d0a1a0a||u(8)!==13||u(12)!==0x49484452||u(16)!==1008||u(20)!==615||b[24]!==8||![2,6].includes(b[25])||b[26]||b[27]||b[28])return false;
let img=false;
for(let p=33,i=0;p+12<=b.length&&i<2048;i++){
const n=u(p),t=String.fromCharCode(...b.subarray(p+4,p+8));
p+=12+n;
if(t==='IDAT')img=img||n>0;
else if(t==='IEND')return img&&!n&&p===b.length;
else if(!['sRGB','gAMA','cHRM','pHYs','sBIT'].includes(t))return false;
}
return false;
}
export default async function(m){
const a=m.from,id=a?.id,r=m.message_id,d=m.document,c='@skg1400632244_list';
if(!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(r)||r<1||a.is_bot||m.chat?.type!=='private'||m.chat.id!==id||m.forward_origin||m.via_bot||m.sender_chat||m.business_connection_id)return;
const t=(u,s,e)=>a.language_code?.startsWith('uk')?u:a.language_code?.startsWith('ru')?s:e;
const say=text=>api.sendMessage({chat_id:id,text}),ch={chat_id:c,disable_notification:true};
const member=user_id=>api.getChatMember({chat_id:c,user_id});
const tip=t('Чат можна видалити. Не блокуйте бота.','Чат можно удалить. Не блокируйте бота.','You can delete this chat. Keep the bot unblocked.');
const help=t('Оформлення, NFT-ім’я та ID публікуються в ','Оформление, NFT-имя и ID публикуются в ','Designs, NFT usernames and IDs are public in ')+c+'\n/c — '+t('скинути порядок подарунків','сбросить порядок подарков','reset gift order')+'\n/status — '+t('стан','статус','status')+'\n\n'+tip;
const x=(d?m.caption||'':m.text||'').trim().replace(/^(\/\w+)@Skgramwallet_bot(?=\s|$)/i,'$1');
const ver='SKgram v30';
let posted=false;
try{
if(await cache.incr('flood:'+id,1,{ttl:60})>12)return;
if(x==='/ping')return say(ver+' OK');
if(x==='/status'||x==='/connect'){
const me=await api.getMe();
if(!(await member(me.id)).can_post_messages)return say(ver+' POST_OFF');
if(x==='/status')return say(ver+' POST_OK '+c);
if((await member(id)).status!=='creator')return say(help);
await api.sendMessage({...ch,text:'#SKgramRelayV1 @'+me.username+' '+me.id});
return say('OK '+c);
}
const b=x===(d?'/skgram_banner_v1':'/skgram_banner_reset_v1');
const k=d?/^\/skgram_publish_v1( cleanup)?$/.test(x):/^\/skgram_reset_v1( cleanup)?$/.test(x);
const z=!d&&x==='/c',o=z||(!d&&/^\/skgram_order_v[12] /.test(x));
const g=!d&&x.startsWith('/skgram_badges_v1\n');
const n=!d&&/^\/skgram_name_v1 (reset|[12] [a-z0-9_]{1,32})$/.exec(x);
if(!n&&!b&&!k&&!o&&!g)return say(help);
const key=g?'badges:v1':(n?'name:v1:':o?'order:v2:':b?'banner:v1:':'card:v15:')+id,L='lock:'+key;
if(!await cache.add(L,r,{ttl:90}))return say(t('Спробуйте пізніше','Попробуйте позже','Try later'));
try{
let user;
try{user=await member(id)}catch(e){if(g||!/USER_NOT_PARTICIPANT|user is not a member/i.test(e.description||''))throw e}
if(user?.status==='kicked'||(g&&user?.status!=='creator'))return say(help);
const old=await kv.get(key,{consistent:true});
if(old&&old.request>=r)return;
let data,text,file,msg;
if(n){
text='#SKgramName'+id+' '+n[1];
msg=n[1]==='reset'?t('Фон скинуто','Фон сброшен','Background reset'):
(n[1][0]==='2'?t('Фон профілю','Фон профиля','Profile background'):t('Фон імені','Фон имени','Username background'))+' · @'+n[1].slice(2);
}else if(g){
const rows=x.split('\n').slice(1),ids=new Set();
if(rows[0]!=='# SKgram badges'||x.length>4050)return say(help);
for(const l of rows.slice(1)){
const h=/^([1-9]\d{3,14}) ([1-9]\d?)(?: (.{1,300}))?$/.exec(l);
if(!h||+h[2]>53||ids.has(h[1]))return say(help);
ids.add(h[1]);
}
text=rows.join('\n');
msg=t('Галочки оновлено','Галочки обновлены','Badges updated');
}else if(o){
data=z?'0000000000000000':x.slice(x.indexOf(' ')+1);
if(data.length<16||data.length>3840||data.length%8||/[^A-Za-z0-9_-]/.test(data))return say(help);
text='#SKgramOrder'+id+' '+r+' '+data;
msg=z?t('Порядок скинуто','Порядок сброшен','Order reset'):t('Порядок збережено','Порядок сохранён','Order saved');
}else{
text=(b?'#SKgramBanner':'#SKgramCard')+id+(d?'':' reset');
msg=b?t('Банер оновлено','Баннер обновлён','Banner updated'):t('Картку оновлено','Карта обновлена','Card updated');
if(d){
if(!d.file_id||d.file_size>4194304)return say('PNG 1008×615, 4 MiB');
const bytes=await api.getFileContent(d.file_id);
if(!png(bytes))return say('PNG 1008×615, 4 MiB');
const name=b?'SKgram-banner.png':'SKgram-card.png';
file=()=>d.file_name===name&&d.mime_type==='image/png'?d.file_id:new InputFile(bytes,name,{type:'image/png'});
}
}
const now=Math.floor(Date.now()/1000);
let p;
if(old?.id>0&&(g||(file&&!old.reset&&now-old.date>=169200))){
const ref={chat_id:c,message_id:old.id};
try{
p=g?await api.editMessageText({...ref,text,link_preview_options:{is_disabled:true}}):await api.editMessageMedia({...ref,media:{type:'document',media:file(),caption:text}});
}catch(e){
const why=e.description||e.message||'';
if(/not modified/i.test(why))p={message_id:old.id,date:old.date};
else if(!/not found|can.t be edited|message_id_invalid/i.test(why))throw e;
}
}
if(!p)p=file?await api.sendDocument({...ch,document:file(),caption:text}):await api.sendMessage({...ch,text,link_preview_options:{is_disabled:true}});
if(!p?.message_id)throw Error('POST');
posted=true;
const state={request:r,id:p.message_id,date:p.date||now,reset:n?n[1]==='reset':z||(!d&&!g&&!o)};
if(o)state.data=data;
await kv.set(key,state);
if(old?.id&&old.id!==state.id&&now-old.date<172800){
try{await api.deleteMessage({chat_id:c,message_id:old.id})}catch{}
}
await say('✅ '+msg+'\n\n'+tip);
if(k&&x.endsWith(' cleanup'))try{await api.deleteMessage({chat_id:id,message_id:r})}catch{}
}finally{
try{if(await cache.get(L)===r)await cache.delete(L)}catch{}
}
}catch(e){
console.warn(e.code||e.type||'SDK');
if(!posted)await say(t('Не вдалося зберегти','Не удалось сохранить','Save failed')+' /status');
}
}
