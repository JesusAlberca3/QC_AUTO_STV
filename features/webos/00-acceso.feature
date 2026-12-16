# language: es
# Smoke de acceso en LG webOS. La dirección del DevTools sale del panel / TV_CDP
# (http://IP:9998 o http://localhost:PUERTO si usas ares-inspect). No pongas la contraseña aquí.

@webos
Característica: Acceso a Claro Video en LG webOS

  Antecedentes:
    Dado que el DevTools de la TV está disponible
    Y la página de Claro Video está abierta
    Y inicio la traza de DevTools

  Escenario: Una contraseña inválida es rechazada
    Dado estoy en la pantalla de entrada
    Cuando inicio sesión con "qc_hntv_ar@outlook.com" y una contraseña inválida

  Escenario: Inicio de sesión, perfil y tutorial
    Cuando inicio sesión con "qc_hntv_ar@outlook.com"
    Y entro con el primer perfil
    Y paso el tutorial si aparece
    Entonces la ruta contiene "#/home"
    Y el tutorial muestra su video
