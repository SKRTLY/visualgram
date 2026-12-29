// BotFather > Serverless > Handlers > message. Use a dedicated bot.
// Grant only Post Messages in the channel. The channel creator sends /connect once.
import { api, cache, kv, InputFile } from 'sdk';

const channel = '@skg1400632244_list';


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

const version = 'SKgram v27';
const code = e => e?.code || e?.error_code || 'SDK';

export default async function (m) {
  const uid = m.from?.id;
  if (!Number.isSafeInteger(uid) || uid <= 0 || m.from.is_bot ||
      m.chat?.type !== 'private' || m.chat.id !== uid ||
      m.sender_chat || m.via_bot || m.business_connection_id) return;
  const target = {chat_id: channel, disable_notification: true};
  const lang = (m.from.language_code || 'en').toLowerCase().split(/[-_]/)[0];
  const t = (uk, ru, en) => lang === 'uk' ? uk : lang === 'ru' ? ru : en;
  const reply = text => api.sendMessage({chat_id: uid, text});
  const command = (m.text || '').trim().split(/\s/)[0].split('@')[0].toLowerCase();
  if (command === '/ping') return reply(version + ' • OK');
  const help = t('Відкрийте редактор банера або картки у SKgram і натисніть «Зберегти». Фон і Telegram ID будуть публічними в ',
    'Откройте редактор баннера или карты в SKgram и нажмите «Сохранить». Фон и Telegram ID будут публичными в ',
    'Open the banner or card editor in SKgram and tap Save. The background and Telegram ID will be public in ') + channel;
  let stage = 'RATE';
  try {
    await processCard(m, uid, target, t, reply, command, help, value => { stage = value; });
  } catch (error) {
    console.warn(version, stage, code(error), error?.method || '');
    const wait = error?.parameters?.retry_after;
    await reply(version + ' • ' + stage + ' ' + code(error) + (wait ? ' • ' + wait + ' s' : '') +
      '\n' + t('Перевірте /status або зверніться до @skrtly.',
      'Проверьте /status или обратитесь к @skrtly.', 'Check /status or contact @skrtly.'));
  }
}

