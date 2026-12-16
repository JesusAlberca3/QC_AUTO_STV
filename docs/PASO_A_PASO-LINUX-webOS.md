# Paso a paso — Probar QA Claro TV en Linux con LG webOS

**Para:** integrante con PC **Linux** y TV LG física  
**Qué te envían:**

| Archivo | Tamaño approx. | Qué es |
|---|---|---|
| `qa-claro-tv-20261216.zip` | ~1.2 MB | Código, panel, features, docs, lanzadores |
| `qa-claro-tv-1.0.0-webos-linux.tar.gz` | ~255 MB | Imagen Docker lista (`qa-claro-tv:1.0.0-webos` + `qa-hisense:latest`) |
| Este archivo | — | Instructivo de prueba |

**También necesitas (aparte, no van en el zip):**

- El **`.ipk` de desarrollo** de Claro Video (firmado para dispositivos de prueba)
- Usuario y contraseña de una **cuenta QC** de la región que vayas a probar
- TV LG y PC en la **misma red** (Wi‑Fi o cable)

Commit de referencia: `eef46f9` (soporte webOS).

---

## 0. Checklist antes de empezar

- [ ] PC con Linux y Docker instalado (`docker --version` y `docker compose version`)
- [ ] TV LG encendida, en la misma LAN que la PC
- [ ] App **Developer Mode** de LG instalada y sesión activa en la TV
- [ ] Archivo `.ipk` de desarrollo a mano
- [ ] Correo/contraseña de prueba

---

## 1. Preparar la TV LG (solo la primera vez)

### 1.1 Activar Developer Mode

1. En la TV, instala/abre la app **Developer Mode** (LG Content Store / cuenta de desarrollador LG).
2. Inicia sesión y **activa** el modo desarrollador.
3. Anota la **IP** de la TV (Ajustes de red o la propia app Developer Mode).  
   Ejemplo en esta guía: `192.168.1.40` → cámbiala por la tuya.

### 1.2 Instalar el `.ipk` de desarrollo

