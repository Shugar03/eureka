# Eureka: Mesa de estudio

Propuesta de diseño, no funcionalidad publicada. Evolución de la dirección 3,
«Command Workspace». La idea que tomamos del editor es volver a lo que estabas
haciendo sin perder el lugar. No tomamos su densidad, sus menús ni su lenguaje.

## Una sesión como prueba de diseño

Abrís «TP 2 · Listas en Python». En el centro está tu última pregunta. Eureka
te propone seguir el valor de una variable durante dos vueltas de un bucle.
Abrís Código en otra pestaña, probás tu hipótesis y volvés: tu explicación a
medio escribir sigue ahí. No hay una racha, un calendario ni un grafo
disputándole espacio. Cuando necesitás el enunciado, Biblioteca sigue a un clic.
Si este recorrido no resulta cómodo, el rediseño no está terminado.

## Anatomía de la ventana

```text
 Eureka    [ TP 2 · Listas ] [ bucles.py ]  +       Buscar o ejecutar   Tema
 ───────────────────────────────────────────────────────────────────────
 Inicio    Sesiones / TP 2 · Listas                        Ver plan
 Sesiones  ─────────────────────────────────────────────────────────────
 Estudiar                Hilo de la sesión           | Plan de hoy
 Biblioteca              Respuesta del tutor         | 1. Listas       ✓
 Código                  Pregunta para vos           | 2. Recorrer  Ahora
 Más                                                 | 3. Acumular
                         [ Tu respuesta...       ↑ ] |
 25:00
 Ajustes
```

La columna derecha aparece **a pedido**; cerrarla devuelve el ancho al hilo,
sin estirar el texto más allá de 70 caracteres aproximados por línea. Una sola
barra de la app, debajo de la barra nativa: nada de falsos controles de ventana.

| Dónde | Qué vive ahí | Qué deja de estar siempre visible |
|---|---|---|
| Barra superior | Trabajos abiertos, nueva sesión, búsqueda con botón y `Ctrl K` | Lista completa del historial |
| Barra lateral | Inicio, Sesiones, Estudiar, Biblioteca, Código y Más; reloj y Ajustes al pie | Un botón permanente por herramienta |
| Estudiar | Mis rutas, Práctica, Tarjetas, Exámenes e Idiomas | Accesos duplicados en Inicio |
| Más | Agenda, Mi cursada, Clases, Mi progreso, Grafo y Acompañamiento, con sus nombres actuales | Secciones plegables anidadas |
| Sesiones | Buscar, fijar, retomar y archivar; lista completa, no solo pestañas abiertas | Otro panel permanente al lado del chat |

Mi espacio sigue en Ajustes. La paleta es un atajo, nunca la única puerta.

## Qué le da carácter

- **Marco de grafito, hoja de trabajo mate.** En oscuro: marco `#101114`,
  lienzo `#191B20`, texto `#F1F0ED`, secundario `#B2B4BE`, acento lavanda
  `#C1ADFA`. En claro: marco `#ECEAE5`, lienzo `#FBFAF7`, tinta `#242329`,
  secundario `#605D68`, acento ciruela `#604395`. Validar cada pareja real de
  texto/fondo, incluidos estados activos y acentos personalizados.
- **Una firma reconocible:** logo original, Outfit local, una pequeña marca
  lavanda junto al paso «Ahora». El acento significa «acá estás» o «esto podés
  hacer»; no pintar de violeta cada icono, etiqueta y panel.
- **Escala inicial:** interfaz 14 px, lectura 16/26, encabezado de sesión 22,
  pregunta de Inicio 36. Unidades relativas para respetar texto ampliado.
  Ritmo de 4/8/16/24/32 px; un radio de 12 px para el lienzo y 8 px para
  controles. Líneas para separar regiones, espacio para separar ideas.
- **Movimiento:** una transición breve al abrir el panel (140 ms); sin animar
  cada token ni desplazar el texto que se está leyendo. Con movimiento reducido,
  el cambio es inmediato. El fondo personal puede asomar en el marco, nunca
  quedar debajo de párrafos, fórmulas ni código.

## Pantallas y estados

**Inicio.** Mantener «¿Qué querés entender?», un campo generoso y una acción:
Empezar. Adjuntos, carpeta y voz junto al campo. Si hay trabajo pendiente,
una fila concreta: «Retomar TP 2 · estabas recorriendo una lista». Abajo,
«Tu día» resume solo datos existentes (próxima clase, repaso, fecha); abre el
detalle de hoy con el plan, estadísticas y sugerencias. Sin datos, no mostrar
ceros ni paneles vacíos. En la primera apertura sin proveedor, configurar
la conexión ocupa el lugar de la acción principal. Las citas siguen siendo
opcionales; respetar la elección previa de ocultarlas.

**Sesión.** Texto del tutor sobre el lienzo; respuesta del estudiante en una
superficie apenas distinta. La pregunta pendiente es el único bloque destacado.
Una pregunta abierta usa el campo de respuesta principal; en elección múltiple
las opciones llevan su propio «Responder». «Hacer una consulta» cambia la
intención explícitamente, sin perder el borrador ni contestar por accidente.
Conservar dictado, lectura en voz alta, confianza opcional, adjuntos, Detener,
errores recuperables y volver al último mensaje. El estado del turno se lee
con palabras; una animación o el color por sí solos no informan suficiente.

