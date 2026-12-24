// BotFather > Serverless > Handlers > message. Use a dedicated bot.
// Grant only Post Messages in the channel. The channel creator sends /connect once.
import { api, cache, kv } from 'sdk';

const channel = '@skg1400632244_list';
const fileName = 'SKgram-card.png';

function isCard(bytes) {
  if (bytes.length < 57 || bytes.length > 4194304) return false;
  const signature = [137,80,78,71,13,10,26,10];
  if (!signature.every((v, i) => bytes[i] === v)) return false;
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let image = false;
  for (let p = 8, n = 0; p + 12 <= bytes.length && n < 2048; n++) {
    const size = data.getUint32(p);
    const end = p + 12 + size;
    if (end > bytes.length) return false;
    const chunk = String.fromCharCode(...bytes.subarray(p + 4, p + 8));
    if (n === 0) {
      if (chunk !== 'IHDR' || size !== 13 || data.getUint32(p+8) !== 1008 ||
          data.getUint32(p+12) !== 615 || bytes[p+16] !== 8 ||
          ![2,6].includes(bytes[p+17]) || bytes[p+18] || bytes[p+19] || bytes[p+20]) return false;
    } else if (chunk === 'IDAT') {
      if (size) image = true;
    } else if (chunk === 'IEND') {
      return image && !size && end === bytes.length;
    } else if (!['sRGB','gAMA','cHRM','pHYs','sBIT'].includes(chunk)) return false;
    p = end;
  }
  return false;
}

