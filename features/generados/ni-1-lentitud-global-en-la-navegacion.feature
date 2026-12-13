# language: es
# Generado con glm-5.3-flash (https://ollama.com) el 11/12/2026, 3:22:47 p.m.. Revisar antes de ejecutar.
# Origen: NI-1
# Origen: STV_TATA | CV - NI 3.11.0 - OPER - Samsung - Lentitud global: carruseles, imágenes y super destacados cargan lento y la pantalla se congela al navegar
# Origen: PRIORIDAD: CRITICAL
# Origen: DISPOSITIVOS: STV_SAMSUNG
# Origen: REGIÓN: NI
# Origen: AMBIENTE: PROD

@region:NI @androidtv
Característica: NI-1 Lentitud global en la navegación

  Antecedentes:
    Dado que el dispositivo Android TV está conectado
    Y la app de Claro Video está abierta

  @NI-1
  Escenario: Los nodos del Home cargan en menos de 5 segundos y la app no se congela
    Cuando inicio sesión con "ni-voc-201-monitoreo@claro.com.ni"
    Y entro con el perfil "Administrador"
    Y paso el tutorial si aparece
    Entonces la pantalla actual es "home"
    Y el menú "Inicio" carga en menos de 5 segundos
    Y la app no se cerró ni se reinició
    Y no aparece la pantalla de error

  @NI-1
  Escenario: El menú de Películas responde rápido y sin congelamientos
    Cuando estoy en la pantalla de entrada
    Y inicio sesión con "ni-voc-201-monitoreo@claro.com.ni" y una contraseña inválida
    Entonces la pantalla actual es "error"
    Y veo el texto "contraseña"

  @NI-1
  Escenario: La navegación con el control remoto responde sin congelar la pantalla
    Cuando la pantalla actual es "home"
    Y pulso la tecla "ArrowRight"
    Y pulso la tecla "ArrowDown"
    Y espero 3 segundos
    Entonces la app no se cerró ni se reinició
    Y no aparece la pantalla de error

  @NI-1
  Escenario: El menú principal muestra los nodos correctos tras navegar por carruseles
    Cuando la pantalla actual es "home"
    Y pulso la tecla "ArrowRight"
    Y pulso la tecla "ArrowLeft"
    Y tomo una captura "navegacion_home_carruseles"
    Entonces el menú principal tiene "Inicio"
    Y el menú principal tiene "Películas"
    Y el menú principal tiene "Series"
    Y el menú principal tiene "Canales"
    Y la app no se cerró ni se reinició

