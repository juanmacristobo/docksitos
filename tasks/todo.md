# Tareas: docksitos

Cada tarea termina con `npm test` y `npm run typecheck` en verde, además de su propia verificación.

## Fase 0 — Base y riesgo

- [x] **T1: Proyecto base** (S)
  - Acepta: `npm run dev` sirve una página; `npm test` y `npm run typecheck` pasan; `.gitignore` excluye `.dev.vars` y `node_modules`; licencia MIT.
  - Verifica: abrir la página local.
  - Archivos: `package.json`, `tsconfig.json`, `wrangler.jsonc`, `.gitignore`, `src/index.ts`
  - Depende de: nada

- [x] **T2: Prueba de TikTok** (S)
  - Acepta: una página recibe mensajes, regalos, compartidos, espectadores y al menos un cofre de un vivo público, con el plan gratis; queda anotado el límite real de vivos por día.
  - Verifica: comparar en pantalla con el vivo abierto como espectador; guardar los eventos anonimizados en `test/fixtures/`.
  - Archivos: `src/tiktok.ts`, `public/chat.html`, `test/fixtures/tiktok.json`
  - Depende de: T1
  - Resultado (2026-12-28, plan gratis):
    - Desde el navegador, con token temporal: conexión, mensajes y espectadores.
    - Con un script contra el mismo servicio: además regalos, compartidos, follows y un cofre de 100 monedas para 50 personas con su autor.
    - 22 vivos a la vez y unos 40 distintos en el día sin llegar a ningún límite. Cada conexión gasta cerca de 1 de las 1.500 solicitudes diarias.
    - Sin comprobar: que las monedas del cofre sean las que ve un espectador. Queda para T7, en un vivo propio.

### Checkpoint A
- [x] TikTok funciona gratis desde el navegador, o se eligió una alternativa y se actualizó la spec.

## Fase 1 — Twitch

- [x] **T3: Entrar con Twitch** (M) — login real comprobado en local; la renovación del acceso contra Twitch real se confirma en T5
  - Acepta: una cuenta permitida entra y queda conectada; una no permitida ve un aviso; los tokens se guardan cifrados y se renuevan solos.
  - Verifica: tests de cifrado, lista permitida y `state` de OAuth; login real.
  - Archivos: `src/index.ts`, `src/oauth.ts`, `src/user.ts`, `public/index.html`, `test/oauth.test.ts`
  - Depende de: T1

- [x] **T4: URLs privadas de los docks** (S) — probada en OBS
  - Acepta: la página muestra dos URLs para copiar; cada una abre su dock sin volver a entrar; "Regenerar" invalida las anteriores; `/api/tiktok/token` exige sesión.
  - Verifica: tests de clave válida, inválida y regenerada.
  - Archivos: `src/session.ts`, `public/index.html`, `public/setup.js`, `test/session.test.ts`
  - Depende de: T3

- [x] **T5: Dock Chat con Twitch** (M) — probada en OBS con un mensaje real; borrado real comprobado; falta cortar internet 30 s
  - Acepta: cada línea sale como `[ícono] - Usuario: mensaje`, con color, insignias, emotes y respuestas; bits, subs y raids aparecen en línea; los mensajes borrados se tachan; se reconecta solo.
  - Verifica: tests del normalizador; mensaje con HTML que se ve como texto; cortar internet 30 s.
  - Archivos: `src/twitch.ts`, `public/chat.js`, `public/lib/twitch.js`, `public/lib/feed.js`, `test/twitch.test.ts`
  - Depende de: T4

- [x] **T6: Dock Actividad con Twitch** (M) — probada en OBS con un canje real; falta ver un follow real
  - Acepta: muestra follows, subs, subs regaladas, bits, raids y **canjes de puntos** (recompensa, costo y texto); conserva los últimos 100 al recargar.
  - Verifica: tests del normalizador; un canje y un follow reales.
  - Archivos: `src/twitch.ts`, `public/activity.html`, `public/activity.js`, `public/lib/twitch.js`, `test/twitch.test.ts`
  - Depende de: T5

### Checkpoint B
- [x] Antes de desplegar: validar cada hora el token de Twitch con los docks abiertos (alarma en `User`), y que regenerar las URLs corte también los docks ya abiertos.
- [x] Desplegado con tu OK, y los dos docks funcionando dentro de OBS con Twitch.

## Fase 2 — TikTok

