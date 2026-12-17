# language: es
# Live: el feature pide "Claro TV"; en otras regiones el nodo puede verse como TV en vivo o Canales.

@tizen
Característica: Reproducción en vivo de Claro TV en Samsung Tizen

  Antecedentes:
    Dado que el DevTools de la TV está disponible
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
