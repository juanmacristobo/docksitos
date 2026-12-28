// Kick no documenta cada cuánto reintenta ni si renueva la fecha, solo que da de baja un evento tras fallar "más de un día": un margen menor podría perder reintentos.
const MAX_SKEW_MS = 24 * 60 * 60 * 1000;

const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

/** Una clave pública mal formada sí lanza: es un fallo nuestro, no una firma falsa. */
export async function verifyKickSignature(
  headers: Headers,
  rawBody: string,
  publicKeyPem: string,
  now = Date.now(),
): Promise<boolean> {
  const messageId = headers.get('kick-event-message-id');
  const timestamp = headers.get('kick-event-message-timestamp');
  const signature = headers.get('kick-event-signature');
  if (!messageId || !timestamp || !signature) return false;
  // Negado para que una fecha inválida (NaN) también se rechace.
  if (!(Math.abs(now - Date.parse(timestamp)) <= MAX_SKEW_MS)) return false;

  let signatureBytes;
  try {
    signatureBytes = fromBase64(signature);
  } catch {
    return false;
  }

  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const spki = fromBase64(publicKeyPem.replace(/-----[^-]+-----/g, ''));
  const key = await crypto.subtle.importKey('spki', spki, algorithm, false, ['verify']);
  const signed = new TextEncoder().encode(`${messageId}.${timestamp}.${rawBody}`);
  return crypto.subtle.verify(algorithm.name, key, signatureBytes, signed);
}
