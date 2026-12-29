# Spec: docksitos — V1

Docks unificados de chat y actividad para OBS.

Estado: **aprobada** · 2026-12-28

## Objetivo

Reemplazar los docks web de OBS por dos docks propios y livianos, alojados gratis, que sirvan primero para un canal propio y después para colegas.

**Hoy** (OBS 32.2.2, navegador interno Chromium 127):

| Dock actual | Fuente | Posición | Pasa a ser |
|---|---|---|---|
| activity feed twitch | Twitch | Columna izquierda, sobre Aitum Multistream | **Dock Actividad** |
| activity feed kick twitch | StreamElements | Flotante, cerrado | Se elimina |
| chat tiktok | TikTok LiveCenter | Derecha | **Dock Chat** |
| chat kick twitch | Botrix | Derecha, junto al anterior | **Dock Chat** |

### Dock Actividad (Twitch + Kick)

Una sola lista, lo más nuevo arriba, con ícono de plataforma y hora.

| Evento | Twitch | Kick |
|---|---|---|
| Follow, con nombre | sí | sí |
| Sub nueva y renovación | sí | sí |
| Subs regaladas (quién y cuántas) | sí | sí |
| Bits / Kicks (cantidad y mensaje) | Bits | Kicks |
| Raid recibida | sí | no figura en los eventos oficiales de Kick |
| Canje de puntos de canal (recompensa, costo y texto) | sí | V2 |

- Los canjes van aquí y no en el chat. Incluye las recompensas propias del canal y las automáticas de Twitch. Si el canje lleva texto, Twitch además lo publica como mensaje, y ese sí aparece en el Dock Chat.
- Los puntos de canal requieren que el canal sea Afiliado o Partner.
- Guarda los últimos 100 eventos en el navegador, así no se pierden al recargar.
- Lo que pase con el dock cerrado no se recupera en V1.

### Dock Chat (TikTok + Twitch + Kick)

Una sola línea de tiempo, con filtro por plataforma. Cada línea muestra de qué chat viene:

```
[ícono de plataforma] - Usuario: mensaje

[Twitch] - ana: hola!
[Kick]   - beto: buenas
[TikTok] - caro: saludos
[TikTok] - dani: tiró un cofre de 500 monedas para 20 personas
```

- El ícono siempre está presente y lleva texto alternativo, así la plataforma no se distingue solo por color.
- El Dock Actividad usa el mismo formato: `[Twitch] - ana: canjeó "Hidratate" (500 puntos)`.

- **Barra superior:** un botón por plataforma con su ícono, su estado de conexión y sus espectadores. Al pulsarlo se lee el detalle; los problemas se leen sin pulsar.
- **Twitch y Kick:** mensajes con color, insignias, emotes nativos y respuestas; bits/Kicks, subs y regalos de subs en línea; raids de Twitch.
- **TikTok:** mensajes, regalos (nombre, cantidad y monedas), compartidos, follows y **cofres** (quién lo tiró, monedas y para cuántas personas). Junto al nombre, el corazón del club de fans: naranja si es miembro, gris si se le venció y nada si no lo es.
- **Regalos en racha de TikTok:** una sola línea que se actualiza, no una por cada repetición.
- **Quién se une en TikTok:** una sola línea al pie del chat que se reemplaza, como en la app. No ocupa lugar entre los mensajes ni se acumula.
- **Escribir:** un campo de texto que envía a Twitch, a Kick o a ambos.
- **Moderar en Twitch y Kick:** borrar mensaje, timeout (1 min, 10 min, 1 h), ban y desban. El ban pide confirmación.
- **TikTok es solo lectura:** se modera desde la app o desde LiveCenter.

### Configuración

1. Entrar a la web y conectar Twitch; opcionalmente, conectar Kick y escribir el @ de TikTok.
2. Copiar dos URLs privadas y pegarlas en OBS → Docks → Docks de navegador personalizados.
3. Un botón "Regenerar URLs" invalida las anteriores.

## Arquitectura

```
Twitch EventSub ───────── WebSocket ──────────┐
TikTok ── Euler Stream ── WebSocket ──────────┤→ Dock en OBS (página estática)
Kick ── webhook ─→ Cloudflare Worker ── WS ───┘        │
                        ↑                              │
                        └── escribir, moderar, espectadores
```

