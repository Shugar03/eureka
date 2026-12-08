# Cambios

Lo que cambia en cada versión de Eureka, de la más nueva a la más vieja. El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones, [SemVer](https://semver.org/lang/es/). Entre paréntesis, el criterio de aceptación de [docs/spec.md](docs/spec.md).

## Sin publicar

## [0.14.0] - 2026-12-08

### Nuevo
- **Gráficos matemáticos y físicos interactivos (`show_plot`):** curvas, paramétricas, tangentes con pendiente, áreas de integrales, vectores y sliders en Canvas HiDPI con KaTeX, zoom/pan y panel lateral.
- **Mapas conceptuales interactivos (`show_concept_map`):** nodos con fórmulas KaTeX y grupos semánticos, zoom/pan, inspector al tocar un concepto y botón para preguntarle al profesor.
- **Eureka Visual Kit para simulaciones y diagramas:** las demos y diagramas Mermaid heredan el tema real (claro/oscuro), las animaciones se pausan fuera de pantalla, se reportan errores de runtime y los bloques `eureka-plot`/`eureka-map` también funcionan en Markdown (incluyendo agentes externos).

### Corregido
- **«Crear mi preparación» dice qué modelo falló:** si una tarea usa un modelo auxiliar distinto del profesor, el error nombra ese servicio y dónde cambiarlo en vez de hacer creer que falló ChatGPT.
- **Los errores del proveedor se leen:** Eureka muestra el mensaje («tu suscripción terminó», por ejemplo) en vez de pegar el JSON completo.
- **ChatGPT sirve para acciones directas:** crear una preparación o investigar a pedido ya no exige el permiso de segundo plano; ese permiso queda solo para la memoria automática.
- **Ajustes avisa si las tareas auxiliares usan otro servicio** y permite volver al profesor principal con un botón, sin borrar claves ni la voz.

## [0.13.0] - 2026-12-03

### Nuevo
- **Agentes instalados en el chat:** en Windows podés elegir Antigravity como proveedor de chats nuevos y cambiar su modelo sin salir de la conversación. Eureka usa la CLI oficial validada, con una sesión aislada y sin permisos de archivos ni terminal. Claude Code, Devin, Hermes y OpenClaw se identifican con su logo, pero quedan bloqueados hasta validar autorización e integración.
- **Capturas y PDFs en el mensaje:** pegá una captura con Ctrl+V o arrastrá un PDF al chat sin perder el borrador. Si el documento todavía se está leyendo, Eureka avisa antes de enviarlo.

### Mejorado
- **Dictado más rápido:** el modelo de voz empieza a cargarse al abrir el micrófono. En el laboratorio, después del primer uso, un dictado de 15 s con Parakeet bajó a entre 1 y 2 s.
- **PDFs escaneados mejor citados:** las referencias usan la página del pasaje, conservan filas de tablas y dividen mejor las secciones.
- **ChatGPT con permiso propio:** la conexión usa el registro OAuth de Eureka y permite decidir si memoria e investigación pueden usar el plan en segundo plano.

### Corregido
- **Antigravity sin capacidad:** si Google responde 503, Eureka corta con un aviso claro en vez de esperar en silencio.
- **Tarjeta de ChatGPT:** el título y los correos largos no se comprimen ni desbordan en ventanas angostas.
- **Arrastre de archivos en Windows:** el aviso ya no mueve el campo justo al soltar.

## [0.12.1] - 2026-12-01

### Nuevo
- **Elegí el modelo desde el chat:** podés cambiar de profesor desde el inicio o dentro de una clase sin perder el mensaje que estabas escribiendo.

### Mejorado
- **Conexiones más claras:** ChatGPT y los servicios con clave tienen recorridos separados. Ajustes y el chat comparten el catálogo de modelos.
- **Ajustes con teclado y en pantallas chicas:** las flechas, Inicio y Fin recorren las secciones. En ventanas angostas las pestañas pasan a otra fila en vez de quedar fuera de vista.

### Corregido
- **ChatGPT Plus/Pro en Windows:** Eureka conserva las autorizaciones largas al conectar o renovar la cuenta. Si la sesión guardada ya no sirve, podés volver a conectarla en Ajustes sin borrar tus clases.
- **Disponibilidad del profesor:** si el plan ya no incluye tu modelo, Eureka te pide elegir otro. Un error de red no desconecta la cuenta.
- **Carpetas compartidas:** si no se puede leer el registro, Eureka permite reintentar en vez de mostrar una lista vacía o sobrescribir los permisos.

## [0.12.0] - 2026-12-01

### Nuevo
- **Mesa de estudio:** Inicio más despejado, pestañas para alternar entre la sesión y tus herramientas sin perder el borrador, y plan o diagnóstico a pedido. En pantallas chicas los trabajos abiertos pasan a un selector.

### Mejorado
- **Retomá o adjuntá un apunte desde el inicio:** la última sesión queda a mano y podés empezar desde tu material. Los temas usan superficies lisas y conservan tu color de acento.
- **Ajustes avanzados:** encontrá modelos, proveedores, herramientas de estudio y datos en secciones desplegables con íconos.
- **Más control sobre el tutor:** podés detenerlo aunque el proveedor esté en silencio. Si una acción falla dos veces sin cambios, el turno frena en vez de seguir gastando pedidos.

### Corregido
- **Tu consigna no desaparece en clases largas:** se conserva completa al recortar el historial. Si no entra en el modelo, Eureka te avisa en vez de responder a otra pregunta.
- **Acciones confirmadas:** una respuesta interrumpida no ejecuta herramientas. El tutor espera confirmación de la pantalla antes de informar que aplicó un cambio.
- **Investigación:** si falla el guardado, Eureka conserva el resultado para reintentar mientras la app siga abierta.

## [0.11.0] - 2026-11-20

### Nuevo
- **Carpetas de trabajo:** compartí una carpeta de tu PC (con el botón de carpeta de la caja de mensajes o en Ajustes → Carpetas) y el profesor puede mirarla, ordenarla («ordená mis apuntes») y crear documentos adentro: notas, **Excel** con encabezado, filtro y fórmulas, y **Word** con títulos, listas y tablas. Los cambios llegan como un plan que aplicás vos; nunca se borra ni se pisa nada (lo que sobra va a una papelera de Eureka dentro de la misma carpeta) y cada plan se puede **deshacer** (AC-219..AC-222).

### Corregido
- **«Conectado» solo si la clave funciona:** Ajustes ahora comprueba la clave guardada con el servicio antes de decir «Conectado». Si la clave no es válida (por ejemplo, un 401 de DeepSeek), lo dice y te pide pegarla de nuevo (AC-218).
- **El código se lee bien en el tema oscuro:** los textos entre comillas ya no salen en un rojo oscuro casi invisible; los colores del editor siguen al tema.
- **El error del micrófono dice qué pasó:** distingue si no hay micrófono, si está ocupado o no responde o si falta el permiso, y dónde activarlo en Windows.

## [0.10.0] - 2026-11-18

### Nuevo
- **Rutas de aprendizaje:** pedile al profesor «quiero aprender Machine Learning, armame un roadmap» y te arma un curso de varias clases. Antes de proponerlo investiga cómo lo enseñan universidades y cursos conocidos, y te muestra en qué fuentes se basa. Lo editás (sacar clases, marcar lo que ya sabés, elegir el ritmo) y ves cuándo terminás. Cada clase es una sesión que sabe dónde está, empieza repasando la anterior y al terminar te lleva a la siguiente. Todo se sigue desde «Mis rutas», el inicio y Mi progreso (AC-214..AC-217).

### Corregido
- **Las novedades de cada versión se leen bien:** vienen por secciones (nuevo, mejorado, corregido) y cada cambio con su nombre arriba, en vez de un solo bloque de texto.
- Las etiquetas de las flechas en los diagramas oscuros ahora se leen bien, y con el tema «Sistema» en modo claro el diagrama ya no sale oscuro.

## [0.9.0] - 2026-11-18

### Mejorado
- **El profesor contesta mucho más rápido:** ya no se queda pensando en silencio antes de responder. La primera palabra aparece en unos 2 segundos en vez de 15 a 25, y la respuesta entera tarda menos de la mitad (AC-212).
- **Podés releer mientras escribe:** si subís en la conversación, ya no te tira para abajo con cada palabra nueva, y aparece «Ir al final» para volver de un toque (AC-211).
- **Mi progreso, renovado:** arriba un coach te dice cómo venís y qué te conviene hoy (con un botón para cada cosa); debajo, tu racha, tus temas por estado y tu semana; y cada sesión es un **camino de ideas** al estilo Duolingo, con lo que ya sabés, lo que te cuesta y el próximo paso marcado. Los textos ya no se cortan a la mitad y lo repetido no aparece dos veces (AC-210).
- **Acompañamiento tiene micrófono**, y el clip y el micrófono de todas las cajas se ven más limpios (AC-209).
- **Logo nuevo:** el elefante ahora es macizo, relleno de violeta, en el ícono de la app, el instalador y la barra lateral.

### Corregido
- **Hablar más de un minuto ya funciona:** con la voz en esta PC, una grabación larga se corta sola en los silencios y se transcribe entera, en vez de pedirte que la hagas de a partes (AC-213).
- Ya no aparece el cartel «Controles de la ventana» al pasar el mouse por la barra de arriba (AC-207).

## [0.8.0] - 2026-11-11

### Nuevo
- **Sabés al toque si acertaste:** en las preguntas de fichas, «Comprobar» corrige en el momento con una franja verde o roja (con la respuesta correcta), y el profesor llega después con el porqué. Ordenar, unir y completar se responden tocando fichas. Una idea se da por entendida recién cuando la explicás con tus palabras (AC-208).

### Mejorado
- **La barra de arriba de la ventana es parte de Eureka:** ya no está la franja gris de Windows; el costado y el fondo llegan hasta arriba y los botones de minimizar, maximizar y cerrar quedan integrados. En Windows 11 sigue apareciendo el menú para acomodar ventanas al pasar por maximizar (AC-207).

## [0.7.0] - 2026-11-06

### Nuevo
- **Preguntas en siete formatos:** además de responder con tus palabras, verdadero o falso, ordenar, unir con flechas, completar huecos y opción múltiple de una o varias. Nunca dos seguidas del mismo tipo, la confianza se pide solo cuando importa y «pensando en voz alta» queda plegado (AC-204).
- **La investigación consigue la bibliografía:** busca de a un autor o tema, descarta perfiles y fichas de empresas, lee más texto de las mejores fuentes y, si encuentra PDFs abiertos, los podés **sumar a tu biblioteca** con un botón (con OCR si son escaneados). Si le pasás un programa, investiga lo que falta sin que se lo pidas (AC-206).

### Mejorado
- **Actualizar ya no muestra un instalador:** la descarga se ve en una barra dentro de Eureka, se reinstala sola en segundos y al abrirse te cuenta las novedades de la versión nueva, una vez. La primera instalación tiene un instalador con la cara de Eureka, en español (AC-202).

### Corregido
- **El profesor lee la página que cita:** en un PDF escaneado sin títulos, leer un fragmento de la página 16 devolvía la página 1 (AC-205).
- **Una sesión ya no queda trabada con «429 overloaded»:** cuando el proveedor dice que está saturado, Eureka reintenta sola por otro camino (OpenCode Go ataba la conversación a un servidor lleno). Si sigue saturado, el error lo explica en castellano (AC-203).

## [0.6.0] - 2026-11-05

### Nuevo
- **Word, PowerPoint, EPUB y OpenDocument a la biblioteca** (y al «+» del chat): se convierten en tu PC, con los títulos como secciones, y el profesor los busca y los cita como a un PDF (AC-191).
- **PDFs escaneados y fotocopias se leen en tu PC** con OCR (PaddleOCR), sin red ni tokens. Hasta 10 páginas arranca solo; si son más, te dice cuánto va a tardar y pregunta. El libro aparece con las primeras páginas y se completa mientras seguís usando Eureka; las líneas dudosas quedan marcadas con «revisar» (AC-187).
- **Las fotos de texto impreso que adjuntás en el chat se leen primero en tu PC**; el modelo de visión se usa solo si el OCR no alcanza (AC-188).
- **«Lo que Eureka sabe de vos»** en Mi progreso: lo que Eureka anotó de vos por tipo (lo que te cuesta, lo que dominás, confusiones, pendientes, cómo aprendés, ideas), con su evidencia. Lo podés corregir —queda así y no se pisa— o borrar, y exportar como páginas enlazadas para abrir en Obsidian (AC-199, AC-200).
- **Vista «Uso»** en Ajustes → Avanzado: cuántos tokens gastó cada sesión, fase y modelo, contados en tu PC (AC-186).

### Mejorado
- **Cambiar de fase ya no tira la caché del proveedor:** diagnóstico, plan, enseñar y cierre comparten herramientas y prompt de sistema. Con OpenCode Go, la entrada de diagnóstico a cierre cuesta ~77 % menos; con un proveedor sin caché se mandan más tokens (AC-201).
- **Agregar un documento a una biblioteca grande es instantáneo:** el índice de búsqueda se actualiza solo para ese libro, también mientras el OCR le suma páginas (AC-190).
- **El profesor busca mejor en tu biblioteca:** si lo que encontró coincide poco con lo que buscaba, prueba una vez más con otras palabras antes de decirte que no está (AC-189).
- **Cada turno manda menos tokens:** el historial se recorta por bloques para aprovechar la caché del proveedor, enseñar y cerrar llevan menos herramientas, y Claude (por OpenRouter) y ChatGPT reciben pistas de caché. En una sesión típica, de ~81k a ~70k tokens; detalle en [docs/tokens.md](docs/tokens.md) (AC-186).
- **La memoria no se repite ni se contradice:** cada tema queda una sola vez aunque aparezca en varias sesiones, y si algo nuevo contradice a algo viejo gana lo verificado y más reciente (AC-196, AC-197).
- **El profesor encuentra mejor lo que viste antes:** busca por raíces de las palabras (plurales, palabras de la misma familia) y lee primero un resumen corto de cada recuerdo (AC-198).

### Cambiado
- La memoria de Eureka pasa a una base SQLite en tu PC; la primera vez que abrís esta versión se copia sola lo que ya sabía de vos, sin borrar los archivos de antes. El respaldo la incluye, y al restaurar se usa la del respaldo (AC-195).
- El instalador pasa de ~15 MB a ~30 MB porque trae los modelos de OCR.

## [0.5.0] - 2026-11-04

### Nuevo
- **Voz local con Parakeet v3** (NVIDIA): mucho mejor en español y más rápida que Whisper. Se baja una vez (~670 MB); Whisper queda como opción liviana en Ajustes → Avanzado → Voz → En esta PC (AC-185).

### Arreglado
- El instalador trae el runtime de Visual C++ que necesita la voz local, para las PCs que no lo tienen.

## [0.4.0] - 2026-11-04

### Nuevo
- **Las demos interactivas se abren en un panel a la derecha**, en el lugar del plan, con ajuste a la ventana para verse enteras, invertir colores y maximizar (AC-183).
- **Respondé las preguntas con la voz**, también el «cómo lo pensaste».

### Mejorado
- **Diagnóstico más corto:** 2 o 3 preguntas, con tope de 4, contador «Pregunta n de ~m» y el botón «Con esto alcanza, empecemos» (AC-184).
- El card del grafo se lee mejor y el menú lateral ya no se comprime en pantallas bajas.

## [0.3.0] - 2026-11-04

### Nuevo
- **Iniciá sesión con tu cuenta ChatGPT Plus o Pro**; los tokens quedan en el almacén de claves del sistema.
- Grafo de neuronas y la lista completa de modelos de cada proveedor.
- Aviso debajo del chat: Eureka puede cometer errores.
- Base para Android: botón atrás, abrir mazos desde otras apps, consola SQL y recordatorios programados.

### Cambiado
- **Menú lateral más limpio:** la navegación se agrupa en Estudiar, Mi material y Más; el buscador pasa a un ícono y el tema, a Ajustes → Mi espacio.

## [0.2.1] - 2026-11-03

### Arreglado
- Versión de mantenimiento para confirmar que las actualizaciones automáticas llegan solas.

## [0.2.0] - 2026-11-03

Primera versión pública.

### Nuevo
- Sesiones que miden lo que sabés, arman un plan y te enseñan paso a paso, con confianza y razonamiento en cada respuesta.
- Grafo de conocimiento, perfil del aprendiz y memoria entre sesiones.
- Biblioteca local con búsqueda BM25 y citas a libro y página.
- Práctica que se adapta, exámenes y certificaciones con simulacros, tarjetas con repetición espaciada e intercambio con Anki.
- Mi cursada: materias, horarios, agenda y recordatorios.
- Consola de código en diez lenguajes.
- Actualizaciones automáticas firmadas.

[0.14.0]: https://github.com/Shugar03/eureka/releases/tag/v0.14.0
[0.13.0]: https://github.com/Shugar03/eureka/releases/tag/v0.13.0
[0.12.1]: https://github.com/Shugar03/eureka/releases/tag/v0.12.1
[0.12.0]: https://github.com/Shugar03/eureka/releases/tag/v0.12.0
[0.11.0]: https://github.com/Shugar03/eureka/releases/tag/v0.11.0
[0.10.0]: https://github.com/Shugar03/eureka/releases/tag/v0.10.0
[0.9.0]: https://github.com/Shugar03/eureka/releases/tag/v0.9.0
[0.8.0]: https://github.com/Shugar03/eureka/releases/tag/v0.8.0
[0.7.0]: https://github.com/Shugar03/eureka/releases/tag/v0.7.0
[0.6.0]: https://github.com/Shugar03/eureka/releases/tag/v0.6.0
[0.5.0]: https://github.com/Shugar03/eureka/releases/tag/v0.5.0
[0.4.0]: https://github.com/Shugar03/eureka/releases/tag/v0.4.0
[0.3.0]: https://github.com/Shugar03/eureka/releases/tag/v0.3.0
[0.2.1]: https://github.com/Shugar03/eureka/releases/tag/v0.2.1
[0.2.0]: https://github.com/Shugar03/eureka/releases/tag/v0.2.0
