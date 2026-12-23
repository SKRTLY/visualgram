// BotFather > Serverless > Handlers > message. Use a dedicated bot.
// Grant only Post Messages in the channel. The channel creator sends /connect once.
import { api, cache } from 'sdk';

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
  if (await cache.incr('flood:' + uid, 1, {ttl: 60}) > 8) return;
  const target = {chat_id: channel, disable_notification: true};
  const reply = text => api.sendMessage({chat_id: uid, text});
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
  const reset = m.text === '/skgram_reset_v1';
  const doc = m.document;
  if (!reset && (m.caption !== '/skgram_publish_v1' || !doc ||
      doc.file_name !== fileName || doc.mime_type !== 'image/png' ||
      !(doc.file_size > 0 && doc.file_size <= 4194304))) return;
  try {
    if (!await cache.add('delivery:' + uid + ':' + m.message_id, true, {ttl: 600})) return;
    const member = await api.getChatMember({chat_id: channel, user_id: uid});
    if (member.status === 'kicked') return;
    if (reset) return await api.sendMessage({...target, text: tag + ' reset'});
    const bytes = await api.getFileContent(doc.file_id);
    if (!isCard(bytes)) return reply('Не вдалося прочитати фон. Збережи його в редакторі ще раз.');
    await api.sendDocument({...target, document: doc.file_id, caption: tag});
  } catch {
    await reply('Картку не опубліковано. Спробуй зберегти ще раз пізніше.');
  }
}
