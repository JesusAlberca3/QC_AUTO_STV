# Guía para el equipo: instalar y probar en TVs físicas

## 1. Requisitos

| Qué | Para qué | Dónde |
|---|---|---|
| Node.js 20 o superior | Ejecutar el robot y el panel | https://nodejs.org (instalador LTS) |
| adb (Android platform-tools) | Solo para Android TV | https://developer.android.com/tools/releases/platform-tools (descomprimir y agregar a PATH, o instalar Android Studio) |
| La TV en la misma red que la computadora | Conexión directa | Hotspot de la computadora o mismo router |

Si `adb` no está en el PATH, definir `ADB=C:\ruta\platform-tools\adb.exe` (Windows) o `ADB=/ruta/platform-tools/adb` en el archivo `.env`.

## 2. Instalar y abrir el panel

1. Descomprimir el zip (`qa-claro-tv-AAAAMMDD.zip`).
2. Doble clic en **Iniciar panel.command** (Mac) o **Iniciar panel.bat** (Windows).
   La primera vez instala dependencias (1–2 minutos) y crea `.env` desde `.env.example`.
3. Se abre `http://localhost:8080`. En **Cuenta de prueba** escribir el correo, la contraseña y marcar **Tiene método de pago** si esa cuenta puede rentar. Pulsar **Guardar cuenta**.
   La contraseña queda en `.panel-cuenta.json` de esa computadora (no entra al zip ni a git).
   Para correr sin panel, las mismas tres cosas van en `.env`: `TV_USER`, `TV_PASSWORD` y `TV_PAGO=1` o `TV_PAGO=0`.

Desde terminal es lo mismo: `npm ci --omit=dev` y `npm run panel`.

## 3. Conectar la TV

### Android TV / Google TV (Sony, TCL, Xiaomi, Chromecast, etc.)

1. Ajustes → Preferencias del dispositivo → Información → pulsar **Compilación** 7 veces.
2. Ajustes → Preferencias del dispositivo → **Opciones de desarrollador** → activar **Depuración USB** y **Depuración por red / ADB inalámbrico**.
3. En el panel: Tipo **Android TV** → **Buscar TVs en la red** → clic en la TV (o escribir `IP:5555` y **Conectar**).
4. La TV muestra "¿Permitir depuración?": marcar **Permitir siempre** y aceptar.
5. El chip de App debe mostrar `Claro x.y.z`. Si dice "no instalada", instalar el APK: `adb install -r archivo.apk`.

### Hisense VIDAA

1. La TV debe tener el DevTools de la app en el puerto 9226 (como se usa hoy en el laboratorio).
2. En el panel: Tipo **Hisense VIDAA** → **Buscar TVs en la red** o escribir `http://IP:9226` → **Conectar**.
3. Abrir Claro Video en la TV antes de ejecutar.

### Emulador (sin TV física)

Android Studio → Device Manager → TV 1080p → instalar el APK → en el panel dirección `emulator-5554`.
Arrancar siempre en frío (**Cold Boot**): con un snapshot viejo el reloj queda atrasado y la app falla por HTTPS.

## 4. Región y VPN (hotspot)

Cada región (NI, PE, HN, SV…) se prueba con la VPN de ese país compartida por hotspot:

```mermaid
flowchart LR
  TV[TV de prueba] -- Wi-Fi del hotspot --> PC[Computadora con el panel]
  PC -- VPN de la región, túnel completo --> Internet[(Servicios de Claro en la región)]
  PC -. red local del hotspot 192.168.x.x .-> TV
```

1. En la computadora: conectar la VPN de la región en **túnel completo** (todo el tráfico por la VPN).
2. Activar el hotspot / Compartir Internet hacia Wi-Fi (Mac: Compartir Internet; Windows: Zona con cobertura inalámbrica móvil).
3. Conectar la TV a ese Wi-Fi. La TV queda en la red local del hotspot (Mac suele ser `192.168.2.x`, Windows `192.168.137.x`).
4. El panel corre en esa misma computadora y llega a la TV por la red local; el tráfico de la app sale por la VPN.
5. En el panel elegir la **Región** de la VPN y **Conectar**.

