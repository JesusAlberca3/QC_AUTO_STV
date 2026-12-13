# language: es
# Claro TV abre el reproductor en vivo (#/livePlayer) con el último canal visto.
# "inicio la traza de DevTools" también empieza el HAR de la red.
# La reproducción se juzga con el elemento de video (tiempo y cuadros) y con 5 zonas de píxeles.

Característica: Reproducción en vivo de Claro TV

  Antecedentes:
    Dado que el DevTools de la TV está disponible en el puerto 9226
    Y la página de Claro Video está abierta
    Y estoy en la home
    Y inicio la traza de DevTools
    Y grabo la pantalla

  Escenario: Al entrar a Claro TV el canal reproduce
    Cuando navego al menú "Claro TV"
    Y espero 4 segundos
    Entonces la ruta contiene "#/livePlayer"
    Y la reproducción avanza durante 8 segundos

  Escenario: El canal 56 reproduce
    Cuando navego al menú "Claro TV"
    Y sintonizo el canal "56"
    Y espero 4 segundos
    Entonces la reproducción avanza durante 8 segundos
