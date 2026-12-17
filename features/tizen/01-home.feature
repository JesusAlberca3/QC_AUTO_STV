# language: es
# Portado desde webOS/VIDAA. Menús con alias: Claro TV / TV en vivo / Canales.

@tizen
Característica: Home en Samsung Tizen

  Antecedentes:
    Dado que el DevTools de la TV está disponible
    Y la página de Claro Video está abierta
    Y estoy en la home
    Y inicio la traza de DevTools

  Escenario: La home carga sin textos rotos ni imágenes faltantes
    Entonces la ruta contiene "#/home"
    Y la pantalla no tiene textos rotos
    Y las imágenes de la pantalla cargaron

  Escenario: El menú principal tiene todos sus nodos
    Entonces el menú principal tiene "Inicio"
    Y el menú principal tiene "Claro TV"
    Y el menú principal tiene "Películas"
    Y el menú principal tiene "Series"
    Y el menú principal tiene "Mis contenidos"

  Escenario: Series carga sin textos rotos y su primera ficha está completa
    Cuando navego al menú "Series"
    Y espero 3 segundos
    Entonces la pantalla no tiene textos rotos
    Y las imágenes de la pantalla cargaron
    Cuando abro el primer título de la sección
    Entonces la ficha tiene título, año, duración, clasificación y sinopsis
