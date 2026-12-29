// @ts-check
// Mensajes Webcast de TikTok tal como los entrega Euler Stream: https://www.eulerstream.com/docs/api/websockets

/** `placeInComment` es la posición del texto donde va cada emote. @param {any} data @returns {import('./types').Part[]} */
function toParts({ comment, emotes }) {
  const text = comment ?? '';
  const sorted = [...(emotes ?? [])].sort((a, b) => a.placeInComment - b.placeInComment);
  const parts = [];
  let from = 0;
  for (const { placeInComment, emote } of sorted) {
    if (placeInComment > from) parts.push({ text: text.slice(from, placeInComment) });
    from = Math.max(from, placeInComment);
    parts.push({ text: 'emote', image: emote?.image?.imageUrl });
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}

const FAN_CLUB = 10;
const JOINED = 1;

/** El corazón del club de fans. TikTok lo manda gris cuando la membresía se venció, y no lo manda a quien no es miembro. @param {any[] | undefined} badges */
function clubBadge(badges) {
  const badge = badges?.find((one) => one?.badgeScene === FAN_CLUB);
  const image = badge?.combine?.icon?.url?.[0];
  if (!image) return undefined;
  const status = image.includes('_grey_') ? 'Miembro vencido' : 'Miembro del club';
  const level = badge.logExtra?.level;
  return [{ id: 'club', label: level ? `${status}, nivel ${level}` : status, image }];
}

/**
 * @param {string} type Tipo de mensaje Webcast.
 * @param {any} data
 * @param {number} [at] Hora de llegada: el `createTime` de TikTok puede venir con horas de diferencia.
 * @returns {import('./types').FeedEvent | null}
 */
export function fromTikTok(type, data, at = Date.now()) {
  const id = data?.common?.msgId;
  if (!id) return null;

  if (type === 'WebcastEnvelopeMessage') {
    const chest = data.envelopeInfo;
    // `display: 2` avisa que el cofre se retiró: llega sin autor ni monedas.
    if (data.display === 2 || !chest?.envelopeId || !chest.diamondCount) return null;
    return {
      id: `chest/${chest.envelopeId}`,
      platform: 'tiktok',
      kind: 'chest',
      user: chest.sendUserName || 'Alguien',
      userId: chest.sendUserId || undefined,
      at,
      amount: chest.diamondCount,
      people: chest.peopleCount || undefined,
    };
  }

  const user = data.user?.nickname || data.user?.uniqueId;
  if (!user) return null;
  /** @type {Omit<import('./types').FeedEvent, 'kind'>} */
  const common = { id, platform: 'tiktok', user, userId: data.user.userId, at, badges: clubBadge(data.user.badges) };

  switch (type) {
    case 'WebcastChatMessage': {
      const parts = toParts(data);
      return parts.length ? { ...common, kind: 'message', parts } : null;
    }
    case 'WebcastSocialMessage': {
      const action = data.common.displayText?.displayType ?? '';
      if (action.includes('follow')) return { ...common, kind: 'follow' };
      return action.includes('share') ? { ...common, kind: 'share' } : null;
    }
    case 'WebcastMemberMessage':
      return data.action === JOINED ? { ...common, kind: 'join' } : null;
    case 'WebcastGiftMessage': {
      const gift = data.giftDetails;
      if (!gift) return null;
      const times = data.repeatCount || 1;
      return {
        ...common,
        // Cada repetición de una racha llega con el total acumulado: el mismo id actualiza su línea.
        id: gift.combo && data.groupId ? `gift/${data.user.userId}/${data.giftId}/${data.groupId}` : id,
        kind: 'gift',
        label: `${gift.giftName || 'un regalo'}${times > 1 ? ` ×${times}` : ''}`,
        amount: gift.diamondCount ? gift.diamondCount * times : undefined,
      };
    }
  }
  return null;
}
