# Tickets como Gherkin

Cada caso reportado se convierte en un Gherkin (fuera de este proyecto: hoy a mano, después el agente de correo → Gherkin) y se guarda aquí, por región:

```
features/tickets/<REGIÓN>/<ticket>-<tema>.feature
```

## Convención de etiquetas

Es el contrato con quien escriba el Gherkin (persona o agente).

| Etiqueta | Dónde | Para qué |
|---|---|---|
| `@ticket:CV-1234` / `@jira:CV-1234` | escenario | Clave del ticket en Jira. Va en la carpeta de evidencia y en el índice |
| `@NI-5` | escenario | Formato corto anterior: la región sale del prefijo (NI) |
| `@region:PE` | característica | Región de la corrida si no se elige otra en el panel o con `--region=` |
| `@androidtv` (`@adtv`, `@atv`), `@vidaa` (`@hisense`), `@samsung` (`@tizen`), `@lg` (`@webos`) | característica o escenario | Plataforma. Un escenario de otra plataforma se omite. Drivers: VIDAA, Android TV, webOS, Tizen (Tizen Studio + certificados en la PC) |
| `@origen:operacion` | característica | El problema lo reportó Operación: si no se replica, el reporte dice "no se replicó en QC; Operación sí lo reportó" |
| `@ambiente:PROD` | característica | Ambiente donde se reportó (también sirve para elegir la VPN, p. ej. `PE_PROD`) |
| `@version:3.11.0` | característica | Versión reportada |
| `@intermitente` | escenario | Falla intermitente (hoy solo se registra; repetir N intentos está pendiente) |
| otras (`@vod`, `@live`, `@trickplay`) | cualquiera | Se guardan en el índice como etiquetas |

Para "pasa en algunos contenidos o canales" se usa `Esquema del escenario` con `Ejemplos`: el robot genera un escenario por fila.

## Cómo decide el resultado

El escenario describe el **resultado esperado**. `Dado` prepara, `Cuando` actúa y `Entonces` verifica (`Y` / `Pero` heredan la fase anterior).

| Resultado | Cuándo | Texto para el ticket |
|---|---|---|
| FALLO | Falló un paso `Entonces`, o la app se cerró (crash o ANR) en cualquier paso | se replicó en QC |
| OK | Todos los pasos pasaron | no se replicó en QC (con `@origen:operacion`: "; Operación sí lo reportó") |
| NO-CONCLUYENTE | Falló un paso `Dado` o `Cuando` sin cierre de la app: el robot no llegó a verificar | no concluyente: el robot no llegó a la verificación |
| PENDIENTE | El escenario usa pasos que el robot todavía no sabe hacer en esa plataforma. No se toca la TV | pendiente de automatizar: validar a mano (el resumen lista los pasos que faltan) |
| OMITIDO | El escenario es de otra plataforma | omitido |

Si la región de la app no coincide con la elegida, FALLO y OK pasan a "no concluyente: región distinta". La región se toma del país que el servidor deduce de la IP (`pais=` en el registro de la app), no de la cuenta.

La evidencia de los escenarios con ticket se guarda siempre, aunque pasen (incluso con `EVIDENCE=fallos`).

## Ejecutar

```
npm run tickets -- features/tickets/PE --region=PE
npm run tickets -- features/tickets/NI/ni-1-lentitud-navegacion.feature
```

O desde el panel: Feature guardado → elegir el feature, o pegar el Gherkin. La validación dice cuántos escenarios se pueden ejecutar y qué pasos faltan.

## Estado de los tickets PE (Android TV 3.11 PROD, sesiones con Tata)

Archivo: `PE/pe-adtv-3.11-prod-sesiones-tata.feature` (8 casos, 9 escenarios por el esquema de trickplay VOD). Las claves `ADTV-PE-0N` son provisionales hasta tener las de Jira.

| Ticket | Tema | Validable hoy | Pasos que faltan en Android TV |
|---|---|---|---|
| ADTV-PE-01 | VOD: miniatura de trickplay solo en algunos contenidos | No | buscar, abrir título, reproducir, "la reproducción avanza", adelantar N veces, ver miniatura del trickplay |
| ADTV-PE-02 | VOD: mezcla "rentar" / "alquilar" | No | abrir título de renta, abrir pago sin confirmar, "los textos no mezclan …" |
| ADTV-PE-03 | LIVE: OK pausa en vez de abrir el menú de opciones | No | entrar a TV en vivo, sintonizar canal, "la reproducción avanza", ver menú de opciones |
| ADTV-PE-04 | LIVE canal 5: llave de idioma sin traducir | No | entrar a TV en vivo, sintonizar, abrir opciones de idioma, "no veo llaves sin traducir" |
| ADTV-PE-05 | LIVE canal 5: no aparece Reiniciar | No | entrar a TV en vivo, sintonizar, abrir opciones del reproductor |
| ADTV-PE-06 | LIVE canal 83: sin miniatura de trickplay | No | entrar a TV en vivo, sintonizar, retroceder N veces, ver miniatura |
| ADTV-PE-07 | LIVE intermitente: "Ir al en vivo" da canal no disponible | No | entrar a TV en vivo, sintonizar, programa pasado desde la guía, "Ir al en vivo", "no veo el texto …", repetir intentos |
| ADTV-PE-08 | Crash al navegar por el menú | Sí | — |

En el emulador, el menú **Canales** abre la TV en vivo a pantalla completa y reproduce (cuenta MX). Durante el video, uiautomator no devuelve la pantalla, así que los pasos de LIVE van a necesitar otra forma de leerla (capturas o abrir la capa del reproductor con una tecla antes de leer).

## Estado de los tickets NI (Samsung 3.11.0)

Los tickets son de Samsung (Tizen), plataforma que el robot aún no controla (ver `docs/PROPUESTA_REGIONES_SO.md`).
Mientras tanto se valida el mismo síntoma en Android TV o Hisense cuando el paso existe.

| Ticket | Tema | Validable hoy | Pasos que faltan |
|---|---|---|---|
| NI-1 | Lentitud global, nodos y congelamiento | Sí (Android TV): `ni-1-lentitud-navegacion.feature` | — (imágenes de super destacados: medir carga de imágenes) |
| NI-2 | "Lo más visto" corta el resultado 10 | No | leer un carrusel por nombre y verificar que el ítem N sea visible completo |
| NI-3 | EPG tarda 5–6 s en abrir | No | abrir la EPG desde TV en vivo y medir tiempo (pantalla EPG en Android) |
| NI-4 | Programa pasado se congela al abrir la EPG | No | reproducir catch-up/programa pasado + abrir EPG + "la reproducción avanza" |
| NI-5 | VOD "Horizonte profundo" lento al adelantar | No | buscar título, reproducir, adelantar N veces, medir respuesta del player |
| NI-6 | VOD "Sin escalas" se congela y reinicia | Parcial | reproducir + adelantar; ya existe "la app no se cerró ni se reinició" |
| NI-7 | Sin ícono de error al fallar la renta | No | rentar con método sin saldo y verificar ícono (en Hisense existe "rento el título") |
| NI-8 | Llave transaccional en la renta de "Los juegos del hambre" | No | abrir ficha/renta y "no veo llaves sin traducir" (en Hisense existe una revisión de textos rotos) |
