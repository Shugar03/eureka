# Eureka en desarrollo: auditoría de Conexión y selector de modelo

**Veredicto:** la interfaz mantiene una identidad coherente, pero no pasa el criterio de integridad para publicar el flujo de suscripción. Dos estados reproducibles dicen que se puede estudiar con un modelo sin tener evidencia suficiente. Sin cambios al producto durante la auditoría.

| Dimensión Impeccable | /4 | Evidencia principal |
|---|---:|---|
| Accesibilidad | 3 | Escape y retorno del foco correctos. Las pestañas no responden a las flechas. |
| Rendimiento | 3 | Se vuelve a pedir el catálogo que ya se consultó al verificar la conexión. Sin medición de latencias de producción. |
| Temas | 4 | Claro y oscuro conservan jerarquía y legibilidad en los estados inspeccionados. |
| Adaptación | 3 | Sin desborde del documento a 390 px; dos destinos quedan fuera de vista sin indicación. |
| Integridad | 2 | Estados incompatibles de autorización; lista vacía y fallo de lectura indistinguibles en Carpetas. |
| **Total** | **15/20** | **Bueno en esta muestra, no una certificación de la app.** |

## Hallazgos (0 bloqueantes, 2 mayores, 4 menores)

| Prioridad | Reproducción e impacto | Ubicación | Corrección propuesta y prueba de aceptación |
|---|---|---|---|
| P1 · Autorización | Con la cuenta verificada, hacer que la próxima consulta de «Ver modelos disponibles» devuelva autorización vencida. La tarjeta pide reconectar, pero «Profesor actual» sigue diciendo «Conectado». Los únicos botones son listar y desconectar. | `src/components/ChatGptCard.tsx:61-72,94-102`; `src/components/Settings.tsx:251-274,331-354` | `/impeccable harden`: compartir el resultado de autorización entre tarjeta y profesor. Tras un 401, mostrar «Volvé a conectar ChatGPT» y ofrecer reconexión directa; no borrar la sesión solo por un fallo de red. |
| P1 · Modelo no disponible | Configurar `modelo-retirado` y devolver un catálogo que solo contiene `modelo-permitido`. Se lee «Conectado: OpenAI · modelo-retirado»; al abrir la lista, el modelo anunciado no existe. No hace falta una inferencia paga para detectar esta discrepancia. | `src/components/Settings.tsx:251-262` | `/impeccable harden`: para la suscripción, separar «Cuenta autorizada» de «Modelo disponible». Si falta el ID, ofrecer elegir otro y no cambiarlo en silencio. Probar catálogo vacío y modelo retirado. |
| P2 · Estado de carpetas | Al rechazar la lectura del registro, se muestra «Todavía no compartiste ninguna carpeta». Para quien revisa permisos, no conocer la respuesta no equivale a saber que no hay carpetas compartidas. | `src/components/folders/FoldersSettings.tsx:15-17,78` | `/impeccable harden`: distinguir carga, vacío confirmado y error con reintento. Reservar el mensaje de vacío para una respuesta exitosa. |
| P2 · Teclado | Enfocar «Conexión» y pulsar flecha derecha: ni el foco ni la selección cambian. Se puede llegar con Tab y activar con Enter, pero el control anunciado como pestañas no sigue el patrón ARIA APG. El contenido tampoco tiene `tabpanel` asociado. | `src/components/Settings.tsx:99-122` | `/impeccable harden`: una parada de Tab en la lista, navegación con flechas y asociación pestaña/panel. Verificar también Inicio/Fin y lector de pantalla. No se clasifica como trampa de teclado. |
| P2 · Ventana angosta | A 390 px, cinco pestañas ocupan 563 px en una franja de 362 px. La captura termina después de Accesibilidad sin pista visible de Carpetas o Avanzado. Un deslizamiento táctil sintético sí desplazó la franja 201 px: es un problema de descubrimiento, no un gesto roto. | `src/desk.css:97-107`; `src/components/Settings.tsx:99-114` | `/impeccable adapt`: hacer evidentes los destinos restantes mediante una lista compacta de secciones o un indicador de desplazamiento. Probar con ratón, teclado y ventana angosta. |
| P2 · Consulta redundante | Verificar la suscripción ya obtiene el catálogo, pero la pantalla descarta los modelos. El clic inmediato en «Ver modelos disponibles» vuelve a esperar otra petición. Las consultas manuales y el selector de chat también mantienen estados independientes. | `src/components/Settings.tsx:257-261,290-302`; `src/components/ChatGptCard.tsx:61-67`; `src/components/chat/TeacherPicker.tsx:36-46` | `/impeccable optimize`: reutilizar el resultado y la petición en curso por cuenta y servicio; permitir actualización explícita e invalidar al reconectar o recibir un rechazo de autorización. Verificación seguida de apertura debe necesitar una sola consulta. |