export default async function (m) {
  const uid = m.from?.id;
  if (!Number.isSafeInteger(uid) || uid <= 0 || m.from.is_bot ||
      m.chat?.type !== 'private' || m.chat.id !== uid || m.forward_origin ||
      m.sender_chat || m.via_bot || m.business_connection_id) return;
  const target = {chat_id: channel, disable_notification: true};
  const lang = (m.from.language_code || 'en').toLowerCase().split(/[-_]/)[0];
  const t = (uk, ru, en) => lang === 'uk' ? uk : lang === 'ru' ? ru : en;
  const reply = text => api.sendMessage({chat_id: uid, text});
  const prompt = t('Будь ласка, видаліть чат із цим ботом, але не блокуйте його. Він потрібен для оновлення картки.',
    'Пожалуйста, удалите чат с этим ботом, но не блокируйте его. Он нужен для обновления карты.',
    'Please delete this chat, but do not block the bot. You need it to update your card.');
  const busy = t('Спробуйте зберегти ще раз за хвилину.', 'Повторите сохранение через минуту.', 'Try saving again in a minute.');
  const count = await cache.incr('flood:' + uid, 1, {ttl: 60});
  if (count > 8) return count === 9 ? reply(busy) : undefined;
  if (m.text === '/start' || m.text === '/status') {
    try {
      const me = await api.getMe({});
      const rights = await api.getChatMember({chat_id: channel, user_id: me.id});
      if (rights.can_post_messages) return reply('SKgram v15 • ' + channel + ' ✓');
    } catch {}
    return reply(t('Перевірте права бота на публікацію.', 'Проверьте права бота на публикацию.', 'Check bot posting rights.'));
  }
  if (m.text === '/connect') {
    const owner = await api.getChatMember({chat_id: channel, user_id: uid});
    if (owner.status !== 'creator') return;
    const me = await api.getMe({});
    const rights = await api.getChatMember({chat_id: channel, user_id: me.id});
    if (!rights.can_post_messages) return reply('Боту потрібне право публікації в каналі.');
    await api.sendMessage({...target, text: '#SKgramRelayV1 @' + me.username + ' ' + me.id});
    return reply('Канал підключено. Залиш службовий допис у каналі.');
  }
  // Never accept a client-supplied destination, user ID or public caption.
  const tag = '#SKgramCard' + uid;
  const doc = m.document;
  const command = doc ? m.caption : m.text;
  const cleanup = command === '/skgram_reset_v1 cleanup' || command === '/skgram_publish_v1 cleanup';
  const reset = !doc && (command === '/skgram_reset_v1' || command === '/skgram_reset_v1 cleanup');
  if (!reset && (!doc || !['/skgram_publish_v1', '/skgram_publish_v1 cleanup'].includes(command) ||
      doc.file_name !== fileName || doc.mime_type !== 'image/png' ||
      !(doc.file_size > 0 && doc.file_size <= 4194304))) return;
  const failed = t('Не вдалося підтвердити публікацію. Спробуйте пізніше.',
    'Не удалось подтвердить публикацию. Попробуйте позже.', 'Could not confirm publication. Try again later.');
  // Keys are derived only from the verified private sender. Never trust a caption as a post ID.
  const stateKey = 'card:v15:' + uid;
  const lock = 'lock:' + stateKey;
  const delivery = 'delivery:' + uid + ':' + m.message_id;
  if (!await cache.add(lock, m.message_id, {ttl: 90})) return reply(busy);
  try {
    const old = await kv.get(stateKey, {consistent: true});
    if (old && old.request === m.message_id) {
      if (!old.notified) {
        await reply(prompt);
        await kv.set(stateKey, {...old, notified:true});
      }
      return;
    }
    if (old && old.request > m.message_id) return;
    if (!await cache.add(delivery, true, {ttl: 600})) return;
    const member = await api.getChatMember({chat_id: channel, user_id: uid});
    if (member.status === 'kicked') return reply(failed);
    if (!reset) {
      const bytes = await api.getFileContent(doc.file_id);
      if (!isCard(bytes)) return reply(t('Невірний формат фону.', 'Неверный формат фона.', 'Invalid background format.'));
    }
    const now = Math.floor(Date.now()/1000);
    let post;
    // A channel post older than the deletion window can still have its media replaced.
    if (!reset && old && !old.reset && old.id > 0 && now-old.date >= 47*3600) {
      try {
        post = await api.editMessageMedia({chat_id:channel, message_id:old.id,
          media:{type:'document',media:doc.file_id,caption:tag}});
      } catch (error) {
        if (/message is not modified/i.test(error.description || error.message || '')) {
          post = {message_id:old.id,date:old.date};
        } else if (!/not found|can.t be edited|message_id_invalid/i.test(error.description || error.message || '')) {
          throw error;
        }
      }
    }
    if (!post) post = reset
      ? await api.sendMessage({...target, text: tag + ' reset'})
      : await api.sendDocument({...target, document: doc.file_id, caption: tag});
    if (!Number.isSafeInteger(post.message_id) || post.message_id<=0) return reply(failed);
    const previous = old ? [...(old.pending || []), {id:old.id,date:old.date}] : [];
    const state = {id:post.message_id,date:post.date || now,reset,request:m.message_id,
      notified:false,pending:previous.filter(x=>x.id>0 && x.id!==post.message_id && now-x.date<172800).slice(-4)};
    let stored=false;
    try { await kv.set(stateKey,state); stored=true; } catch { console.warn('Card state write failed'); }
    // A successful upload must not be reported as failed because a separate DM or deletion failed.
    try {
      await reply(prompt);
      state.notified=true;
    } catch (error) {
      console.warn('Card reply failed',error.error_code || error.type);
      if (!error.parameters?.retry_after && error.error_code!==403) {
        try { await reply(prompt); state.notified=true; } catch { console.warn('Card reply retry failed'); }
      }
    }
    if (cleanup && state.notified) {
      try { await api.deleteMessage({chat_id:uid,message_id:m.message_id}); } catch {}
    }
    if (stored) {
      const pending=[];
      for (const item of state.pending) {
        try { await api.deleteMessage({chat_id:channel,message_id:item.id}); }
        catch { pending.push(item); console.warn('Previous card deletion failed'); }
      }
      state.pending=pending;
      try { await kv.set(stateKey,state); } catch { console.warn('Card state update failed'); }
    }
  } catch (error) {
    console.warn('Card publish failed',error.error_code || error.type);
    return reply(failed);
  } finally {
    if (await cache.get(lock) === m.message_id) await cache.delete(lock);
  }
}
