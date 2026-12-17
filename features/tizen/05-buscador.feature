# language: es
# Portado desde features/webos/05-buscador.feature.

@tizen
Característica: Buscador de Claro Video en Samsung Tizen

  Antecedentes:
    Dado que el DevTools de la TV está disponible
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
