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

const version = 'SKgram v30';
const code = e => e?.code || e?.error_code || 'SDK';

export default async function (m) {
  const uid = m.from?.id;
  if (!Number.isSafeInteger(uid) || uid <= 0 || m.from.is_bot ||
      !Number.isSafeInteger(m.message_id) || m.message_id <= 0 ||
      m.chat?.type !== 'private' || m.chat.id !== uid ||
      m.sender_chat || m.via_bot || m.business_connection_id) return;
  const target = {chat_id: channel, disable_notification: true};
  const lang = (m.from.language_code || 'en').toLowerCase().split(/[-_]/)[0];
  const t = (uk, ru, en) => lang === 'uk' ? uk : lang === 'ru' ? ru : en;
  const reply = text => api.sendMessage({chat_id: uid, text});
  const tip = t('Чат можна видалити. Не блокуйте бота, щоб зберігати наступні зміни.',
    'Чат можно удалить. Не блокируйте бота, чтобы сохранять следующие изменения.',
    'You can delete this chat. Keep the bot unblocked to save future changes.');
  const help = t('Змінюйте оформлення у SKgram. Імена NFT, банери, фони карток, галочки, порядок подарунків та ID публікуються в ',
    'Меняйте оформление в SKgram. Имена NFT, баннеры, фоны карт, галочки, порядок подарков и ID публикуются в ',
    'Edit in SKgram. NFT usernames, banners, card backgrounds, badges, gift order and IDs are public in ') + channel +
    '\n\n/c — ' + t('скинути порядок подарунків','сбросить порядок подарков','reset gift order') +
    '\n/status — ' + t('перевірити підключення','проверить подключение','check connection') + '\n\n' + tip;
  const raw = (m.document ? m.caption || '' : m.text || '').trim()
    .replace(/^(\/\w+)@Skgramwallet_bot(?=\s|$)/i, '$1');
  const cmd = raw.split(/\s/)[0].toLowerCase();
  const busy = t('Повторіть спробу за хвилину.', 'Попробуйте через минуту.', 'Try again in a minute.');
  const failed = t('Не вдалося підтвердити публікацію.', 'Не удалось подтвердить публикацию.', 'Could not confirm publication.');
  let published = false;
  try {
    if (m.forward_origin) return reply(help);
    const count = await cache.incr('flood:' + uid, 1, {ttl:60});
    if (count > 12) return count === 13 ? reply(busy) : undefined;
    if (cmd === '/start' || cmd === '/help') return reply(help);
    if (cmd === '/ping') return reply(version + ' • OK');
    if (cmd === '/status' || cmd === '/connect') {
      const me = await api.getMe();
      const rights = await api.getChatMember({chat_id:channel,user_id:me.id});
      if (!rights.can_post_messages) return reply(version + ' • POST_OFF • ' + channel);
      if (cmd === '/status') return reply(version + ' • @' + me.username + ' • POST_OK\n' + channel);
      const owner = await api.getChatMember({chat_id:channel,user_id:uid});
      if (owner.status !== 'creator') return reply(help);
      await api.sendMessage({...target,text:'#SKgramRelayV1 @' + me.username + ' ' + me.id});
      return reply(t('Канал підключено.','Канал подключён.','Channel connected.'));
    }
    const doc = m.document;
    const banner = doc ? raw === '/skgram_banner_v1' : raw === '/skgram_banner_reset_v1';
    const card = doc ? /^\/skgram_publish_v1(?: cleanup)?$/.test(raw) : /^\/skgram_reset_v1(?: cleanup)?$/.test(raw);
    const clean = !doc && /^\/c$/i.test(raw);
    const order = !doc && (clean || /^\/skgram_order_v[12] /.test(raw));
    const badges = !doc && cmd === '/skgram_badges_v1';
    const style = !doc && /^\/skgram_name_v1 (reset|[12] [a-z0-9_]{1,32})$/.exec(raw);
    if (!style && !banner && !card && !order && !badges) return reply(help);
    const key = badges ? 'badges:v1' : (style ? 'name:v1:' : order ? 'order:v2:' : banner ? 'banner:v1:' : 'card:v15:') + uid;
    const lock = 'lock:' + key;
    if (!await cache.add(lock,m.message_id,{ttl:90})) return reply(busy);
    try {
      let member;
      try { member = await api.getChatMember({chat_id:channel,user_id:uid}); }
      catch (e) {
        if (badges || !/USER_NOT_PARTICIPANT|user is not a member/i.test(e.description || '')) throw e;
      }
      if (member?.status === 'kicked' || (badges && member?.status !== 'creator')) return reply(help);
      const old = await kv.get(key,{consistent:true});
      if (old && old.request > m.message_id) return;
      let text, data, prompt, file;
      if (style) {
        text = '#SKgramName' + uid + ' ' + style[1];
        prompt = style[1]==='reset'?t('Фон скинуто','Фон сброшен','Background reset'):
(style[1][0]==='2'?t('Фон профілю','Фон профиля','Profile background'):t('Фон імені','Фон имени','Username background'))+' · @'+style[1].slice(2);
      } else if (order) {
        data = clean ? '0000000000000000' : raw.slice(cmd.length+1);
        if (data.length<16 || data.length>3840 || data.length%8 || /[^A-Za-z0-9_-]/.test(data)) return reply(help);
        text = '#SKgramOrder' + uid + ' ' + m.message_id + ' ' + data;
        prompt = clean ? t('Порядок подарунків скинуто.','Порядок подарков сброшен.','Gift order reset.')
                       : t('Порядок подарунків збережено.','Порядок подарков сохранён.','Gift order saved.');
      } else if (badges) {
        const lines = raw.split('\n');
        if (lines.shift() !== '/skgram_badges_v1' || lines[0] !== '# SKgram badges' || raw.length>4050) return reply(help);
        const ids = new Set();
        for (const line of lines.slice(1)) {
          const row = /^([1-9]\d{3,14}) ([1-9]\d?)(?: (.{1,300}))?$/.exec(line);
          if (!row || Number(row[2])>53 || ids.has(row[1])) return reply(help);
          ids.add(row[1]);
        }
        text = lines.join('\n');
        prompt = t('Галочки оновлено.','Галочки обновлены.','Badges updated.');
      } else {
        const tag = (banner ? '#SKgramBanner' : '#SKgramCard') + uid;
        text = tag + (doc ? '' : ' reset');
        prompt = banner ? t('Банер оновлено.','Баннер обновлён.','Banner updated.')
                        : t('Фон картки оновлено.','Фон карты обновлён.','Card background updated.');
        if (doc && old?.request !== m.message_id) {
          if (!doc.file_id || doc.file_size>4194304) return reply('PNG • 1008×615 • max 4 MiB');
          const bytes = await api.getFileContent(doc.file_id);
          if (!isCard(bytes)) return reply('PNG • 1008×615 • max 4 MiB');
          const name = banner ? 'SKgram-banner.png' : 'SKgram-card.png';
          file = () => doc.file_name === name && doc.mime_type === 'image/png'
            ? doc.file_id : new InputFile(bytes,name,{type:'image/png'});
        }
      }
      let state = old;
      if (!old || old.request !== m.message_id) {
        const now = Math.floor(Date.now()/1000);
        let post;
        if (old?.id>0 && (badges || (file && !old.reset && now-old.date>=47*3600))) {
          const ref = {chat_id:channel,message_id:old.id};
          try {
            post = badges ? await api.editMessageText({...ref,text,link_preview_options:{is_disabled:true}})
              : await api.editMessageMedia({...ref,media:{type:'document',media:file(),caption:text}});
          } catch (e) {
            const why = e.description || e.message || '';
            if (/message is not modified/i.test(why)) post = {message_id:old.id,date:old.date};
            else if (!/not found|can.t be edited|message_id_invalid/i.test(why)) throw e;
          }
        }
        if (!post) post = file ? await api.sendDocument({...target,document:file(),caption:text})
          : await api.sendMessage({...target,text,link_preview_options:{is_disabled:true}});
        if (!Number.isSafeInteger(post?.message_id) || post.message_id<=0) return reply(failed);
        published = true;
        state = {id:post.message_id,date:post.date||now,request:m.message_id,notified:false,reset:style ? style[1]==="reset" : clean||(!doc&&!badges&&!order)};
        if (order) state.data=data;
        await kv.set(key,state);
        if (old?.id>0 && old.id!==state.id && now-old.date<172800) {
          try { await api.deleteMessage({chat_id:channel,message_id:old.id}); } catch {}
        }
      }
      if (!state.notified) {
        await reply('✅ ' + prompt + '\n\n' + tip);
        try { await kv.set(key,{...state,notified:true}); } catch {}
      }
      if (card && raw.endsWith(' cleanup')) {
        try { await api.deleteMessage({chat_id:uid,message_id:m.message_id}); } catch {}
      }
    } finally {
      try { if (await cache.get(lock)===m.message_id) await cache.delete(lock); } catch {}
    }
  } catch (e) {
    console.warn(version,code(e),e.method || '');
    if (!published) await reply(failed + ' /status');
  }
}
