# language: es
Característica: Prueba desde el panel en Android TV

  Antecedentes:
    Dado que el dispositivo Android TV está conectado
    Y la app de Claro Video está abierta

  Escenario: Login y recorrido del menú
    Cuando inicio sesión con "qc_hntv_mx@outlook.com"
    Y entro con el perfil "Administrador"
    Y paso el tutorial si aparece
    Entonces la pantalla actual es "home"
    Cuando navego al menú "Películas"
    Y pulso la tecla "ArrowDown"
    Y pulso la tecla "ArrowRight"
    Y tomo una captura "peliculas"
    Y navego al menú "Series"
    Entonces el menú principal tiene "Canales"
