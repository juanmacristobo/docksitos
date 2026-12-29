# Publicar tu propia copia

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

## Probar en tu PC

```
npm run dev
npm test
npm run typecheck
```

En local, la página está en `http://localhost:8787`. Para entrar con Twitch, agrega también `http://localhost:8787/auth/twitch/callback` a tu aplicación. Kick solo manda avisos a una dirección pública, así que sus follows, subs y Kicks no llegan en local.