En la PC Linux, con el [CLI de webOS](https://webostv.developer.lge.com/develop/tools/cli-installation) (`ares-*`):

```bash
# Registrar la TV (pide la clave que muestra Developer Mode)
ares-setup-device

# Instalar el paquete de prueba (ruta real al .ipk)
ares-install /ruta/a/ClaroVideo-dev.ipk

# Lanzar la app (el id exacto sale del appinfo.json del .ipk; confirma con el equipo de builds)
ares-launch <ID_DEL_PAQUETE>
```

Si el equipo ya te dejó la app instalada, basta con **abrir Claro Video** en la TV.

### 1.3 Comprobar el inspector (puerto 9998)

En el navegador de la PC:

```text
http://192.168.1.40:9998
```

Debe responder (DevTools / lista de targets). Si no abre:

- Developer Mode sigue activo
- La app está abierta
- Firewall de la PC no bloquea
- Misma subred (ping a la IP de la TV)

Opcional por API:

```bash
curl -s http://192.168.1.40:9998/json/version
curl -s http://192.168.1.40:9998/json/list
```

---

## 2. Cargar la build en la PC Linux

Pon los dos archivos en una carpeta, por ejemplo `~/qa-claro-tv/`:

```bash
mkdir -p ~/qa-claro-tv && cd ~/qa-claro-tv
# Copia aquí: qa-claro-tv-20261216.zip y qa-claro-tv-1.0.0-webos-linux.tar.gz
```

### 2.1 Cargar la imagen Docker

```bash
gunzip -c qa-claro-tv-1.0.0-webos-linux.tar.gz | docker load
docker images | grep -E 'qa-claro-tv|qa-hisense'
```

Debes ver algo como:

- `qa-claro-tv:1.0.0-webos`
- `qa-hisense:latest`

### 2.2 Descomprimir el zip (compose, docs y features)

```bash
unzip -o qa-claro-tv-20261216.zip
cd qa-claro-tv-20261216
```

---

## 3. Configurar el entorno (`.env`)

```bash
cp -n .env.example .env
nano .env   # o el editor que uses
```

Deja al menos esto (ajusta IP, correo y contraseña):

```bash
PLATFORM=webos
TV_CDP=http://192.168.1.40:9998
TV_USER=tu_correo_qc@dominio.com
TV_PASSWORD=********
TV_PAGO=0
UI_PORT=8080
```

- `TV_PAGO=1` solo si esa cuenta puede rentar / flujos de pago.
- **No** compartas el `.env` por chat; quédate en tu máquina.

Crea carpetas que monta el compose:

```bash
mkdir -p evidencias artifacts .android-keys agent/reportes
```

---

## 4. Arrancar el panel (Docker)

Desde `qa-claro-tv-20261216/`:

```bash
docker compose up -d
docker compose ps
```

`network_mode: host` hace que el contenedor vea la TV en la LAN (puerto 9998).

Abre en el navegador:

```text
http://localhost:8080
```

### Si el panel no abre

```bash
docker compose logs --tail=80
# ¿UI_PORT ocupado? cámbialo en .env y docker compose up -d de nuevo
```

### Parar / reiniciar

```bash
docker compose stop
docker compose start
# o
docker compose down
```

---

## 5. Conectar la TV desde el panel

1. En la tarjeta **TV**, elige tipo **LG webOS**.
2. Dirección: `http://192.168.1.40:9998` (tu IP).
3. Pulsa **Conectar**.
4. El estado debe ponerse en verde / OK (DevTools responde).  
   Si avisa que no ve Claro Video: abre la app en la TV y vuelve a conectar.
5. (Opcional) **Buscar TVs en la red** — debe poder aparecer el puerto 9998.
6. Elige la **Región** si usas VPN de ese país.
7. En **Cuenta de prueba**: correo, contraseña, método de pago si aplica → **Guardar cuenta**.

---

## 6. Ejecutar la primera prueba (smoke)

### Opción A — Desde el panel (recomendado)

1. Pestaña **Ejecutar**.
2. Tipo: **Smoke** (o lista de features `features/webos`).
3. Si pegas Gherkin, puedes usar el ejemplo de webOS del panel o abrir:
   - `features/webos/00-acceso.feature`
   - `features/webos/01-menu.feature`
4. **Validar** → no debe marcar pasos faltantes graves.
5. **Ejecutar**.
6. Mira el log: cada paso ✓ / ✗.

### Opción B — Desde la terminal (dentro del contenedor)

```bash
docker compose exec qa-hisense \
  env PLATFORM=webos TV_CDP=http://192.168.1.40:9998 \
      TV_USER='tu_correo' TV_PASSWORD='***' TV_PAGO=0 \
  npm run webos:smoke
```

(Sustituye correo/contraseña; mejor que ya estén en `.env` y no los pongas en el historial.)

Con `.env` ya cargado por compose:

```bash
docker compose exec qa-hisense npm run webos:smoke
```

---

## 7. Revisar evidencia

En disco (montado desde el contenedor):

```text
evidencias/<REGIÓN>/webos-<versión>/<fecha>/<hora_feature>/
```

Ahí verás:

- `resumen.md` — para pegar en el ticket
- capturas / pasos
- traza CDP si aplicó
- `result.json`

En el panel: pestaña **Evidencias**.

---

## 8. Qué se considera “probado OK” en esta entrega

Marca con el compañero cuando:

| # | Criterio |
|---|---|
| 1 | `http://IP:9998/json/version` responde con la app abierta |
| 2 | Panel conecta tipo LG webOS sin error |
| 3 | Smoke `00-acceso` completa login + primer perfil + tutorial (o documenta el fallo real de DOM/UI) |
| 4 | Smoke `01-menu` navega al menos un menú y deja captura |
| 5 | Queda carpeta en `evidencias/` con `resumen.md` |

Si el DOM de LG difiere de Hisense (selectores de login/menú), anota pantallas y mensajes de error: se ajustan en el driver/pasos sin rehacer el empaque completo.

---

## 9. Problemas frecuentes

| Síntoma | Qué hacer |
|---|---|
| No hay nada en `:9998` | Developer Mode activo; app abierta; misma red; `curl` a la IP |
| Panel conecta pero “no está abierta la página” | Abrir Claro (`.ipk` de **desarrollo**, no tienda); `ares-launch` de nuevo |
| `docker compose` no ve la TV | Confirmar `network_mode: host` (solo ayuda de verdad en Linux); IP correcta en `TV_CDP` |
| Login falla / textos distintos | Cuenta o región; o DOM distinto → reportar con captura y `resumen.md` |
| Contraseña en el feature | Nunca; solo panel / `.env` |
| Imagen no carga | `gunzip -c … \| docker load` otra vez; `docker images` |

---

## 10. Alternativa sin Docker (solo zip + Node)

Si prefieres no usar contenedor:

```bash
cd qa-claro-tv-20261216
chmod +x "Iniciar panel.sh"
./"Iniciar panel.sh"
```

Requisito: Node.js 20+ en el host. El resto (TV, `.ipk`, panel) es igual. Ver también `LINUX.md` e `INSTALAR.md` dentro del zip.

---

## Contacto de la entrega

- Build Docker: `qa-claro-tv-1.0.0-webos-linux.tar.gz`
- Código/docs: `qa-claro-tv-20261216.zip`
- Guía LG: `docs/WEBOS.md` (dentro del zip)
- Guía general: `INSTALAR.md`
