/** Texto de un mensaje, en orden. Si trae `image` es un emote y `text` es su nombre. */
export type Part = { text: string; image?: string };

/** Formato común a las tres plataformas. Los docks solo conocen esto. */
export type FeedEvent = {
  /** Id de la plataforma: descarta repetidos y, en mensajes, permite moderar. */
  id: string;
  platform: 'twitch' | 'kick' | 'tiktok';
  /** tip = bits o Kicks; gift, chest y join = TikTok; redeem = puntos de canal. */
  kind: 'message' | 'tip' | 'gift' | 'chest' | 'join' | 'share' | 'follow' | 'sub' | 'subgift' | 'raid' | 'redeem';
  user: string;
  userId?: string;
  /** Milisegundos desde 1970. */
  at: number;
  parts?: Part[];
  color?: string;
  badges?: { id: string; label: string; image?: string }[];
  reply?: { user: string; text: string };
  /** Mensaje destacado con puntos de canal. */
  highlight?: boolean;
  /** Bits, Kicks, monedas, puntos, subs regaladas, meses o espectadores de la raid, según `kind`. */
  amount?: number;
  /** Nombre del regalo, de la recompensa o del nivel de sub. */
  label?: string;
  /** Personas que pueden abrir el cofre. */
  people?: number;
};

/** Quita líneas ya mostradas: un mensaje, todos los de un usuario, o todo el chat si no trae ninguno. */
export type Removal = { platform: FeedEvent['platform']; kind: 'remove'; messageId?: string; userId?: string };
