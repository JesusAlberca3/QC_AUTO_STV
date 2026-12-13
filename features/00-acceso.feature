# language: es
# Matriz: stv-010, stv-011, stv-013, stv-014.
# La contraseña se toma de la variable TV_PASSWORD; nunca se escribe en el feature.

Característica: Acceso a Claro Video

  Antecedentes:
    Dado que el DevTools de la TV está disponible en el puerto 9226
    Y la página de Claro Video está abierta
    Y inicio la traza de DevTools

  Escenario: Una contraseña inválida es rechazada
    Dado estoy en la pantalla de entrada
    Cuando inicio sesión con "qc_hntv_ar@outlook.com" y una contraseña inválida

  Escenario: Inicio de sesión, perfil y tutorial
    Cuando inicio sesión con "qc_hntv_ar@outlook.com"
    Y entro con el perfil "adminARG"
    Y paso el tutorial si aparece
    Entonces la ruta contiene "#/home"
    Y el tutorial muestra su video
