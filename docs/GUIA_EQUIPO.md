# Guía del paquete ZIP — QA Claro TV

Robot de pruebas para Claro Video en Smart TV (Android TV, Hisense VIDAA y LG webOS). Este documento es el instructivo que viaja dentro del zip como `INSTALAR.md`.

---

## Parte A — Quién reparte el zip (una vez por versión)

En la máquina donde está el proyecto completo:

```bash
npm run empaquetar
```

Salida: `dist/qa-claro-tv-AAAAMMDD.zip` (fecha del día).

**Qué incluye:** código, features, base de conocimiento, docs, lanzadores Mac/Windows/**Linux** e `INSTALAR.md`.

**Qué no incluye:** `node_modules`, evidencias, contraseñas, `.env`, llaves de adb, journal.

**Cómo compartir:** enviar el zip por el canal interno del equipo (Drive, Teams, etc.). Cada persona recibe **el mismo zip**; las cuentas y la TV se configuran en su propia computadora.

**Linux (recomendado si hay TV física en la misma LAN):** además del zip, se puede entregar la imagen Docker `qa-claro-tv-VERSION.tar.gz` (`docker load` + `docker compose up`). En Linux, `network_mode: host` ve bien la red local (ADB 5555, DevTools 9226, webOS 9998). Detalle en `docs/WEBOS.md` y más abajo en “Opción Docker en Linux”.

Opcional: adjuntar el APK / `.ipk` de prueba firmado por la empresa (no va dentro del zip) y las credenciales de cuenta por un canal seguro aparte.

---

## Parte B — Quién lo recibe: instalación paso a paso

Destinado a QC con **Android TV física** en la misma red (también sirve para Hisense). Tiempo estimado: 15–25 minutos la primera vez.

### Paso 1 — Requisitos en la computadora

| Qué | Para qué | Dónde |
|---|---|---|
| Node.js **20** o superior (LTS) | Correr el panel y el robot | https://nodejs.org |
| **adb** (Android platform-tools) | Solo si vas a probar Android TV | https://developer.android.com/tools/releases/platform-tools |
| Misma red Wi‑Fi/LAN que la TV | Que el panel llegue a la TV | Router o hotspot de la PC |

Comprobar en una terminal:

```bash
node -v          # debe ser v20 o mayor
adb version      # debe responder (Android TV)
```

Si `adb` no está en el PATH: descomprime platform-tools y anota la ruta; más adelante la pondrás en `.env` como `ADB=...`.

### Paso 2 — Descomprimir el zip

1. Baja `qa-claro-tv-AAAAMMDD.zip`.
2. Descomprime en una carpeta propia, por ejemplo:
   - Mac: `~/Documentos/qa-claro-tv`
   - Windows: `C:\Users\<tu_usuario>\Documents\qa-claro-tv`
3. No ejecutes desde dentro del zip sin descomprimir.

### Paso 3 — Abrir el panel (primera vez)

| Sistema | Acción |
|---|---|
| **Mac** | Doble clic en `Iniciar panel.command`. Si macOS bloquea: clic derecho → Abrir → Abrir. |
| **Windows** | Doble clic en `Iniciar panel.bat`. Si SmartScreen avisa: Más información → Ejecutar de todas formas. |
| **Linux** | En terminal, dentro de la carpeta descomprimida: `chmod +x "Iniciar panel.sh" && ./"Iniciar panel.sh"` (o los comandos de abajo). |

La primera vez:

1. Instala dependencias (`npm ci`, 1–2 minutos).
2. Crea `.env` a partir de `.env.example` si no existe.
3. Abre el navegador en `http://localhost:8080` (en Linux el script intenta abrirlo; si no, ábrelo a mano).

Si el lanzador falla, en terminal dentro de la carpeta descomprimida:

```bash
npm ci --omit=dev
cp -n .env.example .env   # si aún no hay .env
npm run panel
```

#### Opción Docker en Linux (TV física en la LAN)

```bash
gunzip -c qa-claro-tv-1.0.0-linux.tar.gz | docker load
# Copia docker-compose.yml y crea .env (PLATFORM, TV_CDP o ANDROID_SERIAL, TV_USER, TV_PASSWORD…)
mkdir -p evidencias .android-keys
docker compose up
```

El compose usa `network_mode: host` para alcanzar la TV. Para LG: `PLATFORM=webos` y `TV_CDP=http://IP_TV:9998`.

### Paso 4 — Cuenta de prueba

En el panel, bloque **Cuenta de prueba**:

1. Correo de la cuenta QC.
2. Contraseña.
3. Marcar **Tiene método de pago** solo si esa cuenta puede rentar / flujos de pago.
4. **Guardar cuenta**.

La contraseña queda solo en `.panel-cuenta.json` de **tu** computadora (no se sube ni vuelve al zip).

Sin panel, lo mismo va en `.env`: `TV_USER`, `TV_PASSWORD`, `TV_PAGO=1` o `TV_PAGO=0`.

### Paso 5 — Preparar la Android TV física

En la TV:

1. **Ajustes → Preferencias del dispositivo → Información** → pulsar **Compilación** 7 veces (activa opciones de desarrollador).
2. **Opciones de desarrollador** → activar **Depuración USB** y **Depuración por red** (o ADB inalámbrico).
3. Anota la IP de la TV (Ajustes de red / estado).
4. Instala la app Claro Video de prueba si aún no está (APK firmado de la empresa):

```bash
adb connect IP_DE_LA_TV:5555
adb install -r /ruta/al/APK.apk
```

### Paso 6 — Conectar la TV desde el panel

1. Tipo de TV: **Android TV**.
2. **Buscar TVs en la red**, o escribir `IP:5555` (ejemplo: `192.168.1.50:5555`) y **Conectar**.
3. En la TV aparece “¿Permitir depuración USB?” → marca **Permitir siempre** y acepta.
4. El chip de App debe mostrar algo como `Claro 3.11.0`. Si dice “no instalada”, vuelve al paso 5 con el APK.

### Paso 7 — Región y VPN (si la prueba es por país)

Las VPN de prueba suelen salir por **AWS EE. UU.**; lo que importa es el país que el backend asigna, no la IP pública.

1. En la PC: conecta la VPN de la región en **túnel completo**.
2. (Recomendado) Comparte internet por hotspot y conecta la TV a ese Wi‑Fi, para que el tráfico de la app salga por la VPN y el panel siga viendo la TV en LAN.
3. En el panel elige la **Región** (PE, MX, NI…) que corresponde a esa VPN.
4. En macOS, la fila **VPN** del panel puede conectar/desconectar servicios L2TP del sistema. En Windows/Linux, la VPN se conecta a mano.

Si la región que responde la app no coincide con la elegida, el resumen marca aviso y el veredicto puede ser **no concluyente**.

### Paso 8 — Ejecutar un caso

1. Pestaña **Ejecutar**.
2. Pegar Gherkin, **Abrir archivo…** o arrastrar un `.feature`.
3. **Validar** (el panel avisa pasos que aún no existen en esa plataforma).
4. Opciones: capturas, video, traza de red (según lo que necesiten).
5. **Ejecutar**. El log muestra cada paso (✓ / ✗).

Al terminar se abre la evidencia. En disco:

`evidencias/<REGIÓN>/<plataforma-versión>/<fecha>/<hora_feature>/`

Ahí están `resumen.md`, capturas, `video-*.mp4`, `logcat.txt`, `network.har` / `network.chls`, etc.

### Paso 9 — Compartir resultados de una corrida

- Copia el `resumen.md` al ticket.
- Adjunta la carpeta del escenario (o comprime el día / la región dentro de `evidencias/`).
- Opcional: en el escenario, **Redactar análisis (agente)** genera el párrafo de traza para pegar en el ticket (requiere Ollama configurado; si no está, el reporte igual sirve sin ese párrafo).

---

## Hisense VIDAA (resumen)

1. La TV debe exponer DevTools de la app en el puerto **9226**.
2. Panel: tipo **Hisense VIDAA** → `http://IP:9226` → **Conectar**.
3. Abrir Claro Video en la TV antes de ejecutar.
4. No hace falta `adb`.

## LG webOS (resumen)

1. Activar **Developer Mode** en la TV LG e instalar el **`.ipk` de desarrollo** de Claro (la app de tienda no se inspecciona).
2. Abrir la app en la TV; el inspector queda en el puerto **9998** (`http://IP:9998`).
3. Panel: tipo **LG webOS** → `http://IP:9998` → **Conectar**.
4. Detalle: `docs/WEBOS.md`.

## Emulador Android (opcional)

Android Studio → Device Manager → TV 1080p → instalar APK → en el panel `emulator-5554`.  
Arranque en **Cold Boot** (sin snapshot viejo): si el reloj va atrasado, la app falla por HTTPS.  
Conecta la VPN **antes** de arrancar el emulador.

---

## Problemas frecuentes

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| `node` no se reconoce | Node no instalado o no en PATH | Instalar Node 20 LTS y reabrir la terminal |
| `adb` no se reconoce | platform-tools no en PATH | Agregar al PATH o poner `ADB=ruta` en `.env` |
| El panel no encuentra la TV | Otra red / VPN bloquea LAN | Misma Wi‑Fi; en la VPN permitir red local |
| `unauthorized` en adb | No aceptaron la llave | Diálogo en la TV → **Permitir siempre** |
| `Varios dispositivos` | Más de un adb conectado | Usar la IP exacta `IP:5555` en el panel |
| App responde otra región | VPN caída o no es túnel completo | Reconectar VPN, reabrir la app |
| Splash infinito / error de certificado | Reloj desfasado | Fecha automática en la TV; emulador en Cold Boot |
| “no instalada” | Falta el APK de prueba | `adb install -r archivo.apk` |

---

## Contenido del zip (referencia)

| Archivo / carpeta | Uso |
|---|---|
| `Iniciar panel.command` / `.bat` | Abrir el panel sin terminal |
| `INSTALAR.md` | Esta guía |
| `docs/` | Arquitectura, Android TV, traza de red, agentes |
| `features/` | Suites y tickets en Gherkin |
| `smoke/`, `ui/`, `agent/`, `knowledge/` | Motor, panel, analista y base de conocimiento |
| `.env.example` | Plantilla de variables (sin secretos) |
| `evidencias/` | Vacía al inicio; aquí caen tus corridas |

**No pongas contraseñas en features, capturas ni zips de evidencia.** Las cuentas van solo en el panel o en tu `.env` local.