async function processCard(m, uid, target, t, reply, cmd, help, step) {
  const banner = m.caption === '/skgram_banner_v1' || (!m.document && cmd === '/skgram_banner_reset_v1');
  const fileName = banner ? 'SKgram-banner.png' : 'SKgram-card.png';
  const prompt = banner ? t('Банер оновлено. Чат можна видалити, бота не блокуйте.',
    'Баннер обновлён. Чат можно удалить, бота не блокируйте.',
    'Banner updated. You can delete this chat without blocking the bot.') : t('Картку оновлено. ', 'Карта обновлена. ', 'Card updated. ') + t('Будь ласка, видаліть чат із цим ботом, але не блокуйте його. Він потрібен для оновлення картки.',
    'Пожалуйста, удалите чат с этим ботом, но не блокируйте его. Он нужен для обновления карты.',
    'Please delete this chat, but do not block the bot. You need it to update your card.');
  const busy = t('Спробуйте зберегти ще раз за хвилину.', 'Повторите сохранение через минуту.', 'Try saving again in a minute.');
  if (cmd === '/status' || cmd === '/start' || cmd === '/connect') {
    step('BOT');
    const me = await api.getMe();
    step('CHANNEL');
    const rights = await api.getChatMember({chat_id: channel, user_id: me.id});
    if (!rights.can_post_messages) return reply(version + ' • POST_OFF • ' + channel);
    if (cmd !== '/connect') return reply(version + ' • @' + me.username + ' • ' + channel + ' • POST_OK\n' + help);
    step('OWNER');
    const owner = await api.getChatMember({chat_id:channel,user_id:uid});
    if (owner.status !== 'creator') return reply('OWNER_ONLY');
    step('CONNECT');
    await api.sendMessage({...target, text: '#SKgramRelayV1 @' + me.username + ' ' + me.id});
    return reply('Канал підключено. Залиш службовий допис у каналі.');
  }
  const count = await cache.incr('flood:' + uid, 1, {ttl: 60});
  if (count > 8) return count === 9 ? reply(busy) : undefined;
  if (m.forward_origin) return reply('FORWARDED • ' + help);
  const clean = cmd === '/clean' && /^\/clean(?:@[a-zA-Z0-9_]+)?$/i.test((m.text || '').trim());
  if (clean || cmd === '/skgram_order_v1' || cmd === '/skgram_order_v2') {
    const data = (m.text || '').split(' ')[1] || '';
    if (!Number.isSafeInteger(m.message_id) || m.message_id <= 0 || (!clean && (m.text !== cmd + ' ' + data || data.length < 16 || data.length > 3840 ||
        data.length % 8 !== 0 || /[^A-Za-z0-9_-]/.test(data))))
      return reply('ORDER_FORMAT');
    const key = 'order:v2:' + uid;
    const lock = 'lock:' + key;
    step('ORDER_LOCK');
    if (!await cache.add(lock, m.message_id, {ttl: 30})) return reply(busy);
    try {
      step('ORDER_STATE');
      const previous = await kv.get(key, {consistent: true});
      if (previous && previous.request >= m.message_id) return;
      if (!clean && !await cache.add('rate:' + key, true, {ttl: 10})) return reply(busy);
      if (clean) {
        step('ORDER_CLEAN');
        // Versioned reset. Old v23 clients also render this as native order.
        await kv.set(key, {request:m.message_id, data:'0000000000000000'});
        return await reply(t('Порядок подарунків скинуто. SKgram покаже їх у порядку Telegram.',
          'Порядок подарков сброшен. SKgram покажет их в порядке Telegram.',
          'Gift order reset. SKgram will use the Telegram order.'));
      }
      step('ORDER_SAVE');
      await kv.set(key, {request:m.message_id, data});
      step('ORDER_REPLY');
      return await reply(t('Порядок подарунків оновлено у SKgram.',
        'Порядок подарков обновлён в SKgram.', 'Gift order updated in SKgram.'));
    } finally {
      try { if (await cache.get(lock) === m.message_id) await cache.delete(lock); }
      catch { console.warn('Order unlock failed'); }
    }
  }
  const tag = (banner ? '#SKgramBanner' : '#SKgramCard') + uid;
  const doc = m.document;
  const command = (doc ? m.caption || '' : m.text || '').trim().replace(/\s+/g,' ');
  const reset = banner ? !doc && command === '/skgram_banner_reset_v1' : !doc && /^\/skgram_reset_v1(?: cleanup)?$/.test(command);
  const cleanup = command.endsWith(' cleanup');
  if (!reset && (!doc || (banner ? command !== '/skgram_banner_v1' : !/^\/skgram_publish_v1(?: cleanup)?$/.test(command))))
    return reply((doc ? 'CAPTION' : 'DOCUMENT') + ' • ' + help);
  if (doc && (!doc.file_id || doc.file_size > 4194304)) return reply('FILE • PNG 1008×615 • max 4 MiB');
  const failed = t('Не вдалося підтвердити публікацію.', 'Не удалось подтвердить публикацию.', 'Could not confirm publication.');
  step('LOCK');
  // Keys are derived only from the verified private sender. Never trust a caption as a post ID.
  const stateKey = (banner ? 'banner:v1:' : 'card:v15:') + uid;
  const lock = 'lock:' + stateKey;
  const delivery = 'delivery:' + uid + ':' + m.message_id;
  if (!await cache.add(lock, m.message_id, {ttl: 90})) return reply(busy);
  try {
    step("STATE");
    const old = await kv.get(stateKey, {consistent: true});
    if (old && old.request === m.message_id) {
      if (!old.notified) {
        await reply(prompt);
        await kv.set(stateKey, {...old, notified:true});
      }
      return;
    }
    if (old && old.request > m.message_id) return reply('STALE • ' + busy);
    if (!await cache.add(delivery, true, {ttl: 600})) return;
    step('MEMBER');
    try {
      const member = await api.getChatMember({chat_id: channel, user_id: uid});
      if (member.status === 'kicked') return reply('RESTRICTED • ' + failed);
    } catch (e) {
      if (!/USER_NOT_PARTICIPANT|user is not a member/i.test(e.description || '')) throw e;
    }
    let file;
    if (!reset) {
      step('DOWNLOAD');
      const bytes = await api.getFileContent(doc.file_id);
      if (!isCard(bytes)) return reply('PNG • 1008×615 • ' + help);
      // SKgram readers require the exact filename and MIME in the channel.
      file = () => doc.file_name === fileName && doc.mime_type === 'image/png'
        ? doc.file_id : new InputFile(bytes, fileName, {type:'image/png'});
    }
    step('POST');
    const now = Math.floor(Date.now()/1000);
    let post;
    // A channel post older than the deletion window can still have its media replaced.
    if (!reset && old && !old.reset && old.id > 0 && now-old.date >= 47*3600) {
      try {
        post = await api.editMessageMedia({chat_id:channel, message_id:old.id,
          media:{type:'document',media:file(),caption:tag}});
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
      : await api.sendDocument({...target, document: file(), caption: tag});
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
      console.warn('Card reply failed',code(error) || error.type);
      if (!error.parameters?.retry_after && code(error)!==403) {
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
  } finally {
    try { if (await cache.get(lock) === m.message_id) await cache.delete(lock); }
    catch { console.warn('Lock will expire'); }
  }
}
