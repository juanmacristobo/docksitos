# docksitos

Dos docks livianos para OBS que juntan **TikTok, Twitch y Kick**:

- **Dock Chat:** los tres chats en una sola lista, con regalos, cofres y compartidos de TikTok, bits, Kicks y subs. Muestra los espectadores de cada plataforma y permite escribir y moderar en Twitch y Kick.
- **Dock Actividad:** follows, subs, bits, Kicks, raids y canjes de puntos de Twitch y Kick, con los últimos 100 guardados.

En OBS suman unos 40 MB de memoria, contra 241 MB de los cuatro docks que reemplazan ([cómo se midió](docs/consumo.md)).

## Usarlo

Necesitas la dirección de un docksitos ya publicado y que su dueño agregue tu usuario de Twitch a la lista. Si no tienes ninguno, [publica el tuyo](#publicar-tu-propia-copia).

1. Abre la dirección en tu navegador y pulsa **Entrar con Twitch**.
2. Opcional: escribe tu usuario de **TikTok** y pulsa **Guardar**. No hace falta tu contraseña.
3. Opcional: pulsa **Conectar Kick** y acepta los permisos.
4. En OBS, abre **Docks → Docks de navegador personalizados**. Agrega dos filas, con el nombre que quieras, y pega en cada una la URL que copias de la página.
5. Pulsa **Aplicar** y acomoda los docks.

> **Las URLs son como una contraseña.** Quien tenga una puede ver tu chat, escribir con tu cuenta y banear en tus canales. No las muestres en el stream. Si se filtra una, pulsa **Regenerar URLs** y pega las nuevas en OBS.

### En cada vivo

- **TikTok:** si abriste OBS antes de transmitir, pulsa **↻** junto a su ícono. Reintenta solo durante 10 minutos.
- **Los íconos de arriba** muestran el estado de cada plataforma. En color, está conectada; en gris, no. Pulsa uno para leer el detalle.
- **Para moderar,** pulsa el nombre de alguien en el chat.
- **Si algo queda raro,** haz clic derecho dentro del dock y actualízalo.

### Lo que no hace

- TikTok es solo lectura: no se puede escribir ni moderar.
- El chat de Kick llega con 10 a 20 segundos de demora. Sus avisos oficiales de chat [están fallando](https://github.com/KickEngineering/KickDevDocs/issues/461), así que el dock lee la lista pública de mensajes, que Kick puede cambiar sin aviso.
- Lo que pasa con el dock cerrado no se recupera.
- No muestra emotes de 7TV, BTTV ni FFZ.

## Privacidad

| Qué | Dónde queda |
|---|---|
| Mensajes, regalos y actividad | En tu OBS. El servidor no los guarda; los avisos de Kick pasan por él y siguen de largo |
| Tu acceso a Twitch y Kick | En el servidor, cifrado. Se usa para leer, escribir y moderar en tu canal |
| Tu nombre de Twitch, tu canal de Kick y tu usuario de TikTok | En el servidor |
| La conexión con TikTok | La hace [Euler Stream](https://www.eulerstream.com), un servicio externo que recibe tu usuario de TikTok |

El dueño del servidor tiene la clave de cifrado: usa solo la copia de alguien en quien confíes.

Para cortar el acceso, desconecta docksitos en la configuración de tu cuenta de Twitch y de Kick. Para quitar TikTok, borra el usuario y pulsa **Guardar**. Todavía no hay un botón que borre la cuenta entera: pídeselo al dueño del servidor.

## Publicar tu propia copia

Funciona con los planes gratis de Cloudflare y Euler Stream. Necesitas [Node.js](https://nodejs.org) 22.19 o posterior, Git y una cuenta en cada servicio.

1. Descarga el código:

   ```
   git clone https://github.com/juanmacristobo/docksitos.git
   cd docksitos
   npm install
   npx wrangler login
   ```

2. Averigua tu dirección. Será `https://docksitos.<tu-subdominio>.workers.dev`; el subdominio está en el panel de Cloudflare, en **Workers & Pages**.

3. Crea las aplicaciones, cambiando `<dirección>` por la tuya:

   | Servicio | Qué configurar |
   |---|---|
   | [Twitch](https://dev.twitch.tv/console/apps) | Tipo **confidencial**. URL de redirección: `<dirección>/auth/twitch/callback` |
   | [Kick](https://kick.com/settings/developer) | Redirect URL: `<dirección>/auth/kick/callback`. Webhooks activados: `<dirección>/webhooks/kick`. Permisos: *Read user information*, *Write to chat feed* y los dos de *Execute moderation actions* |
   | [Euler Stream](https://www.eulerstream.com) | Crea una clave y copia también el número de cuenta |

4. Copia `.dev.vars.example` como `.dev.vars` y completa todos los valores. Ese archivo tiene tus claves: no se sube al repo.

5. Publica:

   ```
   npx wrangler deploy --secrets-file .dev.vars
   ```

**Para sumar a un colega,** agrega su usuario de Twitch a `ALLOWED_TWITCH_LOGINS` en `.dev.vars`, separado por una coma, y repite el paso 5. Todos comparten la cuota gratis de tu copia.

## Desarrollo

```
npm run dev
npm test
npm run typecheck
```

En local, la página está en `http://localhost:8787`. Para entrar con Twitch, agrega también `http://localhost:8787/auth/twitch/callback` a tu aplicación. Kick solo manda avisos a una dirección pública, así que sus follows, subs y Kicks no llegan en local.

El diseño y las decisiones están en [SPEC.md](SPEC.md).

## Licencia

[MIT](LICENSE)
