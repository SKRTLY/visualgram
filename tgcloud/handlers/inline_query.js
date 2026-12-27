// BotFather > Serverless > Handlers > inline_query. Enable /setinline.
import { api, kv } from 'sdk';

export default async function (q) {
  if (!q?.id || !q.from?.id || q.from.is_bot) return;
  const match = /^skorder2 ([1-9][0-9]{0,15})$/.exec(q.query || '');
  const results = [];
  if (match && !q.offset && Number.isSafeInteger(Number(match[1]))) {
    const owner = match[1];
    const entry = await kv.get('order:v2:' + owner, {consistent:true});
    if (entry && Number.isSafeInteger(entry.request) && entry.request > 0 &&
        typeof entry.data === 'string' && entry.data.length >= 16 &&
        entry.data.length <= 3840 && entry.data.length % 8 === 0 &&
        !/[^A-Za-z0-9_-]/.test(entry.data)) {
      results.push({type:'article', id:'order-' + owner + '-' + entry.request,
        title:'SKgram · Gift order',
        input_message_content:{message_text:'skorder2 ' + owner + ' ' + entry.request + ' ' + entry.data}});
    }
  }
  return api.answerInlineQuery({inline_query_id:q.id, results, cache_time:0, is_personal:true});
}
