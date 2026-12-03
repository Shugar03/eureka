# Laboratorio de dictado en Windows

La métrica principal es **soltar el micrófono → ver texto en el borrador**.
No es lo mismo que el tiempo del motor ni que medir la grabación completa.
Usar una compilación optimizada, el mismo clip y la misma máquina. No correr
otros benchmarks ni compilar mientras se comparan dos candidatos.

## Reproducir

Con Node 24, las dependencias del proyecto y los modelos ya descargados, se
puede correr desde PowerShell:

```powershell
node scripts/bench-dictation.mjs C:\ruta\eureka.exe C:\ruta\speech C:\ruta\clip.webm
```

La carpeta `speech` contiene `parakeet-v3`, `whisper-tiny` o `whisper-base`.
Pasar los IDs deseados al final si no están los tres. El script no descarga
modelos, no usa claves, no accede al micrófono y no toca el perfil instalado.
Abre un proceso y un perfil temporal nuevos por modelo. Enlaza la carpeta de
pesos existente en lugar de copiarla; no borra ni modifica los pesos.

Para generar el mismo **contenido** de prueba en Windows con la voz española
Helena y FFmpeg, desde una carpeta de laboratorio nueva:

```powershell
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$s.SelectVoice('Microsoft Helena Desktop')
$s.SetOutputToWaveFile((Join-Path $PWD 'voz.wav'))
$s.Speak('Hoy quiero entender por qué la derivada mide la pendiente de una curva. En clase aprendimos a calcularla, pero todavía me cuesta explicar con mis palabras qué pasa cuando los dos puntos están cada vez más cerca.')
$s.Dispose()
ffmpeg -i voz.wav -af apad -t 15 -ar 48000 -ac 1 -c:a libopus clip.webm
```

El mismo blob WebM/Opus entra en el manejador real de `MediaRecorder.onstop`
del chat. Lo simulado es la captura; WebAudio, IPC, motor y actualización de
React son reales. Por defecto se simulan 15 s entre empezar y terminar de
grabar (`LAB_RECORD_MS`) y se hacen cuatro dictados (`LAB_RUNS`). La primera
ejecución de cada modelo está en frío **para la app**: no se vacía la caché de
disco de Windows. Las tres siguientes reutilizan el motor.

## Qué registrar

- `totalMs`: hasta que el texto está en el campo (resolución de un frame).
- `prepareMs`: desde terminar hasta enviar el pedido IPC, incluida la conversión a WAV y la serialización.
- `requestMs`: desde el envío IPC hasta recibir la respuesta; incluye carga, espera del motor e inferencia, no solo cómputo.
- `warmupMs`: duración del pedido para preparar el motor durante la grabación; `null` en versiones sin esa operación. No se suma a `totalMs`.
- Cantidad de palabras y hash del texto para detectar si dos pruebas hicieron trabajo distinto sin registrar la transcripción.

## Línea base: Eureka 0.12.1

Windows, Ryzen 5 4500 (6 núcleos), CPU, clip de 15 s (12,29 s de voz
sintética y el resto silencio). Resultados en segundos, medidos desde
detener, una muestra fría y tres calientes por modelo:

| Voz | Primer dictado | Siguientes | Mediana caliente |
| --- | ---: | --- | ---: |
| Parakeet v3 | 19,09 | 1,40 / 1,51 / 1,33 | 1,40 |
| Whisper tiny | 6,73 | 2,90 / 3,15 / 3,61 | 3,15 |
| Whisper base | 9,57 | 6,00 / 6,37 / 6,11 | 6,11 |

En esta primera serie, sin precarga en la app, se inyectó el clip al instante
de pulsar detener. La preparación previa al envío tomó entre 137 y 333 ms;
el mayor tiempo se fue **después** del envío. No es una medición de calidad
lingüística ni una comparación con Hex. Para una comparación con otro
programa hay que fijar el clip, hardware, backend local/remoto y si devuelve
texto parcial mientras se habla.

## Comparación con precarga al encender el micrófono

Dos ejecutables optimizados, mismo clip y equipo, sin compilación en paralelo,
15 s entre encender y apagar el micrófono en **ambas** versiones. Se hizo
un primer dictado y una repetición por celda, no una estimación de p95:

| Voz | 0.12.1 primero / segundo | Con precarga primero / segundo |
| --- | ---: | ---: |
| Whisper base | 10,06 s / 6,43 s | 6,40 s / 5,89 s |
| Parakeet v3 | 12,03 s / 1,37 s | 1,61 s / 1,22 s |

En cada modelo, los cuatro textos tuvieron el mismo SHA-256. En la candidata,
preparar Parakeet tomó 6,78 s **durante la grabación** y, al soltar, el pedido
de transcripción tomó 1,38 s. Esto reduce la espera percibida sin acelerar la
inferencia misma. Un dictado muy corto todavía puede terminar antes de que el
modelo esté listo. La diferencia entre los arranques en frío de las dos
series originales también muestra por qué no conviene prometer un tiempo fijo.
