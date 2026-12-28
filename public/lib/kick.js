// @ts-check

/** @typedef {import('./types').FeedEvent} FeedEvent */
/** @typedef {import('./types').Removal} Removal */

/**
 * @param {any} user
 * @returns {{ user: string, userId?: string } | null}
 */
function toUser(user) {
  if (user?.is_anonymous) return { user: 'Anónimo' };
  if (!user?.username || user.user_id == null) return null;
  return { user: user.username, userId: String(user.user_id) };
}

/**
 * Separa los `[emote:ID:NOMBRE]` del texto. No usa `emotes[].positions`: el texto ya trae id y nombre.
 * @param {string} content
 * @returns {import('./types').Part[]}
 */
function toParts(content) {
  return content
    .split(/(\[emote:\d+:[^\]]+\])/)
    .filter(Boolean)
    .map((text) => {
      const emote = /^\[emote:(\d+):([^\]]+)\]$/.exec(text);
      return emote ? { text: emote[2], image: `https://files.kick.com/emotes/${emote[1]}/fullsize` } : { text };
    });
}

/**
 * @param {string} type Kick-Event-Type
 * @param {any} body
 * @param {{ id: string, at: number }} meta `id` es Kick-Event-Message-Id y `at` va en milisegundos.
 * @returns {FeedEvent | Removal | null}
 */
export function fromKick(type, body, { id, at }) {
  /** @type {Pick<FeedEvent, 'id' | 'platform' | 'at'>} */
  const base = { id, platform: 'kick', at };

  switch (type) {
    case 'chat.message.sent': {
      const sender = toUser(body?.sender);
      if (!sender || !body.message_id || typeof body.content !== 'string') return null;
      const identity = body.sender.identity;
      const parent = toUser(body.replies_to?.sender);
      return {
        ...base,
        ...sender,
        id: body.message_id,
        kind: 'message',
        parts: toParts(body.content),
        color: identity?.username_color || undefined,
        badges: identity?.badges?.map((/** @type {any} */ badge) => ({
          id: badge.type,
          label: badge.count ? `${badge.text} (${badge.count})` : badge.text,
        })),
        reply: parent
          ? { user: parent.user, text: toParts(body.replies_to.content ?? '').map((part) => part.text).join('') }
          : undefined,
      };
    }
    case 'channel.followed': {
      const follower = toUser(body?.follower);
      return follower && { ...base, ...follower, kind: 'follow' };
    }
    case 'channel.subscription.new':
    case 'channel.subscription.renewal': {
      const subscriber = toUser(body?.subscriber);
      if (!subscriber || !body.duration) return null;
      return { ...base, ...subscriber, kind: 'sub', amount: body.duration };
    }
    case 'channel.subscription.gifts': {
      const gifter = toUser(body?.gifter);
      if (!gifter || !body.giftees?.length) return null;
      return { ...base, ...gifter, kind: 'subgift', amount: body.giftees.length };
    }
    case 'kicks.gifted': {
      const sender = toUser(body?.sender);
      const gift = body?.gift;
      if (!sender || !gift?.amount || !gift.name) return null;
      return { ...base, ...sender, kind: 'tip', amount: gift.amount, label: gift.name, parts: toParts(gift.message ?? '') };
    }
    case 'moderation.banned': {
      const userId = toUser(body?.banned_user)?.userId;
      // Sin userId, un Removal borraría todo el chat.
      return userId ? { platform: 'kick', kind: 'remove', userId } : null;
    }
    default:
      return null;
  }
}
