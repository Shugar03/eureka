# Usar un agente ya instalado: propuesta de integración

Objetivo: poder elegir «Usar mi agente instalado» sin pegar una clave ni
darle al tutor permiso para operar la computadora. Es una propuesta, no un
proveedor ya disponible en la app.

Antes de elegir qué piloto publicar, ver la [revisión de términos por
proveedor](terminos-agentes-locales.md). El piloto técnico de Devin no equivale
a autorización para ofrecerlo como tutor público; Antigravity tiene un permiso
explícito para la interfaz ACP, no para sustituir una API de modelos.

## Estado de desarrollo (2 de diciembre de 2026)

- **ChatGPT**: consentimiento nuevo para la instalación de Eureka. Los logins
  antiguos no sirven para inferencia ni para renovar; las clases y los
  adjuntos no se migran ni se borran. El registro por cuenta se conserva al
  desconectar. Memoria e investigación no usan el plan por defecto.
- **Consulta externa**: desde el selector de modelo, preparar una pregunta
  y revisar el texto antes de copiarlo. Copiar no ejecuta un agente. En
  Windows, la comprobación opcional de Antigravity solo negocia ACP.
- **Laboratorio Antigravity**: en la copia *de desarrollo* de Windows,
  `EUREKA_AGY_LAB=1` permite probar una consulta manual (18+). No habilita
  ningún proveedor interno ni funciona en release. Desde PowerShell:

  ```powershell
  $env:LA_DATA_DIR = Join-Path $env:LOCALAPPDATA "Eureka-Agentes-Lab"
  $env:EUREKA_AGY_LAB = "1"
  npm run app
  ```

  Solo se admite el hash de la CLI 1.5.22 cuya firma de Google se verificó.
  El cliente crea un perfil temporal y una sesión nueva por consulta, no pasa
  claves del entorno ni servidores MCP, aplica permisos estrictos y deniega
  herramientas. El proceso de Windows se asocia a un Job Object; al cancelar,
  no se repite la pregunta. Un error de autenticación no activa otra cuenta
  ni pago por API. Si la CLI no puede usar el login oficial desde el perfil
  restringido, no copiar credenciales para solucionarlo.
  **No publicar** hasta comprobar con una cuenta de prueba y material sintético
  el recorrido real y el bloqueo de herramientas internas. En 1.5.22 incluso
  `session/new` con un nombre de agente inexistente puede devolver una sesión;
  ni el handshake ni el nombre prueban el aislamiento.