## Método y límites

- Impeccable 4.8.0: contexto del producto, detector de código y detector por CDP sobre una ventana visible de la compilación de desarrollo de Windows. No se usó la instalación personal.
- WebView2, escritorio de 1400 × 900 y área emulada de 390 × 844. Recorrido: inicio, selector de modelo, Conexión, Mi espacio, Accesibilidad, Carpetas y Avanzado. Se inspeccionaron capturas en oscuro y claro, foco, Escape, flechas y desplazamiento táctil sintético.
- Axe: sin infracciones automáticas en las ocho comprobaciones del selector y de Ajustes. No sustituye una prueba con lector de pantalla, hardware táctil ni usuarios; tampoco mide carga cognitiva.
- Proveedor HTTP local con catálogo sintético. Para los casos límite se sustituyó la respuesta de la API del frontend en memoria: cuenta ficticia, catálogo sin el modelo elegido, autorización rechazada y error de lectura de carpetas. El rechazo no fue un 401 real contra OpenAI. Sin credenciales reales, llamadas pagas, diagnóstico de infraestructura ni benchmark de producción.
- Detector de código: dos avisos `side-tab` sobre los bordes de «Continuar donde dejaste» y la pregunta pendiente (`src/desk.css:141,158`). Detector renderizado: dos avisos `nested-cards` sobre ChatGPT y Acerca de Eureka. No se cuentan como defectos: los bordes identifican acciones relevantes y las dos tarjetas son secciones hermanas dentro de la superficie de trabajo.
- Conservar: nombres visibles además de los íconos; al cerrar el selector con Escape el foco vuelve al disparador; al ir desde un borrador a «Gestionar conexiones» y volver, el texto se mantiene. No se detectó desplazamiento horizontal del documento completo.

**Orden de trabajo:** primero corregir los dos P1 con las mismas respuestas sintéticas; después estados de carpetas, teclado, navegación angosta y reutilización del catálogo. Terminar con `/impeccable polish` y repetir `/impeccable audit` antes de publicar.

## Revisión de las correcciones en desarrollo

El puntaje de arriba corresponde a la auditoría inicial. La segunda pasada comprobó los criterios de aceptación de los seis hallazgos; no asigna un puntaje nuevo a toda la aplicación.

| Caso repetido | Resultado |
|---|---|
| Rechazo de autorización y luego reconexión | La tarjeta y «Profesor actual» dejaron de anunciar disponibilidad. «Reconectar ChatGPT» recuperó la lista sin desconectar primero. Un error de red permitió reintentar sin tratarlo como credencial vencida. |
| Cuenta autorizada, modelo retirado o catálogo vacío | Se distinguieron los dos casos y el ID guardado no se reemplazó automáticamente. |
| Verificación seguida de apertura del listado | Una consulta al catálogo en total. La actualización explícita sí consultó otra vez; tras la reconexión se consultó con la nueva autorización. |
| Error de lectura de carpetas | El vacío se muestra solo tras una lectura correcta. Abrir un registro ilegible o inválido devuelve error; las mutaciones no parten de una lista vacía inventada. |
| Pestañas | Flechas, Inicio y Fin movieron foco y selección al destino correcto. Una sola parada de Tab y un panel identificado por la pestaña activa. |
| Ventana angosta | Las cinco secciones quedaron a la vista en dos filas a 390 px, sin deslizar. Tampoco hubo desborde a 320 px. |

En WebView2 se comprobaron 1400 × 900 (oscuro), 390 × 844 (claro) y 320 × 720 (oscuro). Axe no detectó infracciones en esas tres vistas de Conexión. El detector de Impeccable mantuvo los mismos dos avisos de tarjetas y dos de bordes ya evaluados en el informe inicial. Las pruebas de suscripción usaron datos sintéticos: no verifican la cuenta personal ni la disponibilidad del servicio externo.
