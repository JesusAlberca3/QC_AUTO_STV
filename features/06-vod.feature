# language: es
# VOD abre #/vodPlayer desde la ficha. El veredicto usa el elemento de video, la red
# y los reportes de error que el reproductor manda a Bitmovin y Youbora.

Característica: Reproducción de VOD

  Antecedentes:
    Dado que el DevTools de la TV está disponible en el puerto 9226
    Y la página de Claro Video está abierta
    Y estoy en la home
    Y inicio la traza de DevTools
    Y grabo la pantalla

  Escenario: Una película incluida de Películas reproduce
    Cuando navego al menú "Películas"
    Y abro un título incluido
    Y la ficha tiene el botón "Reproducir"
    Y reproduzco el título
    Y espero 5 segundos
    Entonces la ruta contiene "#/vodPlayer"
    Y la reproducción avanza durante 10 segundos
