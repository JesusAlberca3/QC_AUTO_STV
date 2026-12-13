STV_TATA | CV - PE 3.11.0 - OPE - Hisense - Live TV - No se encuentra disponible la reproducción de canales en vivo

PRIORIDAD: CRITICAL
DISPOSITIVOS: STV_HISENSE
REGIÓN: PE
AMBIENTE: PROD
VERSIÓN APP: 3.11.0
S.O.: VIDAA
CUENTA: qc_hntv_pe@outlook.com

Description=>

Se reporta que no se encuentra disponible la reproducción de contenido Live TV en la aplicación Claro Video para dispositivos Hisense con sistema operativo VIDAA.

Análisis de traza: Al seleccionar los canales América TV (APPDATETV), ATV+ y Claro Sports HD, la aplicación obtiene correctamente la información de cada canal (peticiones #303, #363 y #754). Sin embargo, el archivo principal del video del canal es rechazado por el dispositivo: la aplicación intenta descargarlo 12 veces por canal sin éxito (América TV de #313 a #346, ATV+ de #368 a #382 y Claro Sports HD de #765 a #780), y el reproductor registra el error "No se pudo cargar el video" en cada canal (#349, #353, #383, #387, #781 y #784). El canal se queda cargando y no inicia la reproducción.

Evidencia visual: Pendiente.
Traza: https://drive.google.com/file/d/177wKREnn2sp3jnxWsb13MlyXLqpzU_nn/view?usp=share_link

STEP BY STEP:

1. Ingresar a la aplicación Claro Video.
2. Iniciar sesión con una cuenta válida.
3. Acceder a la sección Live TV.
4. Seleccionar un canal disponible.
5. Intentar iniciar la reproducción.

RESULTADO OBTENIDO:

No se consigue iniciar la reproducción de contenido Live TV.

RESULTADO ESPERADO:

La aplicación debe permitir acceder e iniciar correctamente la reproducción de los canales Live TV disponibles.

---

STV_TATA | CV - PE 3.11.0 - OPE - Hisense - Navegación - No se muestran los contenidos en el nodo Mis contenidos

PRIORIDAD: CRITICAL
DISPOSITIVOS: STV_HISENSE
REGIÓN: PE
AMBIENTE: PROD
VERSIÓN APP: 3.11.0
S.O.: VIDAA
CUENTA: qc_hntv_pe@outlook.com

Description=>

Se reporta que, al ingresar al nodo Mis contenidos en la aplicación Claro Video para dispositivos Hisense con sistema operativo VIDAA, no se muestran los contenidos de sus secciones (Seguir viendo, Mis favoritos, Mis alquileres y Mi lista).

Análisis de traza: El nodo Mis contenidos se muestra en el menú y se carga su estructura con seis carruseles: Seguir viendo, Mis favoritos, Mis grabaciones, Por grabar, Mis alquileres y Mi lista (peticiones #41 y #811). Sin embargo, al ingresar al nodo la aplicación solo consulta el carrusel de Mis grabaciones (#815) y muestra una imagen genérica (#813). En ningún momento se solicitan los contenidos de Seguir viendo, Mis favoritos, Mis alquileres ni Mi lista, aun cuando en la misma sesión se rentó una película (#506), que debería aparecer en Mis alquileres.

Evidencia visual: Pendiente.
Traza: https://drive.google.com/file/d/177wKREnn2sp3jnxWsb13MlyXLqpzU_nn/view?usp=share_link

STEP BY STEP:

1. Ingresar a la aplicación Claro Video.
2. Iniciar sesión con una cuenta válida.
3. Rentar o reproducir un contenido.
4. Acceder al nodo Mis contenidos.
5. Revisar los carruseles Seguir viendo, Mis alquileres y Mi lista.

RESULTADO OBTENIDO:

Los carruseles del nodo Mis contenidos no muestran contenido.

RESULTADO ESPERADO:

La aplicación debe mostrar en cada carrusel de Mis contenidos los contenidos correspondientes a la cuenta.

---

STV_TATA | CV - PE 3.11.0 - OPE - Hisense - Reproducción - No se reproduce contenido VOD de AddOn

PRIORIDAD: CRITICAL
DISPOSITIVOS: STV_HISENSE
REGIÓN: PE
AMBIENTE: PROD
VERSIÓN APP: 3.11.0
S.O.: VIDAA
CUENTA: qc_hntv_pe@outlook.com

Description=>

Se reporta que no es posible reproducir contenido VOD del AddOn ATRESplayer en la aplicación Claro Video para dispositivos Hisense con sistema operativo VIDAA, aun contando con la suscripción activa.

Análisis de traza: Se seleccionó el contenido "Juntos y libres" del AddOn ATRESplayer (petición #883), y la consulta de compra confirma que la cuenta tiene acceso al contenido (#887). Al seleccionar Reproducir (#898), la aplicación comienza a cargar el contenido (#904 y #913), pero el reproductor registra un error indicando que el sistema de protección del video no es compatible con el dispositivo (#920 y #922), seguido de "No se pudo iniciar la reproducción" (#925). Como referencia, en la misma sesión el contenido "El Mofles en Acapulco" del AddOn Picardía Nacional, que no utiliza ese sistema de protección, sí inició la reproducción (#661 y #690).

Evidencia visual: Pendiente.
Traza: https://drive.google.com/file/d/177wKREnn2sp3jnxWsb13MlyXLqpzU_nn/view?usp=share_link

STEP BY STEP:

1. Ingresar a la aplicación Claro Video.
2. Iniciar sesión con una cuenta con el AddOn ATRESplayer activo.
3. Acceder al AddOn ATRESplayer.
4. Seleccionar una película o serie del AddOn.
5. Seleccionar Reproducir.

RESULTADO OBTENIDO:

No se consigue iniciar la reproducción del contenido del AddOn.

RESULTADO ESPERADO:

La aplicación debe permitir reproducir correctamente el contenido de los AddOns activos en la cuenta.

---

STV_TATA | CV - PE 3.11.0 - OPE - Hisense - Reproducción - No se reproduce contenido VOD de catálogo

PRIORIDAD: CRITICAL
DISPOSITIVOS: STV_HISENSE
REGIÓN: PE
AMBIENTE: PROD
VERSIÓN APP: 3.11.0
S.O.: VIDAA
CUENTA: qc_hntv_pe@outlook.com

Description=>

Se reporta que no es posible reproducir películas ni series del catálogo incluido en la suscripción de Claro Video en dispositivos Hisense con sistema operativo VIDAA.

Análisis de traza: La traza adjunta no incluye un intento de reproducción de contenido de catálogo, por lo que se requiere adjuntar una traza específica. Como referencia, en la misma sesión los contenidos VOD que utilizan el sistema de protección de video (renta #516 y AddOn ATRESplayer #898) terminan en un error del reproductor indicando que ese sistema no es compatible con el dispositivo (#538, #540, #920 y #922), seguido de "No se pudo iniciar la reproducción" (#543 y #925).

Evidencia visual: Pendiente.
Traza: Pendiente de captura específica de catálogo. Referencia: https://drive.google.com/file/d/177wKREnn2sp3jnxWsb13MlyXLqpzU_nn/view?usp=share_link

STEP BY STEP:

1. Ingresar a la aplicación Claro Video.
2. Iniciar sesión con una cuenta válida.
3. Acceder al nodo Películas o Series.
4. Seleccionar un contenido incluido en la suscripción.
5. Seleccionar Reproducir.

RESULTADO OBTENIDO:

No se consigue iniciar la reproducción del contenido de catálogo.

RESULTADO ESPERADO:

La aplicación debe permitir reproducir correctamente el contenido de catálogo incluido en la suscripción.

---

STV_TATA | CV - PE 3.11.0 - OPE - Hisense - Transacción - No se reproduce el contenido después de rentar

PRIORIDAD: CRITICAL
DISPOSITIVOS: STV_HISENSE
REGIÓN: PE
AMBIENTE: PROD
VERSIÓN APP: 3.11.0
S.O.: VIDAA
CUENTA: qc_hntv_pe@outlook.com

Description=>

Se reporta que, después de realizar la renta de un contenido en la aplicación Claro Video para dispositivos Hisense con sistema operativo VIDAA, la renta se completa correctamente pero el contenido rentado no se reproduce.

Análisis de traza: Se rentó la película "Al Borde del Abismo: Atrapados en la Cima" (S/10.90, petición #476). El proceso de compra se completa correctamente (#478, #499 y #506), y la consulta posterior confirma que el contenido quedó como adquirido (#566). Al seleccionar Reproducir (#516), la aplicación comienza a cargar la película (#524 y #530), pero el reproductor registra un error indicando que el sistema de protección del video no es compatible con el dispositivo (#538 y #540), seguido de "No se pudo iniciar la reproducción" (#543). Se repitió el intento de reproducción con el mismo resultado (#571).

Evidencia visual: Pendiente.
Traza: https://drive.google.com/file/d/177wKREnn2sp3jnxWsb13MlyXLqpzU_nn/view?usp=share_link

STEP BY STEP:

1. Ingresar a la aplicación Claro Video.
2. Iniciar sesión con una cuenta con método de pago.
3. Seleccionar un contenido de renta.
4. Completar la renta del contenido.
5. Seleccionar Reproducir.

RESULTADO OBTENIDO:

La renta se completa, pero el contenido rentado no inicia la reproducción.

RESULTADO ESPERADO:

La aplicación debe permitir reproducir el contenido inmediatamente después de completar la renta.

---

STV_TATA | CV - PE 3.11.0 - OPE - Hisense - Navegación - Pantalla negra con botón Aceptar en el tutorial

PRIORIDAD: CRITICAL
DISPOSITIVOS: STV_HISENSE
REGIÓN: PE
AMBIENTE: PROD
VERSIÓN APP: 3.11.0
S.O.: VIDAA
CUENTA: qc_hntv_pe@outlook.com

Description=>

Se reporta que, al iniciar sesión y seleccionar el perfil en la aplicación Claro Video para dispositivos Hisense con sistema operativo VIDAA, la pantalla del tutorial se muestra en negro, sin video, con únicamente el botón Aceptar.

Análisis de traza: La aplicación descarga correctamente la configuración del tutorial para Perú, que indica los videos que deben mostrarse (petición #2). Después del inicio de sesión (#30 y #189) y de la selección de perfil (#31 y #130), no se registra ninguna descarga de los videos del tutorial. La pantalla queda en negro hasta que se presiona Aceptar.

Evidencia visual: Pendiente.
Traza: https://drive.google.com/file/d/177wKREnn2sp3jnxWsb13MlyXLqpzU_nn/view?usp=share_link

STEP BY STEP:

1. Ingresar a la aplicación Claro Video.
2. Iniciar sesión con una cuenta válida.
3. Seleccionar un perfil.
4. Observar la pantalla del tutorial.

RESULTADO OBTENIDO:

La pantalla del tutorial se muestra en negro con únicamente el botón Aceptar.

RESULTADO ESPERADO:

La aplicación debe mostrar correctamente el video del tutorial.

---

STV_TATA | CV - PE 3.11.0 - OPE - Hisense - Live TV - Desempeño lento en la carga de la EPG

PRIORIDAD: CRITICAL
DISPOSITIVOS: STV_HISENSE
REGIÓN: PE
AMBIENTE: PROD
VERSIÓN APP: 3.11.0
S.O.: VIDAA
CUENTA: qc_hntv_pe@outlook.com

Description=>

Se reporta un desempeño lento al cargar y navegar la guía de programación (EPG) en la aplicación Claro Video para dispositivos Hisense con sistema operativo VIDAA.

Análisis de traza: Al cargar la guía, la aplicación solicita la programación de 7 días al mismo tiempo (peticiones #265 a #271), y cada una tarda entre 6.3 y 11.1 segundos en responder. La lista de canales se descarga cuatro veces con la misma información (#96, #299, #326 y #750), con tiempos que van de 0.3 a 4.8 segundos. En la misma navegación se observan otras consultas lentas: la lista de canales bloqueados tarda 8.5 segundos (#47), la información de canales contratados llega a tardar 6.8 segundos (#810) y 5.2 segundos (#788), y la información del último canal visto tarda entre 1.2 y 1.6 segundos cada vez (#301, #362 y #752).

Evidencia visual: Pendiente.
Traza: https://drive.google.com/file/d/177wKREnn2sp3jnxWsb13MlyXLqpzU_nn/view?usp=share_link

STEP BY STEP:

1. Ingresar a la aplicación Claro Video.
2. Iniciar sesión con una cuenta válida.
3. Acceder a la sección Live TV.
4. Abrir la guía de programación (EPG).
5. Navegar entre canales y horarios.

RESULTADO OBTENIDO:

La EPG tarda en cargar y la navegación presenta demoras.

RESULTADO ESPERADO:

La EPG debe cargar y permitir la navegación de forma fluida.

---

STV_TATA | CV - PE 3.11.0 - OPE - Hisense - Navegación - No se muestran las chapitas en los contenidos de Crunchyroll

PRIORIDAD: CRITICAL
DISPOSITIVOS: STV_HISENSE
REGIÓN: PE
AMBIENTE: PROD
VERSIÓN APP: 3.11.0
S.O.: VIDAA
CUENTA: qc_hntv_pe@outlook.com

Description=>

Se reporta que los contenidos del AddOn Crunchyroll no muestran su chapita (identificador del AddOn) en los carruseles de la aplicación Claro Video para dispositivos Hisense con sistema operativo VIDAA, a diferencia de los contenidos de otros AddOns.

Análisis de traza: Los carruseles se cargan con contenidos de Crunchyroll correctamente identificados como del proveedor Crunchyroll (peticiones #74, #164 y #193), y la imagen de la chapita de Crunchyroll se encuentra disponible en los recursos de la aplicación (#4). Sin embargo, en la configuración de chapitas por proveedor para Perú (#1) no existe una entrada para Crunchyroll; sí existen para otros AddOns como HBO, Universal+, Edye, Picardía Nacional, MGM+, ATRESplayer y Sony One. Por esta razón, los contenidos de Crunchyroll se muestran sin chapita.

Evidencia visual: Pendiente.
Traza: https://drive.google.com/file/d/177wKREnn2sp3jnxWsb13MlyXLqpzU_nn/view?usp=share_link

STEP BY STEP:

1. Ingresar a la aplicación Claro Video.
2. Iniciar sesión con una cuenta válida.
3. Navegar a un carrusel con contenidos de Crunchyroll.
4. Revisar la chapita de los contenidos.
5. Comparar con contenidos de otros AddOns.

RESULTADO OBTENIDO:

Los contenidos de Crunchyroll no muestran chapita.

RESULTADO ESPERADO:

Los contenidos de Crunchyroll deben mostrar la chapita correspondiente al AddOn, igual que el resto de los AddOns.

---

STV_TATA | CV - PE 3.11.0 - OPE - Hisense - Navegación - Bajo desempeño en el Home, carga lenta de imágenes y respuesta tardía al control remoto

PRIORIDAD: CRITICAL
DISPOSITIVOS: STV_HISENSE
REGIÓN: PE
AMBIENTE: PROD
VERSIÓN APP: 3.11.0
S.O.: VIDAA
CUENTA: qc_hntv_pe@outlook.com

Description=>

Se reporta un bajo desempeño al navegar el Home de la aplicación Claro Video en dispositivos Hisense con sistema operativo VIDAA: las imágenes de los carruseles tardan en mostrarse y la aplicación responde con demora a las acciones del control remoto, moviéndose varios segundos después de presionar un botón.

Análisis de traza: Al cargar el Home por primera vez, la aplicación realiza 132 solicitudes en 20 segundos, de las cuales 79 corresponden a la información de carruseles (peticiones #48 a #167, entre 13:39:38 y 13:39:54); 19 de ellas tardan más de 1 segundo y la más lenta 2.1 segundos. Las imágenes del Home se cargan de forma progresiva durante casi 10 segundos (#79 a #145) y todo el contenido termina de cargar a los 20.6 segundos. Además, varias imágenes que se muestran en pantalla se descargan en resolución 4K, muy superior a la de la pantalla de la aplicación (1920x1080): el banner de Universal+ pesa 935 KB (3840x2160, #82), el de Claro Sports 650 KB (3840x2160, #259), el de Plim Plim 251 KB (3840x2160, #84), y la imagen horizontal de un contenido llega a pesar 3.2 MB (3840x2194, #891) y tardar 3.8 segundos. Las imágenes de vista previa de la barra de progreso también son de gran tamaño: 2.6 MB (#526) y 1 MB (#908). El procesamiento de estas imágenes de gran tamaño coincide con la lentitud en la carga del Home y en la respuesta a la navegación.

Evidencia visual: Pendiente.
Traza: https://drive.google.com/file/d/177wKREnn2sp3jnxWsb13MlyXLqpzU_nn/view?usp=share_link

STEP BY STEP:

1. Ingresar a la aplicación Claro Video.
2. Iniciar sesión con una cuenta válida.
3. Seleccionar un perfil y esperar la carga del Home.
4. Navegar con el control remoto entre el banner principal y los carruseles.
5. Observar la carga de imágenes y el tiempo de respuesta después de presionar los botones.

RESULTADO OBTENIDO:

Las imágenes del Home tardan en mostrarse y la aplicación responde varios segundos después de presionar los botones del control remoto.

RESULTADO ESPERADO:

El Home debe cargar sus imágenes de forma ágil y la navegación debe responder de inmediato a las acciones del control remoto.
