STV_TATA | CV - AR 3.11.0 - OPE - Hisense - Live TV - No se encuentra disponible la reproducción de canales en vivo

PRIORIDAD: CRITICAL
DISPOSITIVOS: STV_HISENSE
REGIÓN: AR
AMBIENTE: PROD
VERSIÓN APP: 3.11.0
S.O.: VIDAA
CUENTA: qc_hntv_ar@outlook.com

Description=>

Se reporta que no se encuentra disponible la reproducción de contenido Live TV en la aplicación Claro Video para dispositivos Hisense con sistema operativo VIDAA.

Análisis de traza: Al seleccionar los canales NET TV y TyC Sports 2, la aplicación obtiene correctamente la información del canal (peticiones #181 y #245) y logra descargar los archivos iniciales del video (#191, #215 y #217). Sin embargo, los fragmentos de video y audio que permiten la reproducción son rechazados por el dispositivo: se observan intentos repetidos de descarga del mismo contenido (NET TV de #216 a #236; TyC Sports 2 de #256 a #525) y el reproductor registra un error de reproducción en cada intento (#237, #274 y #530). El canal se queda cargando y no inicia la reproducción.

Evidencia visual: Pendiente.
Traza: https://drive.google.com/file/d/1_jiK8Of0Z1Ey3GQYkdefR_jKhENXKNbs/view?usp=share_link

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

STV_TATA | CV - AR 3.11.0 - OPE - Hisense - Navegación - No se muestra el nodo Mis contenidos

PRIORIDAD: CRITICAL
DISPOSITIVOS: STV_HISENSE
REGIÓN: AR
AMBIENTE: PROD
VERSIÓN APP: 3.11.0
S.O.: VIDAA
CUENTA: qc_hntv_ar@outlook.com

Description=>

Se reporta que el nodo Mis contenidos no se muestra en el menú principal de la aplicación Claro Video para dispositivos Hisense con sistema operativo VIDAA, por lo que no es posible acceder a Mis alquileres, Continuar viendo, Mi lista, Mis canales favoritos ni Recordatorios.

Análisis de traza: Al iniciar sesión, la aplicación carga el contenido de los nodos Inicio, Claro TV, Películas, Series y Kids (peticiones #3 a #9), e incluso el Mis contenidos de la sección Kids (#9). En ningún momento de la sesión se solicita el nodo Mis contenidos del perfil principal. Al revisar la configuración de menú de la región Argentina, el nodo Mis contenidos existe, pero está configurado como no visible, por lo que la aplicación no lo presenta en el menú.

Evidencia visual: Pendiente.
Traza: https://drive.google.com/file/d/1_jiK8Of0Z1Ey3GQYkdefR_jKhENXKNbs/view?usp=share_link

STEP BY STEP:

1. Ingresar a la aplicación Claro Video.
2. Iniciar sesión con una cuenta válida.
3. Seleccionar el perfil administrador.
4. Revisar las opciones del menú principal.
5. Buscar el nodo Mis contenidos.

RESULTADO OBTENIDO:

El nodo Mis contenidos no se muestra en el menú principal.

RESULTADO ESPERADO:

La aplicación debe mostrar el nodo Mis contenidos en el menú principal y permitir acceder a sus secciones.

---

STV_TATA | CV - AR 3.11.0 - OPE - Hisense - Reproducción - No se reproduce contenido VOD de AddOn

PRIORIDAD: CRITICAL
DISPOSITIVOS: STV_HISENSE
REGIÓN: AR
AMBIENTE: PROD
VERSIÓN APP: 3.11.0
S.O.: VIDAA
CUENTA: qc_hntv_ar@outlook.com

Description=>

Se reporta que no es posible reproducir contenido VOD de AddOns en la aplicación Claro Video para dispositivos Hisense con sistema operativo VIDAA, aun contando con el AddOn activo.

Análisis de traza: La cuenta cuenta con AddOns activos (Picardía Nacional, Stingray Karaoke, MGM y Qello), según la información del inicio de sesión (petición #2). La traza adjunta no incluye un intento de reproducción de contenido de AddOn, por lo que se requiere adjuntar una traza específica. Como referencia, en la misma sesión la reproducción de contenido VOD termina en un error del reproductor indicando que el sistema de protección del video no es compatible con el dispositivo (#419 y #421), seguido de "No se pudo iniciar la reproducción" (#424).

Evidencia visual: Pendiente.
Traza: Pendiente de captura específica de AddOn. Referencia: https://drive.google.com/file/d/1_jiK8Of0Z1Ey3GQYkdefR_jKhENXKNbs/view?usp=share_link

STEP BY STEP:

1. Ingresar a la aplicación Claro Video.
2. Iniciar sesión con una cuenta con AddOn activo.
3. Acceder al AddOn desde el carrusel Premium.
4. Seleccionar una película o serie del AddOn.
5. Seleccionar Reproducir.

RESULTADO OBTENIDO:

No se consigue iniciar la reproducción del contenido del AddOn.

RESULTADO ESPERADO:

La aplicación debe permitir reproducir correctamente el contenido de los AddOns activos en la cuenta.

---

STV_TATA | CV - AR 3.11.0 - OPE - Hisense - Reproducción - No se reproduce contenido VOD de catálogo

PRIORIDAD: CRITICAL
DISPOSITIVOS: STV_HISENSE
REGIÓN: AR
AMBIENTE: PROD
VERSIÓN APP: 3.11.0
S.O.: VIDAA
CUENTA: qc_hntv_ar@outlook.com

Description=>

Se reporta que no es posible reproducir películas ni series del catálogo incluido en la suscripción de Claro Video en dispositivos Hisense con sistema operativo VIDAA.

Análisis de traza: La traza adjunta no incluye un intento de reproducción de contenido de catálogo, por lo que se requiere adjuntar una traza específica. Como referencia, en la misma sesión todos los intentos de reproducción de contenido VOD (#364, #395, #440 y #441) terminan en un error del reproductor indicando que el sistema de protección del video no es compatible con el dispositivo (#419 y #421), seguido de "No se pudo iniciar la reproducción" (#424).

Evidencia visual: Pendiente.
Traza: Pendiente de captura específica de catálogo. Referencia: https://drive.google.com/file/d/1_jiK8Of0Z1Ey3GQYkdefR_jKhENXKNbs/view?usp=share_link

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

STV_TATA | CV - AR 3.11.0 - OPE - Hisense - Transacción - No se reproduce el contenido después de rentar

PRIORIDAD: CRITICAL
DISPOSITIVOS: STV_HISENSE
REGIÓN: AR
AMBIENTE: PROD
VERSIÓN APP: 3.11.0
S.O.: VIDAA
CUENTA: qc_hntv_ar@outlook.com

Description=>

Se reporta que, después de realizar la renta de un contenido en la aplicación Claro Video para dispositivos Hisense con sistema operativo VIDAA, la renta se completa correctamente pero el contenido rentado no se reproduce.

Análisis de traza: Se rentó la película "El motín" ($690). El proceso de compra se completa correctamente (peticiones #354, #375 y #382), y la consulta posterior confirma que el contenido quedó como adquirido (#432). Al seleccionar Reproducir (#395), la aplicación comienza a cargar la película (#404 y #410), pero el reproductor registra un error indicando que el sistema de protección del video no es compatible con el dispositivo (#419 y #421), seguido de "No se pudo iniciar la reproducción" (#424). Se repitió el intento de reproducción con el mismo resultado (#440).

Evidencia visual: Pendiente.
Traza: https://drive.google.com/file/d/1_jiK8Of0Z1Ey3GQYkdefR_jKhENXKNbs/view?usp=share_link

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

STV_TATA | CV - AR 3.11.0 - OPE - Hisense - Navegación - Pantalla negra con botón Aceptar en el tutorial

PRIORIDAD: CRITICAL
DISPOSITIVOS: STV_HISENSE
REGIÓN: AR
AMBIENTE: PROD
VERSIÓN APP: 3.11.0
S.O.: VIDAA
CUENTA: qc_hntv_ar@outlook.com

Description=>

Se reporta que, al iniciar sesión y seleccionar el perfil en la aplicación Claro Video para dispositivos Hisense con sistema operativo VIDAA, la pantalla del tutorial se muestra en negro, sin video, con únicamente el botón Aceptar.

Análisis de traza: Después del inicio de sesión (peticiones #2 y #75) y de la selección de perfil (#56), no se registra ninguna descarga del video del tutorial ni de su configuración. Al revisar la configuración del tutorial, la región Argentina no cuenta con un video asignado (responde "Data not found"); solo existen videos configurados para Guatemala, Honduras, Costa Rica, El Salvador y Nicaragua. La pantalla queda en negro hasta que se presiona Aceptar.

Evidencia visual: Pendiente.
Traza: https://drive.google.com/file/d/1_jiK8Of0Z1Ey3GQYkdefR_jKhENXKNbs/view?usp=share_link

STEP BY STEP:

1. Ingresar a la aplicación Claro Video.
2. Iniciar sesión con una cuenta válida.
3. Seleccionar un perfil.
4. Observar la pantalla del tutorial.

RESULTADO OBTENIDO:

La pantalla del tutorial se muestra en negro con únicamente el botón Aceptar.

RESULTADO ESPERADO:

La aplicación debe mostrar correctamente el tutorial o continuar directamente a la pantalla de inicio.

---

STV_TATA | CV - AR 3.11.0 - OPE - Hisense - Live TV - Desempeño lento en la carga de la EPG

PRIORIDAD: CRITICAL
DISPOSITIVOS: STV_HISENSE
REGIÓN: AR
AMBIENTE: PROD
VERSIÓN APP: 3.11.0
S.O.: VIDAA
CUENTA: qc_hntv_ar@outlook.com

Description=>

Se reporta un desempeño lento al cargar y navegar la guía de programación (EPG) en la aplicación Claro Video para dispositivos Hisense con sistema operativo VIDAA.

Análisis de traza: Al ingresar a la guía, la aplicación descarga la lista de canales cinco veces con la misma información (peticiones #36, #177, #198, #452 y #465). Los tiempos de carga son irregulares: algunas descargas tardan menos de 1 segundo, mientras que otras tardan 5.4 segundos (#198) y 10.9 segundos (#465). En la misma navegación se observan otras consultas lentas: la información de canales contratados llega a tardar 9.2 segundos (#384), la información del último canal visto tarda entre 1.6 y 2 segundos cada vez (por ejemplo #179 y #454), y la información de compra de un contenido tarda 8 segundos (#354).

Evidencia visual: Pendiente.
Traza: https://drive.google.com/file/d/1_jiK8Of0Z1Ey3GQYkdefR_jKhENXKNbs/view?usp=share_link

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
