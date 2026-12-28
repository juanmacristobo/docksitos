// @ts-check
// Payloads: https://dev.twitch.tv/docs/eventsub/reference/

/** @type {Record<string, string>} */
const tiers = { 1000: 'Nivel 1', 2000: 'Nivel 2', 3000: 'Nivel 3' };

/** Los demás usan su set_id hasta que se resuelvan con la API. @type {Record<string, string>} */
const badgeLabels = {
  broadcaster: 'Streamer',
  moderator: 'Moderador',
  vip: 'VIP',
  subscriber: 'Suscriptor',
  founder: 'Fundador',
  'sub-gifter': 'Regaló subs',
};

/** @type {Record<string, string>} */
const automaticRewards = {
  single_message_bypass_sub_mode: 'Enviar un mensaje en modo solo suscriptores',
  send_highlighted_message: 'Destacar mi mensaje',
  random_sub_emote_unlock: 'Desbloquear un emote de sub al azar',
  chosen_sub_emote_unlock: 'Elegir un emote de sub para desbloquear',
  chosen_modified_sub_emote_unlock: 'Modificar un emote de sub',
};

/** @param {any} emote */
function emoteUrl({ id, format }) {
  // Los canjes automáticos no traen `format`; la versión estática existe siempre.
  const kind = format?.includes('animated') ? 'animated' : 'static';
  return `https://static-cdn.jtvnw.net/emoticons/v2/${id}/${kind}/dark/2.0`;
}

/** @param {any} message @returns {import('./types').Part[] | undefined} */
function toParts(message) {
  if (!message?.fragments?.length) return undefined;
  return message.fragments.map((/** @type {any} */ { text, emote }) => (emote ? { text, image: emoteUrl(emote) } : { text }));
}

/**
 * @param {string} type Tipo de suscripción de EventSub.
 * @param {any} event `payload.event` de la notificación.
 * @param {{ id: string, at: number }} meta `message_id` de la notificación y hora en milisegundos.
 * @returns {import('./types').FeedEvent | import('./types').Removal | null}
 */
export function fromTwitch(type, event, { id, at }) {
  if (!event) return null;

  // Sin su id, un borrado parcial se leería como "vaciar todo el chat".
  switch (type) {
    case 'channel.chat.message_delete':
      return event.message_id ? { platform: 'twitch', kind: 'remove', messageId: event.message_id } : null;
    case 'channel.chat.clear_user_messages':
      return event.target_user_id ? { platform: 'twitch', kind: 'remove', userId: event.target_user_id } : null;
    case 'channel.chat.clear':
      return { platform: 'twitch', kind: 'remove' };
  }

  const user = event.chatter_is_anonymous ? 'Anónimo' : (event.chatter_user_name ?? event.user_name);
  if (!user) return null;

  /** @type {Omit<import('./types').FeedEvent, 'kind'>} */
  const common = {
    // En el chat, el id del mensaje: es el que piden la moderación y los borrados.
    id: event.message_id ?? id,
    platform: 'twitch',
    user,
    userId: event.chatter_user_id ?? event.user_id ?? undefined,
    at,
    parts: toParts(event.message),
    color: event.color || undefined,
    badges: event.badges?.map((/** @type {any} */ badge) => ({
      id: `${badge.set_id}/${badge.id}`,
      label: badgeLabels[badge.set_id] ?? badge.set_id,
    })),
  };

  switch (type) {
    case 'channel.chat.message': {
      if (!event.message_id || !common.parts) return null;
      const reply = event.reply && { user: event.reply.parent_user_name, text: event.reply.parent_message_body };
      const highlight = event.message_type === 'channel_points_highlighted' || undefined;
      const message = { ...common, reply: reply ?? undefined, highlight };
      return event.cheer?.bits ? { ...message, kind: 'tip', amount: event.cheer.bits } : { ...message, kind: 'message' };
    }
    case 'channel.chat.notification':
      return fromNotice(event, common);
    case 'channel.bits.use':
      return event.bits ? { ...common, kind: 'tip', amount: event.bits, label: event.custom_power_up?.title } : null;
    case 'channel.follow':
      return { ...common, kind: 'follow' };
    case 'channel.channel_points_custom_reward_redemption.add':
      return event.reward ? {
        ...common,
        kind: 'redeem',
        label: event.reward.title,
        amount: event.reward.cost,
        parts: event.user_input ? [{ text: event.user_input }] : undefined,
      } : null;
    case 'channel.channel_points_automatic_reward_redemption.add':
      return event.reward ? {
        ...common,
        kind: 'redeem',
        label: automaticRewards[event.reward.type] ?? event.reward.type,
        amount: event.reward.channel_points,
        highlight: event.reward.type === 'send_highlighted_message' || undefined,
      } : null;
  }
  return null;
}

/**
 * Los `shared_chat_*` ocurren en el canal de otro streamer, por eso se descartan.
 * @param {any} event
 * @param {Omit<import('./types').FeedEvent, 'kind'>} common
 * @returns {import('./types').FeedEvent | null}
 */
function fromNotice(event, common) {
  const notice = event[event.notice_type];
  if (!notice) return null;
  const label = notice.is_prime ? 'Prime' : tiers[notice.sub_tier];

  switch (event.notice_type) {
    case 'sub':
    case 'gift_paid_upgrade':
    case 'prime_paid_upgrade':
      return { ...common, kind: 'sub', label };
    case 'resub':
      return { ...common, kind: 'sub', label, amount: notice.cumulative_months };
    case 'sub_gift':
      // Un regalo masivo ya llega completo en community_sub_gift.
      return notice.community_gift_id ? null : { ...common, kind: 'subgift', label, amount: 1 };
    case 'community_sub_gift':
      return { ...common, kind: 'subgift', label, amount: notice.total };
    case 'raid':
      return { ...common, kind: 'raid', amount: notice.viewer_count };
  }
  return null;
}
