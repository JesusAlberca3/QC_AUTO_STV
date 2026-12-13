# language: es
# El buscador se usa con el teclado en pantalla, letra por letra, como con el control.

Característica: Buscador de Claro Video

  Antecedentes:
    Dado que el DevTools de la TV está disponible en el puerto 9226
    Y la página de Claro Video está abierta
    Y estoy en la home
    Y inicio la traza de DevTools

  Escenario: El buscador abre sin textos rotos
    Cuando abro el buscador
    Entonces la ruta contiene "#/search"
    Y la pantalla no tiene textos rotos

  Escenario: Buscar un título conocido lo trae en los resultados
    Cuando busco "rocky"
    Entonces la búsqueda trae al menos 1 resultado
    Y la búsqueda trae "Rocky"
    Y las imágenes de la pantalla cargaron

  Escenario: Una búsqueda sin sentido no trae resultados
    Cuando busco "zxqwv"
    Entonces la búsqueda no trae resultados
    Y la pantalla no tiene textos rotos