- [ ] **T7: TikTok en el Dock Chat** (M) — mensajes, regalos y compartidos probados en un vivo propio; falta un cofre real y ver las uniones en OBS
  - Acepta: mensajes, regalos con monedas, compartidos, follows y cofres con autor, monedas y personas; una racha ×50 ocupa una línea; un cofre se muestra una sola vez (por `envelopeId`) y se ignoran los avisos de cofre retirado (`display: 2`, sin monedas); si no estás en vivo, no reintenta solo (cada intento gasta 1 de la cuota): se conecta con un botón chico en el dock. Al pulsarlo antes de transmitir, reintenta cada 30 s durante 10 minutos como máximo (TikTok no le informa la sala creada a Cloudflare).
  - Verifica: tests con los eventos de T2; un vivo propio con un cofre real.
  - Archivos: `public/lib/tiktok.js`, `public/chat.js`, `src/tiktok.ts`, `public/index.html`, `test/tiktok.test.ts`
  - Depende de: T2, T5

## Fase 3 — Kick

- [ ] **T8: Conectar Kick y recibir sus eventos** (M) — publicada; llegó un aviso real con firma válida (cambio de título), pero Kick no manda los de chat
  - Acepta: el usuario conecta Kick; el webhook rechaza firmas falsas y el dock descarta los repetidos por id; los eventos válidos llegan al dock por WebSocket.
  - Verifica: tests de firma y duplicados; un mensaje real de Kick visto en el dock.
  - Archivos: `src/kick.ts`, `src/kick-relay.ts`, `src/user.ts`, `src/index.ts`, `public/index.html`, `test/kick-api.test.ts`
  - Depende de: Checkpoint B

- [ ] **T9: Kick en los dos docks** (M) — el chat se ve en OBS con mensajes reales, en tandas cada 10 segundos; falta un follow, una sub o unos Kicks reales
  - Acepta: el chat muestra mensajes con emotes e insignias, Kicks y subs; la actividad muestra follows, subs, subs regaladas y Kicks.
  - Verifica: tests del normalizador; vivo de prueba.
  - Archivos: `public/lib/kick.js`, `public/lib/kick-socket.js`, `public/lib/kick-chat.js`, `public/chat.js`, `public/activity.js`, `test/kick.test.ts`
  - Depende de: T8

### Checkpoint C
- [ ] Vivo simultáneo en las tres plataformas: criterios 1 a 4 y 7 de la spec.

## Fase 4 — Interacción

- [ ] **T10: Espectadores en vivo** (S) — publicada; falta comparar los números en un vivo real
  - Acepta: la barra muestra el número por plataforma, actualizado al menos cada 60 s, y distingue "fuera de línea" de "error".
  - Verifica: comparar con cada plataforma durante un vivo.
  - Archivos: `src/viewers.ts`, `public/lib/viewers.js`, `public/chat.js`, `test/viewers.test.ts`
  - Depende de: T7, T9

- [x] **T11: Escribir en Twitch y Kick** (S) — probada con mensajes reales en las dos plataformas
  - Acepta: se envía a una o a ambas; si una falla, el dock dice cuál y no borra el texto.
  - Verifica: tests de permisos; envío real desde OBS.
  - Archivos: `src/actions.ts`, `src/kick.ts`, `src/user.ts`, `public/lib/composer.js`, `public/chat.html`, `test/actions.test.ts`
  - Depende de: T9

- [ ] **T12: Moderar en Twitch y Kick** (M) — la moderación de Twitch funcionó en un vivo real; falta probar la de Kick
  - Acepta: borrar, timeout (1 min, 10 min, 1 h), ban con confirmación y desban; solo actúa sobre el canal propio; no aparece en líneas de TikTok.
  - Verifica: tests de permisos; prueba real con una cuenta secundaria.
  - Archivos: `src/actions.ts`, `public/lib/moderation.js`, `public/lib/feed.js`, `test/actions.test.ts`, `test/moderation.test.ts`
  - Depende de: T11

### Checkpoint D
- [ ] Criterios 5 y 6 de la spec cumplidos dentro de OBS.

## Fase 5 — Cierre

- [ ] **T13: Medir consumo** (S) — medido sin vivo: 40 MB contra 241 MB; falta medir en un vivo y a las 4 h
  - Acepta: tabla con RAM y CPU de los docks actuales y los nuevos en un mismo vivo; los nuevos usan la mitad o menos; la memoria no sigue creciendo tras 4 h; cuota gratis usada por vivo.
  - Verifica: Administrador de tareas y panel de Cloudflare.
  - Archivos: `docs/consumo.md`
  - Depende de: T12

- [ ] **T14: Guía para colegas** (S) — escrita; falta que un colega la siga solo
  - Acepta: README con instalación, privacidad y cómo desplegar una copia propia; un colega lo configura solo en menos de 5 minutos.
  - Verifica: que un colega lo haga sin ayuda.
  - Archivos: `README.md`
  - Depende de: T13

### Checkpoint E
- [ ] Los 10 criterios de éxito de la spec cumplidos.
