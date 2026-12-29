<div align="center">

<img src="docs/icono.svg" alt="" width="120">

# docksitos

**TikTok, Twitch y Kick juntos en dos docks livianos para OBS.**<br>
Lee los tres chats en una sola lista, escribe y modera sin salir de OBS.

![OBS Studio](https://img.shields.io/badge/OBS_Studio-302E31?logo=obsstudio&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-F38020?logo=cloudflare&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
[![Licencia MIT](https://img.shields.io/badge/Licencia-MIT-772CE8)](LICENSE)
<br>
![Twitch](https://img.shields.io/badge/Twitch-9146FF?logo=twitch&logoColor=white)
![Kick](https://img.shields.io/badge/Kick-53FC18?logo=kick&logoColor=black)
![TikTok](https://img.shields.io/badge/TikTok-000000?logo=tiktok&logoColor=white)

<img src="docs/docks.png" alt="Los dos docks: a la izquierda, follows, subs, bits, Kicks y canjes de Twitch y Kick; a la derecha, los mensajes de Twitch, Kick y TikTok en una sola lista" width="760">

<sub>Mensajes de ejemplo.</sub>

</div>

---

## ✨ Qué hace

- 💬 **Un solo chat:** cada mensaje lleva el ícono de su plataforma, con emotes, insignias y mensajes destacados.
- 🎁 **Todo lo de TikTok:** regalos, compartidos, cofres con sus monedas y quién se va uniendo.
- 🔔 **Actividad de Twitch y Kick:** follows, subs, bits, Kicks, raids y canjes de puntos.
- ✍️ **Escribe en Twitch y Kick a la vez,** o elige solo una.
- 🛡️ **Modera desde el chat:** pulsa un nombre para borrar, silenciar o banear en Twitch y Kick.
- 👀 **Espectadores en vivo** de cada plataforma.
- 🪶 **Liviano:** unos 40 MB en OBS, contra 241 MB de los cuatro docks que reemplaza ([cómo se midió](docs/consumo.md)).

## 🚀 Inicio rápido

Necesitas la dirección de un docksitos ya publicado, y que su dueño agregue tu usuario de Twitch. ¿No tienes ninguno? **[Publica tu propia copia](docs/PUBLICAR.md)**, gratis.

1. Abre la dirección y pulsa **Entrar con Twitch**.
2. Si quieres, agrega tu usuario de **TikTok** (sin contraseña) y pulsa **Conectar Kick**.
3. En OBS, abre **Docks → Docks de navegador personalizados** y pega las dos URLs que te da la página.
4. Pulsa **Aplicar** y acomoda los docks donde quieras.

> [!WARNING]
> **Las URLs son como una contraseña.** Quien tenga una puede escribir con tu cuenta y banear en tus canales. No las muestres en el stream. Si se filtra una, pulsa **Regenerar URLs** y pega las nuevas en OBS.

## 🔌 Qué permite cada plataforma

| | Leer | Escribir y moderar | Ten en cuenta |
|---|:---:|:---:|---|
| ![Twitch](https://img.shields.io/badge/-Twitch-9146FF?logo=twitch&logoColor=white) | ✅ | ✅ | Al instante |
| ![Kick](https://img.shields.io/badge/-Kick-53FC18?logo=kick&logoColor=black) | ✅ | ✅ | El chat llega con 10 a 20 segundos de demora |
| ![TikTok](https://img.shields.io/badge/-TikTok-000000?logo=tiktok&logoColor=white) | ✅ | ❌ | Si abriste OBS antes de transmitir, pulsa **↻** junto a su ícono |

<details>
<summary><b>🐢 Por qué el chat de Kick tarda</b></summary>

Los avisos oficiales de chat de Kick [están fallando](https://github.com/KickEngineering/KickDevDocs/issues/461). Mientras tanto, el dock lee cada 10 segundos la lista pública de mensajes, que Kick puede cambiar sin aviso. Los follows, subs y Kicks usan la vía oficial.

</details>

<details>
<summary><b>🔧 Si algo no anda</b></summary>

- **Un ícono está gris:** esa plataforma no está conectada. Púlsalo para leer el motivo.
- **TikTok no conecta:** pulsa **↻**. Reintenta solo durante 10 minutos.
- **El dock quedó raro o no ves un cambio:** haz clic derecho dentro del dock y actualízalo.
- **Falta algo que pasó antes:** lo que ocurre con el dock cerrado no se recupera.
- **No se ven los emotes de 7TV, BTTV o FFZ:** todavía no los muestra.

</details>

<details>
<summary><b>🔒 Qué datos se guardan</b></summary>

- **Mensajes y actividad:** no se guardan en el servidor. Los últimos 100 eventos del Dock Actividad quedan en tu OBS.
- **Tu acceso a Twitch y Kick:** en el servidor, cifrado. Se usa solo para tu canal.
- **Tus nombres de usuario** de Twitch, Kick y TikTok: en el servidor.
- **TikTok** pasa por [Euler Stream](https://www.eulerstream.com), un servicio externo que recibe tu usuario.

El dueño del servidor tiene la clave de cifrado: usa solo la copia de alguien en quien confíes. Para cortar el acceso, desconecta docksitos en la configuración de tu cuenta de Twitch y de Kick. Todavía no hay un botón que borre la cuenta entera: pídeselo al dueño del servidor.

</details>

## 🛠️ Para desarrollar

[Cómo publicarlo y probarlo en tu PC](docs/PUBLICAR.md) · [Diseño y decisiones](SPEC.md)

docksitos es un proyecto independiente, sin relación con OBS, Twitch, Kick ni TikTok.
