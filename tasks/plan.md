# Plan de implementación: docksitos

Spec de origen: [SPEC.md](../SPEC.md) · Tareas: [todo.md](todo.md)

Estado: **T1 a T6 terminadas y probadas en OBS**. T7 probada en un vivo propio; falta un cofre real. Sigue: desplegar (Checkpoint B), listo para hacerlo con tu OK

## Resumen

Primero se comprueba lo más incierto (TikTok). Después se arma una plataforma completa por vez, de punta a punta, para tener algo usable en OBS desde el primer checkpoint.

## Decisiones

| Decisión | Motivo |
|---|---|
| TikTok se prueba antes que nada | Si falla el plan gratis de Euler, cambia el diseño |
| Orden: Twitch → TikTok → Kick | Twitch trae el login que usan los demás; Kick necesita el relay y estar desplegado |
| Un solo Worker sirve páginas, API y webhook | Un despliegue, una URL, sin CORS |
| Un Durable Object por usuario | Guarda sus tokens y su configuración |
| Un Durable Object por canal de Kick, nombrado por su id | El webhook llega con ese id: alcanza para encontrar los docks conectados, sin un índice aparte |
| A Kick se suscribe la app, no el usuario | Alcanza con pedir `user:read` una vez y no hay tokens de Kick que guardar. Escribir y moderar (Fase 4) pedirá más permisos |
| El Worker crea las suscripciones de Twitch con el id de sesión del dock | El token nunca llega al navegador |
| Formato común `FeedEvent` | Los dos docks comparten el mismo renderizado |

## Dependencias

```
T1 base ─→ T2 prueba TikTok
   │            │
   └→ T3 login Twitch ─→ T4 URLs privadas
                              │
                T5 chat Twitch ─→ T6 actividad Twitch
                    │                   │
          T7 TikTok ┤                   │
                    └─→ T8 conectar Kick ─→ T9 Kick en los docks
                                              │
                 T10 espectadores · T11 escribir · T12 moderar
                                              │
                               T13 consumo ─→ T14 guía para colegas
```

T10, T11 y T12 no dependen entre sí, pero tocan los mismos archivos: van una después de otra.

## Riesgos

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Euler gratis no admite tokens para el navegador o limita los vivos por día | Alto | T2 lo comprueba; alternativas en la spec |
| No aparece ningún cofre durante la prueba | Medio | Escuchar vivos públicos grandes; el valor exacto se confirma en un vivo propio |
| Kick desactiva la suscripción si el webhook falla más de un día | Medio | El dock comprueba las suscripciones al abrir y las recrea |
| Se agota la cuota gratis diaria | Medio | Lista de cuentas permitidas; se mide en T13 |
| El login de Twitch o Kick falla dentro de OBS | Bajo | El login se hace en el navegador normal; OBS solo usa la URL privada |

## Qué hará falta de ti

| Antes de | Necesito |
|---|---|
| T2 | Cuenta gratuita de Euler Stream y su clave |
| T3 | App de desarrollador en Twitch |
| Checkpoint B | Cuenta de Cloudflare y tu OK para desplegar |
| T8 | App de desarrollador en Kick |
| T7, T9, T12, T13 | Un vivo de prueba |

Las claves se cargan en tu PC como secretos. No van al chat ni al repo.

## Preguntas abiertas

Ninguna. Licencia elegida: MIT.