- **Laboratorio Hermes + Ollama**: [composición local](../scripts/hermes-local.compose.yaml)
  con imágenes oficiales fijadas por digest, sin puertos publicados, credenciales,
  carpetas del estudiante ni red externa. Usa una consulta finita por stdin,
  no el gateway ACP del perfil personal. Requiere Docker Compose compatible con
  `configs.content`, ambas imágenes ya descargadas y un volumen Docker
  `eureka-ollama-models` con el **contenido del directorio de modelos**
  (blobs y manifests) y el modelo configurado, con licencia aceptada. No se
  descarga un modelo ni se usa Nous Portal si falta algo. Para verificarlo
  en una máquina preparada, con una pregunta sintética:

  ```sh
  docker compose -f scripts/hermes-local.compose.yaml config -q
  docker compose -f scripts/hermes-local.compose.yaml up -d ollama
  docker compose -f scripts/hermes-local.compose.yaml exec ollama ollama list
  echo 'Explicá qué es una fracción.' | docker compose -f scripts/hermes-local.compose.yaml run --rm -T hermes
  docker compose -f scripts/hermes-local.compose.yaml stop ollama
  ```

  El volumen debe permanecer **solo lectura** durante la clase. Este piloto
  no está conectado al botón de envío del chat: comprobar funcionamiento y
  aislamiento reales antes de ofrecerlo al estudiante. Ver las guías de
  [Hermes local](https://hermes-agent.nousresearch.com/docs/guides/local-ollama-setup)
  y [Docker oficial](https://hermes-agent.nousresearch.com/docs/user-guide/docker).
- **Devin, Claude y Nous Portal**: sin adaptación para consumir suscripciones
  como motor de Eureka. Codex CLI también es distinto del tutor con ChatGPT.

**Reutilizar el inicio de sesión no es retomar cualquier conversación.** La CLI
se autentica con su propio mecanismo y su propio acuerdo de uso. Eureka crea
una conversación nueva para cada clase. Solo guarda el identificador de esa
conversación asociado a la clase; nunca abre «la última sesión» de la terminal.
Si el agente no permite retomarla, Eureka conserva su clase y le entrega el
contexto mínimo de nuevo.

| Agente | Conexión candidata | Lo que hay que distinguir |
| --- | --- | --- |
| [Devin CLI](https://docs.devin.ai/cli/acp/zed) | `devin acp`, ACP por stdio | Buen primer piloto. La instalación probada negoció ACP v1, anunció carga de sesiones y `devin-browser`. Eso no comprueba que la cuenta esté autorizada ni que el plan cubra una consulta. |
| [Claude Code](https://code.claude.com/docs/en/legal-and-compliance) | Binario oficial sin modificar o [adaptador ACP del Agent SDK](https://github.com/agentclientprotocol/claude-agent-acp) | El adaptador es otra pieza, no una función implícita de cualquier `claude`. Validar la versión, el método de login y las condiciones aplicables a ese canal. No intermediar el cobro, ocultar opciones de autenticación ni leer el almacén de credenciales de Claude. |
| [Hermes Agent](https://hermes-agent.nousresearch.com/docs/user-guide/features/acp) | `hermes acp` | Reutiliza su proveedor configurado. El perfil normal trae herramientas, memoria y posiblemente servidores MCP: no incorporarlos a una clase por defecto. |
| [Antigravity CLI](https://antigravity.google/docs/cli/acp/) | `agy acp` si la versión lo ofrece | Google documenta la reutilización del login de la CLI. No instalar ni actualizarla silenciosamente. |
| [Codex CLI](https://developers.openai.com/codex/app-server/) | `codex app-server`, adaptador propio | El proveedor ChatGPT que tiene Eureka llama al modelo vía Responses. No ejecuta la CLI ni retoma sus hilos. Mantener ambos modos independientes. |

## En la copia de desarrollo de Windows

En **Ajustes → Conexión → Usar un agente instalado**, elegí la CLI. Volvé a
Inicio, adjuntá los documentos que quieras compartir y enviá el mensaje desde
el chat normal. La selección también está en el selector de Inicio. No hay
una segunda caja de texto. La elección es para chats nuevos: reabrir una
conversación no la cambia de proveedor ni reintenta un envío ya iniciado.

Los adaptadores de texto de esta versión son Antigravity 1.5.22 (piloto
`EUREKA_AGY_LAB=1`, 18+) y Codex CLI nativo 0.173.0 para Windows x64. Se
verifica el ejecutable antes de usarlo. Codex se invoca mediante `exec --json`
en modo efímero, sin configuración de usuario, con login de ChatGPT a cargo de
la CLI y sin claves heredadas. Antigravity usa ACP. Los dos reciben contexto
acotado de **este chat** y el texto ya leído de los documentos que se adjuntan
explícitamente. Un PDF incompleto o demasiado grande no se envía a medias.
Una ruta propuesta aquí es texto del agente, no una tarjeta nativa del tutor.

Con Antigravity elegido, el botón de Inicio abre la lista de modelos que
`agy acp` ofrece a Eureka en `session/new`. Elegir uno configura los chats
nuevos; cambiarlo dentro de una conversación afecta solo sus próximos envíos.
La CLI tiene que aceptar `session/set_model` antes de `session/prompt`. Si
la opción desaparece o el cambio falla, no se envía el mensaje con otro
modelo. Abrir la lista y guardar una elección no envía un prompt.

En la CLI 1.5.22, si el modelo de Google está sin capacidad, ACP puede
quedar en silencio mientras la CLI reintenta por su cuenta. Eureka detecta
el 503 del proceso que genera la respuesta en el log del perfil temporal,
detiene ese turno y permite elegir otro modelo manualmente. No usa errores
de generación de títulos como prueba de que falló el chat, ni guarda el log
en la sesión. Un timeout sin diagnóstico sigue mostrándose como timeout.

Detectar Claude Code, Devin, Hermes u OpenClaw no habilita su ejecución.
Sus límites de licencia, cuenta y herramientas deben validarse por adaptador.
No se enrutan tareas internas ni memoria de estos chats por ninguna CLI.

## Criterios para nuevos adaptadores

1. En Conexión, **Usar mi agente instalado**. Mostrar solo instalaciones
   reconocibles; si falta una, ofrecer las instrucciones oficiales. Ofrecer
   una ruta elegida por la persona si la instalación no está en el PATH.
2. **Comprobar conexión** negocia versión y capacidades localmente, sin enviar
   un prompt. Distinguir *instalado*, *responde*, *necesita iniciar sesión*
   y *probado con una consulta*. Si esa consulta consume cuota, que sea
   opcional y explícita. Nunca pasar a facturación por API como fallback.
3. Seleccionarlo desde el chat, conservando el borrador. Antes de compartir
   material, explicar que la CLI puede enviar el texto al proveedor de su
   cuenta: «instalado en esta PC» no significa «modelo sin internet».

## Límite entre Eureka y la CLI

- Para el piloto, una consulta textual de estudio; Eureka conserva el plan,
  el historial pedagógico, la biblioteca y los permisos. El proceso recibe
  la pregunta y los pasajes autorizados con sus referencias. No recibe el
  perfil completo ni la ruta del PDF. No tratar texto libre como una orden
  de herramienta ni prometer aún diagnóstico, tarjetas o acciones nativas.
- Ejecutable y argumentos fijos por adaptador, sin intérprete de comandos ni
  instalaciones al vuelo. Transporte stdio local, carpeta de trabajo aislada,
  entorno mínimo compatible con el login oficial. No heredar claves de otros
  proveedores, plugins, hooks, MCP, terminal ni capacidades de archivos.
- **ACP es un protocolo, no un sandbox.** Desactivar capacidades del cliente
  no impide que el agente use herramientas internas. Antes de habilitarlo
  para estudiantes, demostrar que el perfil restringido y el aislamiento del
  proceso realmente bloquean esas herramientas; si no se puede, no habilitar
  el adaptador como tutor. La identidad anunciada por el proceso por sí sola
  tampoco prueba que el binario es confiable.
- Límites de mensajes y tiempo, cancelación del turno, cierre del proceso y
  sus hijos, recuperación sin reenviar automáticamente un turno incierto.
  No registrar prompts, respuestas, secretos ni argumentos de herramientas.
- Antes del lanzamiento: agente falso para errores y carrera de cancelación;
  prueba consentida con una cuenta real por adaptador y por plataforma
  anunciada. Verificar login vencido, cambio de cuenta, dos clases aisladas,
  caída en mitad del turno y ausencia de efectos en archivos del estudiante.

La prueba exploratoria en Windows solo envió `initialize` a Devin. No creó
sesiones, no hizo inferencia, no comprobó cuotas ni modificó credenciales.
