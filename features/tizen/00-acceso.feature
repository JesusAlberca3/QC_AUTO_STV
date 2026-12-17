# language: es
# Smoke de acceso en Samsung Tizen. La dirección del DevTools sale del panel / TV_CDP
# (http://127.0.0.1:PUERTO tras sdb / Debug as). Requiere Tizen Studio + certificado. No pongas la contraseña aquí.

@tizen
Característica: Acceso a Claro Video en Samsung Tizen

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