En macOS el panel hace los pasos de VPN por ti: en la fila **VPN** de la tarjeta de TV aparece la lista de VPN del sistema (la sugerida para la región queda preseleccionada). **Conectar** la activa y **Desconectar** la baja. Conecta la VPN **antes de arrancar el emulador**: el emulador toma las rutas y el DNS de la Mac al iniciar. En Windows y Linux se conecta a mano, como en los pasos de arriba. Las VPN de prueba salen por AWS EE. UU., así que la IP pública no será del país; lo que cuenta es el país que el servidor asigna (`pais=` en el registro).

Para empezar limpio en un emulador o TV Android: `npm run android:reinstalar -- /ruta/a/la-app.apk` desinstala la app (borra datos y caché), la instala de nuevo y olvida la sesión que el robot recordaba para ese dispositivo.

El robot confirma la región con el tráfico de la app (`region=nicaragua`). Si no coincide, el resumen marca **⚠ revisa la VPN** y el buscador permite filtrar esas corridas.

Problemas comunes:

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| El panel no encuentra la TV | La VPN bloquea la red local | Activar "permitir acceso a la red local" en el cliente VPN |
| La app responde como MX u otra región | La VPN no es túnel completo o se cayó | Reconectar la VPN y volver a abrir la app |
| "Chain validation failed" / splash infinito | Reloj de la TV/emulador desfasado | Fecha automática en la TV; emulador en Cold Boot |
| `unauthorized` en adb | La TV no aceptó la llave | Aceptar el diálogo en la TV con "Permitir siempre" |
| `Varios dispositivos` | Hay más de una TV en adb | Escribir la dirección exacta en el panel |

## 5. Ejecutar un caso o un ticket

Un archivo Gherkin se puede pegar en el cuadro de texto, **abrir desde el Finder/Explorador de archivos** con el botón "Abrir archivo…" (por ejemplo desde Documentos) o **arrastrar** sobre el cuadro. Al cargarlo se valida solo y el panel avisa qué pasos el robot todavía no sabe hacer en esa plataforma.

1. Pestaña **Ejecutar** → **Pegar Gherkin y ejecutarlo** → pegar el Gherkin del ticket → **Validar**.
   La validación marca pasos que el robot no conoce (con su línea) y pasos de la otra plataforma.
2. Marcar opciones: captura de cada paso, video, traza.
3. **Ejecutar**. El log muestra cada paso (✓ / ✗). Al terminar se abre la evidencia.

Etiquetas útiles en el Gherkin: `@NI-5` (ticket), `@region:NI`, `@androidtv` / `@vidaa`. Ver `features/tickets/README.md`.

Pasos disponibles: pestaña **Ayuda** o `knowledge/pasos.json`. Si un ticket necesita un paso que no existe, avisar para agregarlo a la biblioteca.

## 6. Encontrar evidencia

Pestaña **Evidencias**: filtrar por región, plataforma, ticket, resultado o texto. Cada corrida muestra:

- región elegida y la que respondió la app,
- cada escenario con su resultado (en tickets: "falla reproducida" / "no se reprodujo"),
- capturas, video, traza (`trace.pftrace` se abre en https://ui.perfetto.dev), logcat o HAR, y métricas (carga de nodos, frames lentos, crashes).

En disco: `evidencias/<REGIÓN>/<plataforma-versión>/<fecha>/<hora_feature>/`, con `resumen.md` listo para copiar al ticket.

Para el texto del ticket: en cada escenario, **Redactar análisis (agente)** genera el párrafo "Análisis de traza" con las cifras de la evidencia (botón **Copiar párrafo**). Si la región de la app no coincidió con la de la VPN, el veredicto sale como "no concluyente". Ver `docs/AGENTES.md`.

## 7. Compartir resultados

- Para un ticket: copiar el `resumen.md` de la corrida y adjuntar la carpeta del escenario (capturas, video, traza).
- Para enviar todo: comprimir la carpeta de la región o del día dentro de `evidencias/`.
- Para que otra persona tenga el robot: `npm run empaquetar` genera `dist/qa-claro-tv-AAAAMMDD.zip` (sin evidencias ni contraseñas).
