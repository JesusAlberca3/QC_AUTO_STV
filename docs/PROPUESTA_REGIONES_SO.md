# Propuesta: varias regiones y varios sistemas operativos

Objetivo: validar tickets de cualquier región (NI, PE, HN, SV, AR…) en las TVs donde se reportan (Samsung, Hisense, Android TV, LG…) y juntar toda la evidencia en una sola base consultable.

## Situación actual

- Una computadora con el panel, una VPN de región compartida por hotspot y una TV en ese hotspot.
- Plataformas automatizadas: **Hisense VIDAA** (CDP), **Android TV** (ADB) y **LG webOS** (CDP 9998, base; validar con `.ipk` de desarrollo).
- La región se elige a mano en el panel y el robot la **confirma** con el tráfico de la app; si no coincide lo marca.
- La evidencia queda en `evidencias/<REGIÓN>/<plataforma-versión>/<fecha>/...` con índice consultable.

Esto alcanza para trabajar una región a la vez, de forma manual.

## Regiones

### Fase 1 (hoy, manual): un puesto por región, de a una

```mermaid
flowchart LR
  TV -- hotspot --> PC[Laptop: panel + VPN región X]
  PC -- VPN X --> Claro[(Claro región X)]
```

- Cambiar de región = cambiar la VPN, reconectar la TV y elegir la región en el panel.
- Riesgos: olvidar cambiar la VPN (mitigado: verificación automática de región), VPN que bloquea la red local (activar "acceso a red local").
- Costo: nada nuevo.

#### Elegir la VPN desde el panel (implementado en macOS)

En la Mac del laboratorio las VPN ya son conexiones L2TP del sistema nombradas por región y ambiente (`PE_PROD`, `PE_IPTV`, `NI_OPE`, `NI_BERC`, `SV_OPE`, `GT_OPE`, `MX_OTT`…). El panel podría listarlas, conectar la elegida y sugerirla a partir de `@region:PE` + `@ambiente:PROD`.

| Sistema | Listar | Conectar / desconectar | Limitación |
|---|---|---|---|
| macOS | `scutil --nc list` | `scutil --nc start "PE_PROD"` / `stop`, estado con `scutil --nc status` | Solo VPN del sistema; clientes propios (Tunnelblick, VPN by Google One) no aparecen |
| Windows | `Get-VpnConnection` (PowerShell) | `rasdial "PE_PROD"` / `rasdial "PE_PROD" /disconnect` | Solo VPN nativas de Windows con credenciales guardadas |
| Linux | `nmcli -t -f NAME,TYPE connection show` | `nmcli connection up id PE_PROD` / `down` | Solo conexiones de NetworkManager |

Estado: **macOS está implementado** en `ui/vpn.js` (`GET /api/vpn`, `POST /api/vpn`). El panel lista las VPN del sistema, sugiere una según la región y el ambiente del Gherkin (`@region:PE` + `@ambiente:PROD` → `PE_PROD`), conecta, desconecta y pide confirmación si se va a correr con una VPN de otra región. Windows y Linux quedan documentados en la tabla, sin implementar (`supported()` devuelve falso fuera de macOS).

Detalles que se descubrieron al implementarlo:

- `scutil --nc start` falla en estas VPN con "L2TP: incorrect user shared secret" porque el secreto compartido vive en el llavero del usuario. Se conecta con AppleScript (`tell application "System Events" … tell service "PE_PROD" to connect`). La primera vez macOS puede pedir un permiso de automatización.
- `scutil --nc stop` y `scutil --nc status` sí funcionan.
- Solo se mantiene una VPN conectada: el panel desconecta las demás antes de conectar.
- **Conectar la VPN antes de arrancar el emulador.** El emulador toma DNS y rutas de la Mac al arrancar; si la VPN se conecta después, la app sigue saliendo por la red anterior. Para cambiar de VPN: desconectar, conectar la nueva, reiniciar el emulador (arranque en frío) y reinstalar la app.
- **Las VPN de prueba salen por AWS en EE. UU.** (por ejemplo `PE_PROD` termina en Ashburn, Virginia). Por eso la IP pública aparece como EE. UU. aunque el servidor asigne el país de la VPN (`pais=peru`), y los servidores Akamai de imágenes y APIs responden desde EE. UU. Es esperado en el ambiente de pruebas y el resumen de evidencia lo marca.

Probadas con la app 3.11.0 en emulador: `PE_PROD` y `PE_IPTV` (Perú). Con las dos la app responde como Perú y usa la misma CDN de TV en vivo en Lima; salen por AWS EE. UU. con IP distinta. `PE_BERC` y las demás regiones siguen sin probar.

Después de conectar, el robot ya confirma la región con el país que el servidor deduce de la IP (`pais=` en el registro de la app). Falta probarlo en Windows y Linux, y que compartir internet (hotspot) siga funcionando con la VPN arriba.

### Fase 2: un "nodo de región" por país, evidencia central

