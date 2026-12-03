# Suscripciones y agentes locales: qué puede ofrecer Eureka

Revisión de fuentes oficiales: **2 de diciembre de 2026**. Caso evaluado:
app de escritorio de código abierto, instalada por el estudiante, con su
propia cuenta. No se presupone un acuerdo especial con ningún proveedor.
Esto es un criterio de diseño y lanzamiento, no un dictamen jurídico. Un
contrato institucional, la región, la edad o un cambio de plan pueden cambiar
la conclusión. No extrapolar a un SaaS, una cuenta por curso ni un proxy.

## OpenAI: dos integraciones distintas

- **Codex como agente:** OpenAI documenta [`codex app-server`](https://developers.openai.com/codex/app-server/)
  para clientes de terceros, incluso el modo en el que Codex gestiona el login
  y la renovación. Si el estudiante elige el agente, usar su proceso oficial,
  identificarse como Eureka y dejarle las credenciales. No importar la sesión
  de la terminal. La [licencia Apache 2.0 del código](https://github.com/openai/codex/blob/main/LICENSE)
  no concede acceso al servicio ni créditos.
- **Eureka como tutor que usa el plan ChatGPT:** hay un [canal oficial para
  apps abiertas y locales](https://developers.openai.com/siwc/token-sharing-open-source).
  El usuario autoriza **uso del plan**, no solo identidad. Los
  [términos de Sign in with ChatGPT](https://openai.com/policies/sign-in-with-chatgpt-terms/)
  §§1, 2 y 3.1 exigen identidad propia, flujo soportado, almacenamiento
  persistente de tokens local bajo control del usuario, privacidad informada
  y controles de consentimiento y revocación. El usuario debe poder usar su
  plan sin pagarnos ni mejorar a una edición paga. Las peticiones son para
  ese usuario desde un entorno que controla; **consentimiento expreso antes
  de usarlo en segundo plano**. No prestar o rotar cuentas, repartir cuota ni
  ofrecer una API general a otras herramientas. Para una oferta paga o
  alojada por nosotros, solicitar acceso antes del lanzamiento. Aplican
  también los [términos del servicio](https://openai.com/policies/service-terms/).
- **Hallazgo comprobado en el tag `v0.12.1`, `src-tauri/src/oauth.rs`:** usa
  PKCE y `originator=eureka`, pero el registro fijo y el callback corresponden
  al cliente de Codex; solicita scopes de identidad y renovación y llama a
  `chatgpt.com/backend-api/codex`. No coincide con el [registro público de
  aplicaciones OSS](https://developers.openai.com/siwc/token-sharing-open-source/sign-in):
  nombre real, identificador de instalación estable, registro propio por
  cuenta/workspace, autorización del plan y Responses en `api.openai.com/v1`.
  [También está documentado el uso con app-server](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server).
  **Decisión:** no validar ni ampliar el flujo anterior como conforme salvo
  acuerdo específico. Migrar, pedir autorización nueva, no reciclar los
  tokens anteriores ni borrar las clases. Auditar los pedidos en segundo
  plano del tutor antes de activar el nuevo flujo. Un HTTP 200 o un catálogo
  de modelos no acredita permiso contractual ni disponibilidad ilimitada.

## Google Antigravity: interfaz sí, modelo en préstamo no

- El [apartado 6 de los términos](https://antigravity.google/terms/) permite
  expresamente envolver el agente sin modificar con una UI de terceros por
  ACP, invocarlo como herramienta o subagente, usar la CLI headless y sus
  extensiones soportadas. La [FAQ de Google](https://antigravity.google/docs/faq/)
  confirma la distinción. El mismo apartado prohíbe usar sus credenciales
  fuera del runtime oficial, modificarlo o eludirlo, transformarlo en proxy
  de inferencia para otro loop, o compartir/agrupar/revender cupos.
- **Diseño admisible:** el estudiante elige «Consultar a Antigravity»,
  autoriza enviar su pregunta y, si quiere, dos fragmentos del PDF; Eureka
  invoca `agy acp` y muestra el resultado del agente. Antigravity sigue a
  cargo de su sesión, login y ejecución. **Diseño a descartar:** registrar
  `agy` como proveedor genérico al que Eureka manda cada llamada interna
  de diagnóstico, planificación, evaluación o reintento como si fuera Gemini
  API. Que el transporte sea ACP o headless no cambia ese límite.
- La [guía para clientes ACP](https://antigravity.google/docs/ide/extensions/acp/)
  dice que los modelos Gemini están disponibles en todos los clientes, y
  reserva los modelos de terceros a clientes enumerados; Eureka no es uno
  de ellos. Mostrar solo lo que anuncie para **Eureka**, no suplantar otro
  cliente. La [FAQ](https://antigravity.google/docs/faq/) indica que no está
  disponible para menores de 18. Las [condiciones y los planes](https://antigravity.google/docs/plans/)
  de una cuenta personal no se trasladan sin más a una cuenta institucional.
  Avisar que Google procesa interacciones: telemetría desactivada no equivale
  a procesamiento exclusivamente local (§§3–5).

## Anthropic: alojar Claude Code no es vender un tutor con cuota de Claude

- La [guía legal](https://code.claude.com/docs/en/legal-and-compliance),
  apartados *Can customers offer Claude Code in their products?* y
  *Authentication and credential use*, permite que el usuario inicie sesión
  directamente en el **binario original** con su suscripción, incluso si otra
  plataforma lo aloja. Salvo acuerdo distinto, la plataforma debe aceptar los
  [términos comerciales](https://www.anthropic.com/legal/commercial-terms),
  no modificar el binario ni ocultar o restringir métodos de autenticación,
  ni pagar, revender o intermediar el consumo del usuario. Respetar reglas de
  marca; identificación descriptiva no significa autorización de un logo.
- La misma guía distingue el producto de terceros que enruta pedidos con las
  credenciales personales de sus usuarios. No recoger ni intermediar tokens
  de Claude.ai. El [Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview)
  excluye ofrecer login o límites de Claude.ai para la app propia sin
  autorización previa; [`claude -p`](https://code.claude.com/docs/en/headless)
  es una interfaz programática del SDK, **no una excepción**. La instalación
  de un adaptador ACP por terceros tampoco concede ese permiso.
- **Decisión:** separar «Abrir Claude Code oficial» de «usar Claude como motor
  del tutor». No publicar la segunda modalidad sobre Pro/Max sin aprobación
  escrita de Anthropic; alternativa: canal de desarrollador autorizado y
  facturación explícita. No prometer que siempre se usará la suscripción:
  [una clave en el entorno puede tener prioridad](https://support.claude.com/en/articles/12304248-manage-api-key-environment-variables-in-claude-code).
  Para cuentas personales, revisar también la [edad mínima y los términos
  de consumo](https://www.anthropic.com/legal/consumer-terms).

## Cognition: ACP está documentado; el alcance del tutor público no

- La [guía oficial de Devin como agente ACP externo](https://docs.devin.ai/cli/acp/zed)
  describe login en navegador y agentes en clientes de terceros; los
  [planes individuales](https://docs.devin.ai/admin/billing/self-serve)
  incluyen cuota de CLI y no se pueden compartir entre varias personas.
- Los [Platform Terms](https://cognition.com/legal/platform-terms-of-service)
  §§2.1–2.3 otorgan un derecho no transferible ni sublicenciable, limitado
  a fines internos y usuarios autorizados. No poner el servicio a disposición
  de otros desde una cuenta propia. El permiso técnico para un editor y la
  existencia de planes individuales **no resuelven expresamente** si cubren
  una aplicación estudiantil pública de propósito general, aunque cada
  estudiante use su propio plan. Tampoco prueban que ese diseño esté prohibido.
- **Decisión:** para evaluar el protocolo basta un handshake sin inferencia.
  Antes de distribuir el tutor con Devin, pedir confirmación escrita sobre
  ese escenario preciso y la facturación individual. Si la universidad es
  cliente, revisar también su contrato y asientos autorizados.

## Hermes: licencia del agente, contrato del modelo

- La [licencia MIT](https://github.com/NousResearch/hermes-agent/blob/main/LICENSE)
  permite usar, modificar y distribuir el software. Si se redistribuye código
  o partes sustanciales, conservar avisos de copyright y licencia. Nous
  documenta [`hermes acp` para otros hosts](https://hermes-agent.nousresearch.com/docs/user-guide/features/acp).
  **Primer piloto:** Hermes oficial con un modelo local cuya licencia sea
  compatible, sin servicios, herramientas remotas ni fallback a otro proveedor.
- Si usa una API o suscripción externa, rigen además **el contrato y la
  facturación de esa ruta**; que el modelo aparezca en Hermes no la valida.
  Si usa [Nous Portal](https://hermes-agent.nousresearch.com/docs/integrations/nous-portal),
  sus [términos](https://portal.nousresearch.com/terms) §§5.2, 10.1–10.2
  protegen credenciales individuales, prohíben eludir límites y exigen
  consentimiento escrito para ofrecer acceso a terceros o automatizar
  peticiones con programas no provistos por Nous, entre otros supuestos.
  Hermes oficial sí es provisto por Nous; una UI ACP externa con automatización
  propia no obtiene por eso un permiso general para operar Portal. Confirmar
  ese alcance con Nous antes de ofrecerlo. No crear un cliente Portal propio
  con tokens de Hermes. Para menores, aplican las condiciones de edad y
  supervisión del Portal, no la licencia MIT.

## Condiciones de salida

1. Conservar por adaptador: fuente legal, versión/fecha revisada, modalidad,
   quién autentica y paga, público elegible y escenarios bloqueados. Revisar
   antes de publicar y al cambiar cuenta, modelo, proveedor o monetización.
2. Separar **agente externo** de **proveedor de inferencia**. Si el contrato
   permite uno, no habilitar automáticamente el otro. No permitir un
   fallback silencioso a otro pagador, cuenta o API ante un límite.
3. Explicar qué pregunta o fragmentos salen, quién los procesa y cómo
   desconectar. Usar material que el alumno tenga derecho a compartir;
   no enviar biblioteca, historial o apuntes en segundo plano por defecto.
   Respetar restricciones de edad, región y administrador. No confundir
   autenticación individual, autorización para procesar apuntes y permiso
   de publicación de la integración.
4. Para los casos dudosos, presentar al proveedor el diseño real: app
   de escritorio pública y abierta, tutor educativo, cuenta individual,
   ejecución local, material seleccionado, subconsultas previstas, sin
   redistribución de cuota. Preguntar si **esa modalidad** está cubierta y
   por qué plan. Conservar su respuesta antes de habilitar distribución.
