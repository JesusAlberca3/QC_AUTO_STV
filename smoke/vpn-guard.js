// La VPN va primero y se vigila toda la prueba.
//  1. Antes de tocar la TV, el emulador o la app: la VPN de la región debe estar conectada (si no, se conecta la
//     indicada con --vpn / TV_VPN o la sugerida para la región y el ambiente).
//  2. El tráfico de esta Mac debe salir por la VPN (interfaz ppp/utun), no por la red normal.
//  3. Un emulador solo sirve si arrancó DESPUÉS de conectar la VPN: toma DNS y rutas de la Mac al iniciar.
//  4. Durante la prueba se revisa cada pocos segundos; si la VPN se cae, el robot corta con un error claro y la
//     evidencia queda como no concluyente en vez de mezclar tráfico de otra región.
// Solo macOS puede conectar y vigilar solo; en otros sistemas se avisa que hay que dejarla conectada a mano.
const vpn = require('../ui/vpn');

const WATCH_MS = Number(process.env.VPN_WATCH_MS || 4000);

class VpnGuard {
  constructor(info) {
    Object.assign(this, info);
    this.lost = null;
    this.timer = null;
  }

  // Lanza error si la VPN dejó de estar conectada desde la última revisión.
  assertAlive() {
    if (this.lost) throw new Error(this.lost);
  }

  watch(onLost) {
    if (!this.nombre) return;
    this.timer = setInterval(async () => {
      try {
        const state = await vpn.status(this.nombre);
        if (!state.conectada && !this.lost) {
          this.lost = `La VPN ${this.nombre} se desconectó durante la prueba (${state.estado}). Conéctala y vuelve a correr desde el inicio; la evidencia de esta corrida no es de la región ${this.region || ''}`.trim();
          if (onLost) onLost(this.lost);
        }
      } catch {
        // si scutil no responde, la siguiente vuelta lo reintenta
      }
    }, WATCH_MS);
    this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

// opciones: { nombre, region, ambiente, sinVpn, log }
async function ensure({ nombre, region, ambiente, sinVpn = false, log = console.log } = {}) {
  if (sinVpn) {
    log('VPN: omitida a petición (SIN_VPN): la prueba sale por la red normal de esta Mac');
    return new VpnGuard({ nombre: null, region, omitida: true });
  }
  if (!vpn.supported()) {
    log('VPN: este sistema no permite conectarla ni vigilarla desde el robot; déjala conectada a mano antes de correr');
    return new VpnGuard({ nombre: null, region, manual: true });
  }
  const { vpns } = await vpn.list();
  const matchVpn = (wanted) => vpns.find((item) => vpn.vpnKey(item.nombre) === vpn.vpnKey(wanted));
  let target = nombre ? matchVpn(nombre) : null;
  if (nombre && !target) throw new Error(`No existe la VPN "${nombre}" en esta Mac`);
  if (!target) {
    const connected = vpns.filter((item) => item.conectada);
    target = connected.find((item) => !region || item.region === String(region).toUpperCase()) || null;
    if (!target && connected.length) {
      throw new Error(`Hay una VPN conectada (${connected.map((item) => item.nombre).join(', ')}) pero la región de la prueba es ${region}. Desconéctala o indica la VPN de ${region} con --vpn=NOMBRE`);
    }
  }
  if (!target && !region) {
    log('VPN: la prueba no tiene región (ni --vpn): no se exige VPN. Indica la región para que se conecte sola');
    return new VpnGuard({ nombre: null, region: null, omitida: true });
  }
  if (!target) {
    target = vpn.suggest(vpns, region, ambiente);
    if (!target) throw new Error(`No hay una VPN de ${region} en esta Mac. Crea la conexión o corre sin VPN con SIN_VPN=1`);
  }
  if (region && target.region && target.region !== String(region).toUpperCase()) {
    throw new Error(`La VPN ${target.nombre} es de ${target.region} y la prueba es de ${region}`);
  }
  if (!target.conectada) {
    log(`VPN: conectando ${target.nombre}…`);
    await vpn.connect(target.nombre);
  }
  const after = (await vpn.list()).vpns.find((item) => vpn.vpnKey(item.nombre) === vpn.vpnKey(target.nombre));
  if (!after?.conectada) throw new Error(`La VPN ${target.nombre} no quedó conectada`);
  const iface = await vpn.routeInterface();
  if (iface && !/^(ppp|utun|ipsec|tun)/i.test(iface)) {
    throw new Error(`La VPN ${target.nombre} está conectada pero el tráfico sale por ${iface}, no por la VPN. Activa "enviar todo el tráfico por la VPN" en Ajustes > VPN`);
  }
  const since = await vpn.connectedSince(after);
  log(`VPN: ${target.nombre} conectada${iface ? ` (el tráfico sale por ${iface})` : ''}; sale por ${vpn.SALIDA_PRUEBAS}`);
  return new VpnGuard({ nombre: target.nombre, id: target.id, region: target.region || region, ambiente: target.ambiente, desde: since, salida: vpn.SALIDA_PRUEBAS, interfaz: iface });
}

// Un emulador toma DNS y rutas de la Mac al arrancar: debe haber arrancado después de la VPN.
async function assertEmulatorAfterVpn(driver, guard) {
  if (!guard?.nombre || !guard.desde || !/^emulator-/.test(driver.serial || '')) return null;
  const uptime = Number((await driver.shell('cat /proc/uptime')).trim().split(/\s+/)[0]);
  if (!Number.isFinite(uptime)) return null;
  const bootedAt = new Date(Date.now() - uptime * 1000);
  if (bootedAt.getTime() < guard.desde.getTime() - 5000) {
    const fmt = (date) => date.toLocaleTimeString('es-MX');
    throw new Error(`El emulador arrancó a las ${fmt(bootedAt)}, antes de conectar la VPN ${guard.nombre} (${fmt(guard.desde)}): sigue usando la red anterior. Ciérralo y vuelve a abrirlo con la VPN ya conectada (adb emu kill)`);
  }
  return bootedAt;
}

module.exports = { ensure, assertEmulatorAfterVpn, VpnGuard };
