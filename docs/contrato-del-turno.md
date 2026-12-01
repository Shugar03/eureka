# Contrato del turno interactivo

El límite de 12 pasos del profesor y el de 24 pedidos de inferencia HTTP
resuelven problemas distintos. El segundo incluye los reintentos de transporte
y las llamadas auxiliares esperadas dentro del turno. Las esperas de inferencia
comparten un plazo de cinco minutos. Una investigación que ya pasó al worker
queda fuera: detener al profesor no cancela esa tarea independiente.

| Si pasa esto | Garantía |
|---|---|
| El historial de clase supera el tamaño habitual | Se recorta historia anterior, no la última consigna. Si el alumno respondió una tarjeta, viajan juntas la pregunta y la respuesta. Se estiman instrucciones, herramientas y estado de la app, y se reserva espacio para contestar. |
| Ni recortando lo anterior entra la consigna completa | Se avisa antes de pedirle una respuesta al profesor. El mensaje original queda en la sesión; no se sustituye por un resumen. El presupuesto es una estimación, no el tokenizador exacto de cada proveedor. |
| El proveedor cierra la conexión sin confirmación terminal | Se descarta esa respuesta. Ninguna herramienta de ella se ejecuta; no se revierten los pasos anteriores. |
| Se pulsa Detener durante una espera de inferencia | La espera se interrumpe incluso si no llegó ningún byte. No se mata una escritura local a mitad de guardar. |
| Un lote entero devuelve los mismos errores dos veces seguidas | Se termina el turno. Un cambio de argumentos, error o un resultado exitoso permite seguir. |
| El profesor manda una acción a la interfaz | Sólo recibe éxito cuando el manejador de pantalla termina sin error. Si falta la confirmación después de cinco segundos, el resultado es incierto y no se reenvía esa orden en el mismo turno. No es una transacción distribuida ni una confirmación de que el usuario vio el cambio. |
| No se puede guardar una investigación terminada | El resultado vuelve a la cola en memoria. Se reintenta en la próxima entrega sin repetir la búsqueda ni agregar otra tarjeta. No sobrevive a la terminación del proceso: al reiniciar, los pendientes se señalan como interrumpidos. |

El diagnóstico `agent_turn` de stderr incluye un identificador aleatorio, el
desenlace, la cantidad de pedidos de inferencia intentados, el tiempo hasta
el primer texto del profesor (si lo hubo) y la duración. No incluye contenido
de mensajes, argumentos de herramientas ni claves. No es telemetría remota.

Para verificar sin credenciales: `cargo test --manifest-path src-tauri/Cargo.toml
--locked --lib` y `npm run test:unit -- src/components/SessionView.test.tsx`.
Las pruebas del loop usan un proveedor HTTP simulado; las pruebas manuales con
proveedores reales están marcadas `ignore`.