```mermaid
flowchart LR
  subgraph Nodo NI
    TV1[TV] --- R1[Router de viaje con VPN NI] --- N1[Mini PC con panel]
  end
  subgraph Nodo PE
    TV2[TV] --- R2[Router de viaje con VPN PE] --- N2[Mini PC con panel]
  end
  N1 -- sube evidencias --> C[(Servidor central: evidencias + índice + KB)]
  N2 -- sube evidencias --> C
```

- Cada región tiene su router de viaje (p. ej. GL.iNet con cliente WireGuard/OpenVPN de esa región) y un equipo pequeño (mini PC, laptop vieja o Raspberry Pi 5) con el panel.
- La VPN vive en el router: la TV y el robot están siempre "en" esa región, sin cambiar nada a mano.
- Los nodos suben `evidencias/` y el journal a un servidor central (Syncthing o rsync programado; después, una API de carga). El servidor central reconstruye el índice y la base de conocimiento con todas las regiones.
- Cambios en el robot: `REGION` fija por nodo en `.env`; tarea de sincronización; índice central que junta varios `indice.json`.
- Costo estimado por región: router (~USD 60–120) + equipo (~USD 150–400) + licencia/configuración de VPN.

### Fase 3: panel central que orquesta los nodos

- Un panel central lista los nodos (región, TV, plataforma, estado), lanza un Gherkin en el nodo correcto según `@region:XX` y muestra la evidencia sin moverse de la oficina.
- Los nodos quedan detrás de hotspots/NAT: se conectan al central por una red privada (Tailscale/ZeroTier/WireGuard).
- Cambios en el robot: API de nodo (ya existe: la del panel), registro de nodos y cola de trabajos por región.

## Sistemas operativos

| SO | Marcas | Cómo se controla | Cómo se lee la pantalla | Esfuerzo | Requisitos |
|---|---|---|---|---|---|
| VIDAA | Hisense | CDP (DevTools 9226) | DOM | **Hecho** | DevTools habilitado |
| Android TV / Google TV | Sony, TCL, Xiaomi, Philips, Chromecast | ADB por red (5555) | uiautomator | **Hecho (base)**: login, perfil, tutorial, menú | Depuración por red |
| Fire TV (Fire OS) | Amazon | ADB (igual que Android) | uiautomator | Bajo | Depuración ADB; app de Fire TV |
| **Tizen** | **Samsung** (tickets NI, SV, HN) | `sdb` (26101) + app en modo debug → inspector web = CDP | DOM (se reutiliza casi todo el driver VIDAA) | Medio | Developer Mode en la TV con la IP de la computadora; **build .wgt de Claro firmado con certificado de desarrollo** (la app de tienda no se puede inspeccionar) |
| webOS | LG | `ares-cli` (SSH 9922) + `ares-inspect` → CDP (9998) | DOM | **Hecho (base)**: driver + panel + smoke acceso/menú; falta validar en TV con `.ipk` real | Developer Mode app de LG; build `.ipk` de desarrollo |
| Roku | Roku, TCL Roku | ECP REST (8060): teclas y consulta de pantalla | `query/app-ui` (XML) + captura en modo dev | Medio | Developer mode; canal de desarrollo |
| tvOS | Apple TV | XCUITest (Appium) | árbol de accesibilidad | Alto | Mac + Xcode + build firmado por Claro |

Notas:

- Las trazas HAR analizadas de NI, SV y HN son de la app web de **Samsung Tizen** (`mfwktv2samsung-api`, Tizen 5.5 y 9.0). Por ser web, el camino más corto es el inspector remoto de Tizen, que habla el mismo protocolo (CDP) que ya usa el driver de VIDAA.
- La dependencia crítica en Tizen y webOS es conseguir un **build de desarrollo** de la app (lo tiene el equipo que publica la app). Sin eso solo se puede enviar teclas sin leer la pantalla.
- Para Roku y tvOS la app es nativa: requieren su propio `screens/<plataforma>.js`, como en Android.

## Orden sugerido

1. **Ahora**: Fase 1 de regiones + Android TV y VIDAA. Ampliar pasos de Android para los tickets frecuentes (buscar y reproducir VOD, adelantar, EPG, renta).
2. **Siguiente**: Validar webOS en TV física con el `.ipk` de desarrollo; Tizen (Samsung concentra tickets de NI, SV y HN) con build `.wgt` y Developer Mode.
3. **Después**: Fase 2 de regiones (nodos con router VPN) para las 2–3 regiones con más tickets.
4. **Más adelante**: Roku, panel central (Fase 3).

## Qué se necesita decidir

- Qué regiones tendrán nodo permanente y quién administra las VPN.
- Quién provee los builds de desarrollo (Tizen `.wgt`, webOS `.ipk`, Android APK de QA).
- Dónde vive el servidor central de evidencias y cuánto tiempo se guardan (videos y trazas pesan 5–50 MB por escenario).
