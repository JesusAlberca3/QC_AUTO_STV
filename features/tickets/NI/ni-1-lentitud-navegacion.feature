# language: es
# Ticket NI-1 (STV_TATA | CV - NI 3.11.0 - OPER - Samsung - Lentitud global).
# El ticket es de Samsung; aquí se valida el mismo síntoma en Android TV 3.11.0 con la VPN de Nicaragua.
# El escenario describe el RESULTADO ESPERADO: si falla, la falla del ticket se reproduce.
# Umbral de 5 s por nodo: ajustar si operación define otro.

@region:NI @androidtv
Característica: NI-1 Lentitud global en la navegación

  Antecedentes:
    Dado que el dispositivo Android TV está conectado
    Y la app de Claro Video está abierta

  @NI-1
  Escenario: Los nodos del Home cargan en menos de 5 segundos y la app no se congela
    Cuando inicio sesión con "ni-voc-201-monitoreo@claro.com.ni"
    Y entro con el perfil "Administrador"
    Y paso el tutorial si aparece
    Entonces la pantalla actual es "home"
    Y el menú "Películas" carga en menos de 5 segundos
    Y el menú "Series" carga en menos de 5 segundos
    Y el menú "Inicio" carga en menos de 5 segundos
    Y no aparece la pantalla de error
    Y la app no se cerró ni se reinició
