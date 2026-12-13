# language: es
# Origen: correo "tickets de los issues reportados para las versiones 3.11 en ambiente PROD
# de Android TV, LG y Samsung, durante las sesiones conjuntas con Tata". Solo la sección Android TV.
# Cada escenario describe el RESULTADO ESPERADO: si falla en una verificación (Entonces), la falla
# se replicó en QC; si pasa, no se replicó en QC aunque Operación sí la reportó.
# @ticket:ADTV-PE-0N es provisional hasta tener la clave de Jira que crea el agente de tickets.
# Menú de Perú en Android TV (con VPN PE_PROD, cuenta qc_hntv_pe): Catálogo, Películas, Series, Alquiler,
# Premium, TV en vivo, Mis contenidos, y Claro Sports / Kids / perfil solo con ícono. No hay "Inicio" ni "Canales".

@androidtv @region:PE @ambiente:PROD @origen:operacion @version:3.11.0
Característica: PE · Android TV 3.11 PROD · issues de las sesiones conjuntas con Tata

  Antecedentes:
    Dado que el dispositivo Android TV está conectado
    Y la app de Claro Video está abierta
    Y inicio sesión con "qc_hntv_pe@outlook.com"
    Y entro con el primer perfil
    Y paso el tutorial si aparece

  @ticket:ADTV-PE-01 @vod @trickplay
  Esquema del escenario: VOD · la miniatura del trickplay aparece al adelantar "<titulo>"
    Cuando busco "<titulo>"
    Y abro el título "<titulo>"
    Y reproduzco el título
    Y la reproducción avanza durante 10 segundos
    Y adelanto el video 3 veces
    Entonces veo la miniatura del trickplay

    Ejemplos:
      | titulo                |
      | El Mofles en Acapulco |
      | Juntos y libres       |

  @ticket:ADTV-PE-02 @vod @renta
  Escenario: VOD · la renta usa un solo término (rentar o alquilar) en todo el flujo
    Cuando abro un título de renta
    Y tomo una captura "ficha-de-renta"
    Y abro la pantalla de pago sin confirmar
    Entonces los textos no mezclan "rentar" y "alquilar"

  @ticket:ADTV-PE-03 @live @control
  Escenario: LIVE · OK abre el menú de opciones como en el STB y no pausa el canal
    Cuando entro a TV en vivo
    Y sintonizo el canal "5"
    Y la reproducción avanza durante 5 segundos
    Y pulso la tecla "Enter"
    Entonces veo el menú de opciones del reproductor
    Y la reproducción avanza durante 5 segundos

  @ticket:ADTV-PE-04 @live @textos
  Escenario: LIVE · Canal 5 · las opciones de idioma no muestran llaves sin traducir
    Cuando entro a TV en vivo
    Y sintonizo el canal "5"
    Y abro las opciones de idioma del reproductor
    Entonces no veo llaves sin traducir

  @ticket:ADTV-PE-05 @live
  Escenario: LIVE · Canal 5 · aparece el botón Reiniciar
    Cuando entro a TV en vivo
    Y sintonizo el canal "5"
    Y abro las opciones del reproductor
    Entonces veo el texto "Reiniciar"

  @ticket:ADTV-PE-06 @live @trickplay
  Escenario: LIVE · Canal 83 · la miniatura del trickplay aparece al retroceder
    Cuando entro a TV en vivo
    Y sintonizo el canal "83"
    Y retrocedo el video 3 veces
    Entonces veo la miniatura del trickplay

  @ticket:ADTV-PE-07 @live @intermitente
  Escenario: LIVE · desde un programa pasado, "Ir al en vivo" vuelve al canal sin error
    Cuando entro a TV en vivo
    Y sintonizo el canal "5"
    Y reproduzco un programa pasado desde la guía
    Y elijo "Ir al en vivo"
    Entonces la reproducción avanza durante 10 segundos
    Y no veo el texto "no disponible"

  @ticket:ADTV-PE-08 @navegacion @crash
  Escenario: Navegar por el menú no cierra la app
    Cuando navego al menú "Películas"
    Y navego al menú "Series"
    Y navego al menú "Alquiler"
    Y navego al menú "Premium"
    Y navego al menú "TV en vivo"
    Y espero 15 segundos
    Y tomo una captura "tv-en-vivo"
    Y navego al menú "Mis contenidos"
    Y navego al menú "Catálogo"
    Y navego al menú "Alquiler"
    Y navego al menú "Catálogo"
    Entonces la app no se cerró ni se reinició
    Y no aparece la pantalla de error
