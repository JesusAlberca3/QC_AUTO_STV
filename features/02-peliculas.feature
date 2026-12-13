# language: es
# Las fichas se guardan en knowledge/fichas.json con título, datos, botones y precios.
# Si un precio cambia entre corridas, la ficha queda marcada con priceChanged.

Característica: Fichas y precios de Películas

  Antecedentes:
    Dado que el DevTools de la TV está disponible en el puerto 9226
    Y la página de Claro Video está abierta
    Y estoy en la home
    Y inicio la traza de DevTools

  Escenario: La sección Películas carga sin textos rotos ni imágenes faltantes
    Cuando navego al menú "Películas"
    Y espero 3 segundos
    Entonces la pantalla no tiene textos rotos
    Y las imágenes de la pantalla cargaron

  Escenario: La primera ficha de Películas está completa
    Cuando navego al menú "Películas"
    Y abro el primer título de la sección
    Entonces la ficha tiene título, año, duración, clasificación y sinopsis
    Y la pantalla no tiene textos rotos

  Escenario: Las primeras fichas de Películas tienen datos y precio o acceso
    Cuando navego al menú "Películas"
    Y reviso las fichas de los primeros 5 títulos
