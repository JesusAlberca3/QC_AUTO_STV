# language: es
# Portado desde features/08-renta.feature (VIDAA). Genera una renta real: requiere TV_PAGO=1.

@webos
Característica: Renta y reproducción del contenido rentado en LG webOS

  Antecedentes:
    Dado que el DevTools de la TV está disponible
    Y la página de Claro Video está abierta
    Y estoy en la home
    Y inicio la traza de DevTools
    Y grabo la pantalla

  Escenario: Rentar un título y reproducirlo inmediatamente
    Cuando abro un título de renta
    Entonces la ficha muestra un precio
    Cuando rento el título
    Y reproduzco el título
    Y espero 5 segundos
    Entonces la reproducción avanza durante 10 segundos
