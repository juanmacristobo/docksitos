# Consumo de los docks

Medido el 2026-12-28 en OBS sobre Windows 11, **sin estar en vivo**. Cada muestra dura 40 segundos y empieza unos 15 segundos después de abrir los docks.

| | Procesos que aparecen al abrirlos | Memoria privada que suman | CPU de todo el navegador de OBS |
|---|---|---|---|
| 4 docks anteriores (TikTok, Botrix, StreamElements, Twitch) | 8 | 241 MB | 2,20% de un núcleo |
| 2 docks de docksitos | 2 | unos 40 MB | 0,39% de un núcleo |

Sin ninguno de los seis docks, el navegador de OBS usa entre 530 y 580 MB.

## Cómo leer los números

- La memoria es la de los procesos nuevos. En docksitos son 30 MB, más unos 9 MB que creció un proceso que OBS ya tenía abierto.
- No se resta el total con docks menos el total sin docks, porque ese total baja solo en los minutos siguientes a abrir OBS.
- La CPU incluye lo que el navegador hace aparte de los docks, así que la de docksitos es un máximo.
- OBS no siempre libera la memoria al cerrar un dock: para repetir la prueba hay que reiniciarlo.

## Falta medir

- Los dos grupos durante un mismo vivo, con mensajes entrando. Es lo que pide la meta: la mitad o menos.
- Que la memoria no siga creciendo después de 4 horas.
- La cuota gratis de Cloudflare que gasta un vivo.
- No se comprobó que los 4 docks anteriores tuvieran su contenido cargado.
