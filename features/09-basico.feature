# language: es
# Smoke de Claro Video contra el DevTools de la Hisense, puerto 9226.
# Cada escenario guarda trace.json (traza de Chrome) en artifacts/.
# Los puntos viven en knowledge/catalog.json.
# Para sumar un punto estable desde la pantalla actual:
#   Y el texto "Inicio" queda como punto "inicio"

Característica: Smoke de Claro Video en Hisense VIDAA

  Antecedentes:
    Dado que el DevTools de la TV está disponible en el puerto 9226
    Y la página de Claro Video está abierta
    Y estoy en la home
    Y inicio la traza de DevTools

  Escenario: La aplicación responde en home
    Entonces la página tiene título
    Y la dirección contiene "clarovideo"
    Y la ruta contiene "#/home"

  Escenario: El menú principal está en el catálogo
    Entonces el punto de conocimiento "inicio" es visible
    Y el punto de conocimiento "claro-tv" es visible
    Y el punto de conocimiento "peliculas" es visible
    Y el punto de conocimiento "series" es visible

  Escenario: La home alimenta la base de conocimiento
    Cuando actualizo el conocimiento de la pantalla "home"
    Entonces la pantalla "home" está presente
