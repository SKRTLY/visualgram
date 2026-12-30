import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {deflateSync} from 'node:zlib';

// Execute the actual handlers with an in-memory SDK and no Telegram traffic.
const state=new Map(), locks=new Map(), posts=new Map(), replies=[];
let serial=0, offline=false;
const kv={get:k=>state.get(k),set:(k,v)=>state.set(k,v)};
const cache={incr:()=>1,get:k=>locks.get(k),delete:k=>locks.delete(k),
  add(k,v){ if(locks.has(k))return false;locks.set(k,v);return true; }};
function send(p) {
  if (p.chat_id!=='@skg1400632244_list') {replies.push(p.text);return;}
  if (offline) throw new Error('offline');
  const message_id=p.message_id||++serial;
  posts.set(message_id,p);
  return {message_id,date:Math.floor(Date.now()/1000)};
}
function chunk(type,data) {
  const b=Buffer.alloc(data.length+12);
  b.writeUInt32BE(data.length);b.write(type,4);data.copy(b,8);
  let crc=-1;
  for (const byte of b.subarray(4,-4)){
    crc^=byte;
    for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  b.writeUInt32BE((~crc)>>>0,b.length-4);
  return b;
}
const header=Buffer.alloc(13);
header.writeUInt32BE(1008);header.writeUInt32BE(615,4);header[8]=8;header[9]=6;
const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
  chunk('IDAT',deflateSync(Buffer.alloc(615*(1+1008*4)))),chunk('IEND',Buffer.alloc(0))]);
const api={sendMessage:send,sendDocument:send,editMessageText:send,getFileContent:()=>png,
  getChatMember:p=>({status:p.user_id===1234?'creator':'member'}),
  answerInlineQuery:p=>p,deleteMessage:p=>p.chat_id==='@skg1400632244_list' && posts.delete(p.message_id)};
function handler(name) {
  const src=readFileSync(new URL('../handlers/'+name+'.js',import.meta.url),'utf8');
  return Function('api','kv','cache',src.replace(/^import .*$/m,'').replace('export default','return'))(api,kv,cache);
}
const handle=handler('message'), inline=handler('inline_query');
const submit=(id,text,uid=5678,extra={})=>handle({message_id:id,from:{id:uid,language_code:'uk'},
  chat:{type:'private',id:uid},text,...extra});
const doc=(id,caption,name)=>submit(id,'',5678,{caption,document:{file_name:name,file_id:name,file_size:png.length,mime_type:'image/png'}});
await doc(1,'/skgram_banner_v1','SKgram-banner.png');
await doc(1,'/skgram_banner_v1','SKgram-banner.png');
assert.equal(serial,1);assert.equal(posts.get(1).caption,'#SKgramBanner5678');
assert.match(replies.at(-1),/Не блокуйте/);
await doc(2,'/skgram_publish_v1 cleanup','SKgram-card.png');
assert.equal(posts.get(2).caption,'#SKgramCard5678');
const data='12345678abcdefgh';
await submit(3,'/skgram_order_v2 '+data);
assert.equal(posts.get(3).text,'#SKgramOrder5678 3 '+data);
await submit(4,'/c@SkgramSetting_bot');
assert.equal(posts.get(4).text,'#SKgramOrder5678 4 0000000000000000');
await submit(3,'/skgram_order_v2 '+data);
assert.equal((await inline({id:'q',from:{id:1},query:'skorder2 5678'})).results[0].input_message_content.message_text,
  'skorder2 5678 4 0000000000000000');
const badges='/skgram_badges_v1\n# SKgram badges\n5678 53 Hello';
await submit(5,badges);assert.equal(serial,4);
await submit(6,badges,1234);assert.equal(posts.get(5).text,'# SKgram badges\n5678 53 Hello');
await submit(7,'/skgram_badges_v1\n# SKgram badges',1234);
assert.equal(posts.get(5).text,'# SKgram badges');
await submit(8,'/skgram_banner_reset_v1');assert.equal(posts.get(6).text,'#SKgramBanner5678 reset');
assert.ok(posts.has(2));
await submit(9,'/skgram_reset_v1 cleanup');assert.equal(posts.get(7).text,'#SKgramCard5678 reset');
await submit(10,'/clear');await submit(11,'/clean');await submit(12,'/c',5678,{forward_origin:{}});
assert.equal(serial,7);
offline=true;
await submit(13,'/skgram_order_v2 '+data);
assert.equal(state.get('order:v2:5678').request,4);assert.match(replies.at(-1),/Не вдалося/);
offline=false;
await submit(13,'/skgram_order_v2 '+data);
assert.equal(state.get('order:v2:5678').request,13);
assert.equal(locks.size,0);
console.log('PASS settings relay');

for(const name of ['message','../mobile/message']){
  const run=handler(name),uid=name==='message'?9731:9732;
  const update=(id,body,other={})=>run({message_id:id,from:{id:uid,language_code:'uk'},
    chat:{type:'private',id:uid},text:'/skgram_name_v1 '+body,...other});
  const start=serial;
  await update(1,'1 only_mine');
  assert.equal(posts.get(serial).text,'#SKgramName'+uid+' 1 only_mine');
  assert.match(replies.at(-1),/Фон імені · @only_mine/);
  await update(2,'2 only_mine');
  assert.match(replies.at(-1),/Фон профілю · @only_mine/);
  assert.equal(posts.get(serial).text,'#SKgramName'+uid+' 2 only_mine');
  await update(3,'2 only_mine 5678');
  await update(4,'3 only_mine');
  await update(5,'2 only_mine\n#SKgramName123 reset');
  await update(6,'reset',{forward_origin:{}});
  await update(7,'reset',{chat:{type:'group',id:-99}});
  assert.equal(serial,start+2);
  await update(8,'reset');
  assert.match(replies.at(-1),/Фон скинуто/);
  await update(2,'2 only_mine');
  assert.equal(serial,start+3);
  assert.equal(posts.get(serial).text,'#SKgramName'+uid+' reset');
}
console.log('PASS profile styles (serverless + mobile)');

for (const file of ['message','../mobile/message']) {
  const run=handler(file),uid=file==='message'?8841:8842;
  const send=(message_id,caption,filename)=>run({message_id,from:{id:uid,language_code:'uk'},
    chat:{type:'private',id:uid},caption,document:{file_id:filename,file_name:filename,mime_type:'image/png',file_size:png.length}});
  await send(1,'/skgram_banner_v1','SKgram-banner.png');
  const first=serial;
  assert.equal(posts.get(first).caption,'#SKgramBanner'+uid);
  await send(2,'/skgram_publish_v1 cleanup','SKgram-card.png');
  assert.equal(posts.get(serial).caption,'#SKgramCard'+uid);
  assert.ok(posts.has(first));
  assert.match(replies.at(-1),/Не блокуйте/);
}
console.log('PASS banner + card (serverless + mobile)');
