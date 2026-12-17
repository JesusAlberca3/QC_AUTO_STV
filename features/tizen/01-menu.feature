# language: es
# Navegación rápida por el menú (humo). Suite completa de home: 01-home.feature.

@tizen
Característica: Menú principal en Samsung Tizen

  Antecedentes:
    Dado que el DevTools de la TV está disponible
    Y la página de Claro Video está abierta

  Escenario: Navegar por el menú no cierra la app
    Cuando inicio sesión con "qc_hntv_ar@outlook.com"
    Y entro con el primer perfil
    Y paso el tutorial si aparece
    Y navego al menú "Películas"
    Y tomo una captura "peliculas"
    Y navego al menú "Series"
    Y navego al menú "Claro TV"
    Entonces la ruta contiene "#/"
