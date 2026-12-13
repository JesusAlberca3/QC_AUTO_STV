# language: es
# Android TV (com.amx.atv). Matriz: stv-010, stv-011, stv-013, stv-014.
# La contraseña se toma de la variable TV_PASSWORD; nunca se escribe en el feature.
# "estoy en la pantalla de entrada" borra los datos de la app para empezar sin sesión.

Característica: Acceso a Claro Video en Android TV

  Antecedentes:
    Dado que el dispositivo Android TV está conectado
    Y la app de Claro Video está abierta

  Escenario: Una contraseña inválida es rechazada
    Dado estoy en la pantalla de entrada
    Cuando inicio sesión con "qc_hntv_mx@outlook.com" y una contraseña inválida

  Escenario: Inicio de sesión, perfil y tutorial
    Cuando inicio sesión con "qc_hntv_mx@outlook.com"
    Y entro con el perfil "Administrador"
    Y paso el tutorial si aparece
    Entonces la pantalla actual es "home"
    Y el menú principal tiene "Películas"
    Y el menú principal tiene "Series"
    Y el tutorial muestra su video

  Escenario: Navegación por el menú principal
    Dado estoy en la home
    Cuando navego al menú "Películas"
    Y navego al menú "Series"
    Y navego al menú "Inicio"
    Entonces la pantalla actual es "home"