- El dock se conecta **directo** a Twitch y TikTok. Solo Kick pasa por el relay, porque Kick solo entrega eventos a una URL pública.
- El relay "hiberna" entre mensajes, y así casi no gasta la cuota gratis.
- Los tokens de Twitch y Kick quedan cifrados en el Worker, nunca en el dock. Para escribir o moderar hace falta la clave de la URL del dock: quien la tenga puede hacerlo en ese canal.

## Herramientas

| Herramienta | Para qué | Costo |
|---|---|---|
| Cloudflare Workers + archivos estáticos | Página, login, webhook de Kick, moderación | Gratis: 100.000 solicitudes/día |
| Durable Objects (SQLite) | Datos de cada usuario y relay de Kick | Gratis: 100.000 solicitudes y 13.000 GB-s/día |
| Twitch EventSub + Helix | Chat, actividad, moderación, espectadores | Gratis |
| Kick Public API + webhooks | Lo mismo, para Kick | Gratis |
| Euler Stream (plan Community) | Eventos de TikTok LIVE | Gratis: 25 conexiones simultáneas y 1.500 solicitudes/día, compartidas |
| JavaScript sin framework | Docks | — |
| TypeScript 7 + Wrangler 4 | Worker y despliegue (solo desarrollo) | Gratis |
| GitHub | Repo público `docksitos`, licencia MIT | Gratis |

**Por qué Cloudflare y no Vercel:** ambos admiten WebSockets, pero en Vercel la conexión se corta al llegar a la duración máxima de la función. En Cloudflare puede quedar abierta mientras el relay hiberna.

**TikFinity no se usa** para los docks. Tus alertas de TikFinity en las escenas quedan como están.

**Sin dependencias en producción.** No se usa `tiktok-live-connector`: desde la 2.4.1 es AGPL con cláusulas extra para servicios alojados.

## Comandos

```
Desarrollo:  npm run dev        → wrangler dev
Tests:       npm test           → node --test
Tipos:       npm run typecheck  → tsc --noEmit
Desplegar:   npm run deploy     → wrangler deploy
Secretos:    npx wrangler secret put <NOMBRE>
```

## Estructura del proyecto

```
src/            → Worker: rutas, login, webhook de Kick, Durable Object
public/         → Páginas: configuración, chat, actividad
public/lib/     → Un normalizador por plataforma y el renderizado de la lista
test/           → Tests
test/fixtures/  → Eventos de ejemplo de cada plataforma, anonimizados
wrangler.jsonc  → Configuración de Cloudflare
```

## Estilo de código

Cada plataforma tiene una función pura que convierte su evento a un formato común. El resto del código no sabe de qué plataforma viene.

```js
// @ts-check
/** @returns {import('./types').FeedEvent | null} */
export function fromKick(type, body) {
  if (type === 'kicks.gifted') {
    return {
      platform: 'kick',
      kind: 'tip',
      user: body.sender.username,
      amount: body.gift.amount,
      text: body.gift.message,
      at: Date.parse(body.created_at),
    };
  }
  return null;
}
```

- Código en inglés, interfaz en español.
- Módulos ES, funciones pequeñas, sin clases salvo el Durable Object.
- El contenido de usuarios se inserta con `textContent`, nunca con `innerHTML`.

## Pruebas

- **Automáticas (`node --test`):** los tres normalizadores con eventos de ejemplo, rachas de regalos, firma y duplicados del webhook de Kick, y permisos de las rutas de moderación.
- **Manuales en un vivo real:** cada fila de los criterios de éxito, dentro de OBS y no solo en Chrome.
- Todo error corregido deja un test que lo reproduce.

## Límites

**Siempre**
- Verificar la firma de cada webhook de Kick y descartar los repetidos.
- Cifrar los tokens guardados y pedir solo los permisos que se usan.
- Comprobar en el servidor que quien modera es el dueño del canal.
- Tratar la URL del dock como una contraseña: la clave va después del `#` para que no quede en registros, y viaja en la cabecera `Authorization`, nunca en la dirección de una petición.
- Pasar tests y tipos antes de cada commit.

**Preguntar antes**
- Agregar una dependencia, un servicio nuevo o cualquier cosa con costo.
- Pedir permisos nuevos a las cuentas de Twitch o Kick.
- Desplegar o cambiar tu configuración de OBS.

**Nunca**
- Subir claves o tokens al repo.
- Guardar mensajes de chat en el servidor.
- Agregar coautores a los commits o PRs: todos van solo a nombre del dueño del repo.
- Usar la sesión o contraseña de TikTok del usuario.

