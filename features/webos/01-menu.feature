# language: es
# Navegación básica por el menú en webOS (mismas teclas CDP que VIDAA).

@webos
Característica: Menú principal en LG webOS

  Antecedentes:
    Dado que el DevTools de la TV está disponible en el puerto 9998
    Y la página de Claro Video está abierta

  Escenario: Navegar por el menú no cierra la app
    Cuando inicio sesión con "qc_hntv_pe@outlook.com"
    Y entro con el primer perfil
    Y paso el tutorial si aparece
    Y navego al menú "Películas"
    Y tomo una captura "peliculas"
    Y navego al menú "Series"
    Y navego al menú "Catálogo"
    Entonces la ruta contiene "#/"