**Panel contextual.** Plan, Diagnóstico y Demo comparten un lugar, no se
apilan. Mostrar solo secciones disponibles. El plan compacto dice «paso 2 de 4»;
el mapa completo sigue accesible. Una demo se abre por acción del estudiante,
mantiene su iframe aislado y, al cerrarla, devuelve foco al enlace que la abrió.
No llevar archivos del estudiante a iframes ni cambiar permisos de escritorio.

**Resto de la app.** Biblioteca, sesiones y agenda usan filas con una acción
por elemento, no mosaicos de tarjetas. Práctica, tarjetas y exámenes comparten
la composición «consigna → intento → devolución», sin uniformar su lógica de
evaluación. Código conserva editor y salida en superficies amplias, con Ejecutar
a la vista. Cursada conserva su grilla; el grafo, su lienzo con zoom. Ajustes usa
secciones con nombre y descripción; Acompañamiento conserva acceso directo a
ayuda, sin métricas ni recordatorios de productividad dentro de ese espacio.

## Las pestañas no son decoración

La barra lateral navega entre destinos. Visitar Inicio, Biblioteca, Código o
Ajustes no agrega una pestaña arriba. La cabecera se reserva para sesiones y
trabajos de código con título; si no hay ninguno, no muestra una tira vacía.
El selector Tema cambia entre claro, oscuro y sistema sin salir de la página,
y lleva a Mi espacio para personalizar el color de acento.

`AppShell` hoy muestra una ruta y `SessionView` se identifica por sesión. No
convertir esto en varias copias ocultas de la app. Proponer un controlador de
pestañas con identidad por recurso, ruta activa e historial coordinado con
`useHistoryBack`. Abrir el mismo recurso enfoca la pestaña existente. Al cerrar
la activa se vuelve a la última usada; al cerrar la última, a Inicio. Cerrar
una pestaña **no** archiva ni borra una sesión.

- Guardar en memoria borrador, posición de lectura y selección por trabajo.
  Cambiar de pestaña no debe descartar un intento, ejecutar código de nuevo ni
  duplicar un turno del tutor. Separar el ciclo del turno de la vista antes de
  permitir cambiar durante streaming. Un único dueño de suscripciones y del
  contexto de estudio; verificar a qué sesión se atribuye el Pomodoro.
- Si hay un examen, grabación, ejecución o edición sin guardar cuyo estado aún
  no se puede conservar, no desmontarlo en silencio. Resolver la conservación
  o pedir confirmación explícita antes de salir. No prometer restauración
  después de reiniciar la app en la primera entrega.
- Muchas pestañas: lista «Otras abiertas», con título completo y activa visible.
  Flechas para moverse entre pestañas; cerrar mediante botón con nombre accesible.
  El menú se puede operar sin atajos, también desde un lector de pantalla.

## Ventana chica y accesibilidad

En escritorio ancho, barra lateral de unos 68 px, panel de 300–360 px y texto
centrado en el espacio restante. Si el panel deja menos de 520 px para el hilo,
abrirlo superpuesto en lugar de apretar dos columnas. A 900 px o menos,
aprovechar el `NavDrawer` actual: cabecera con trabajo activo, selector de
abiertos y búsqueda; no encoger la tira de pestañas hasta hacerla ilegible.
En teléfono, Demo/Plan ocupa una vista completa con «Volver a la sesión».
Atrás cierra primero la capa, luego navega; no debe salir de la app por sorpresa.

Requisito de salida: tema claro, oscuro y sistema; teclado solo; contraste AA
(4,5:1 en texto normal, 3:1 en controles relevantes); foco visible, no tapado
por el compositor; controles táctiles de 44 px; texto ampliado y lectura fácil.
Probar a 360 px y a 200 % de zoom, incluido el teclado virtual. Permitir scroll
local de tablas, código y fórmulas, no horizontal de la ventana entera.

## Cómo llevarlo a producción

| Entrega | Cambio acotado | Evidencia para aceptarla |
|---|---|---|
| 1. Corte visual | Rama nueva desde `main` actualizado. Tokens con alcance del nuevo contenedor, marco, barra y un Inicio con datos reales. Reutilizar marca, iconos, paleta de comandos y preferencias existentes. | Comparar Inicio nuevo/vacío en claro y oscuro, escritorio y teléfono. Llegar a todas las rutas con puntero y teclado. |
| 2. Sesión y panel | Migrar conversación, compositor y vistas de Plan/Demo sin tocar contratos IPC ni reglas del tutor. | Contestar, consultar, abrir/cerrar demo, detener y retomar. Verificar scroll, foco y WebView2 real. |
| 3. Trabajos abiertos | Implementar pestañas funcionales y conservación de estado. Hasta entonces usar título de ruta, no pestañas falsas. | Sesión → Código → Sesión conserva borrador y posición. Cambiar durante un turno no lanza otro. Cerrar, volver y abrir dos sesiones funciona también en móvil. |
| 4. Extensión y retiro | Migrar pantallas por familia; quitar únicamente estilos reemplazados. Mantener el diseño anterior seleccionable en desarrollo hasta conseguir paridad. | Comparar recorridos, no solo capturas: TP con carpeta, examen en curso, biblioteca con OCR, grabación, Pomodoro y personalización. |

En cada entrega: `npm run typecheck`, unitarios del área y e2e afectados.
Antes de publicar: build, suite web y escritorio, revisión de accesibilidad y
comparación manual de capturas antes de actualizar las referencias visuales.
Si para que un snapshot pase hay que esconder un error, una respuesta pendiente
o una herramienta, el cambio no está listo.
