# language: es
# Smoke mínimo LG webOS. Requiere Developer Mode, .ipk de desarrollo e inspector en el puerto 9998.
# La contraseña se toma de TV_PASSWORD / cuenta del panel; nunca se escribe aquí.

@webos
Característica: Acceso a Claro Video en LG webOS

  Antecedentes:
    Dado que el DevTools de la TV está disponible en el puerto 9998
    Y la página de Claro Video está abierta

  Escenario: Inicio de sesión, perfil y tutorial
    Cuando inicio sesión con "qc_hntv_pe@outlook.com"
    Y entro con el primer perfil
    Y paso el tutorial si aparece
    Entonces la ruta contiene "#/home"