## Criterios de éxito

1. En un vivo simultáneo, un mensaje de cada plataforma aparece en el Dock Chat en menos de 2 s.
2. Un cofre de TikTok aparece con el nombre de quien lo tiró y las mismas monedas que ve un espectador.
3. Regalos, compartidos y follows de TikTok aparecen. Una racha ×50 ocupa una sola línea.
4. Bits, Kicks, subs y follows de Twitch y Kick aparecen en el Dock Actividad, igual que un canje de puntos de Twitch con su recompensa y costo.
5. Los espectadores de las tres plataformas se actualizan al menos cada 60 s.
6. Enviar, borrar, timeout, ban y desban funcionan en Twitch y Kick desde OBS.
7. Si se corta internet 30 s, los docks se reconectan solos.
8. **Consumo:** los 2 docks nuevos usan como máximo la mitad de RAM y CPU que los 3 abiertos hoy, medidos en un mismo vivo. Tras 4 h la memoria no sigue creciendo: máximo 200 líneas en pantalla.
9. Un colega lo configura solo en menos de 5 minutos.
10. Costo mensual: $0.

## Riesgos por comprobar primero

| Riesgo | Cómo se comprueba | Alternativa |
|---|---|---|
| El plan gratis de Euler no permite conexión desde el navegador, o limita los vivos por día | **Comprobado: funciona**, con unos 40 vivos distintos en un día sin límite visible | Cada usuario pone su propia clave gratis, o se lee TikFinity de escritorio |
| El valor del cofre no coincide con las monedas que ve el espectador | Comparar con un cofre real | Ajustar la conversión |
| TikTok no tiene API oficial de chat y puede cambiar sin aviso | Estado de error visible por plataforma | Twitch y Kick siguen funcionando |
| Los avisos oficiales de chat de Kick llegan tarde o no llegan ([fallo abierto](https://github.com/KickEngineering/KickDevDocs/issues/461)) | El Dock Chat lee además la lista pública de mensajes cada 10 segundos. No es una API documentada | Follows, subs y Kicks siguen por la vía oficial |
| La cuota gratis es compartida | Lista de cuentas permitidas | Cada colega despliega su copia |

## Fuera de alcance (V2)

- Escribir o moderar en TikTok: no hay API oficial para eso.
- Emotes de 7TV, BTTV y FFZ: no son parte del chat nativo.
- Canjes de puntos de Kick: hay evento oficial, pero en V1 solo se pidió Twitch.
- Aceptar o rechazar canjes desde el dock: en V1 solo se ven.
- TikTok en el Dock Actividad: pediste solo Twitch y Kick.
- Alertas en pantalla, sonidos, YouTube y registro abierto al público.
- Recuperar la actividad ocurrida con el dock cerrado.

## Supuestos

1. Solo pueden registrarse las cuentas de Twitch de una lista que tú controlas, para cuidar la cuota gratis.
2. Se usa el subdominio gratuito `docksitos.<cuenta>.workers.dev`, sin dominio propio.
3. Cada usuario conecta su propio canal; no hay acceso para moderadores en V1.
4. Los mensajes borrados o bans hechos fuera del dock se reflejan en Twitch. En Kick solo los bans: no hay evento oficial de mensaje borrado.

## Lo que tendrás que hacer tú

Crear las cuentas gratuitas y las apps de desarrollador en Cloudflare, Twitch, Kick y Euler Stream, y cargar sus claves como secretos. Te guiaré paso a paso; las claves no se pegan en el chat.

## Preguntas abiertas

Ninguna.

## Fuentes

- Kick: [eventos](https://github.com/KickEngineering/KickDevDocs/blob/main/events/event-types.md), [API](https://api.kick.com/swagger/doc.yaml)
- Twitch: [EventSub por WebSocket](https://dev.twitch.tv/docs/eventsub/handling-websocket-events/), [permisos](https://dev.twitch.tv/docs/authentication/scopes/)
- TikTok: [WebSocket de Euler Stream](https://www.eulerstream.com/docs/api/websockets), [precios](https://www.eulerstream.com/pricing), [evento de cofre](https://github.com/zerodytrash/TikTok-Live-Connector)
- Hosting: [límites de Workers](https://developers.cloudflare.com/workers/platform/limits/), [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/), [WebSockets en Vercel](https://vercel.com/docs/functions/websockets)
