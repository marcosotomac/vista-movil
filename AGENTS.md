# AGENTS.md — Vista Móvil

Guía técnica para agentes de código que trabajen en este repositorio.

## Resumen del proyecto

- **Tipo:** Extensión Chrome Manifest V3 (ES Modules puros, sin bundler, sin `package.json` ni dependencias externas).
- **Idioma de la UI y comentarios:** Español.
- **Compatibilidad objetivo:** Chromium ≥ 116 (Helium / Chrome en macOS Retina como entorno principal).

## Mapa de módulos

| Archivo | Responsabilidad |
|---|---|
| `manifest.json` | Configuración MV3, permisos (`declarativeNetRequest`, `scripting`, `storage`, `contextMenus`, `debugger`) y atajos. |
| `background.js` | Service worker: cabeceras iframe/UA, puente de emulación `chrome.debugger`, menú contextual y apertura del simulador. |
| `simulator.html`, `simulator.css`, `simulator.js` | Escenario principal, ciclo de vida de paneles, toolbar, grabación, editor `#recdone`, capturas y orquestación. |
| `inject.js` | Inyectado en iframes del simulador: eventos táctiles, ripples, teclado virtual, X-Ray, Inspector Dev Mode, blur de privacidad, registro/reproducción de tomas y enmascarado de contraseñas (`secretEls` `WeakSet`). |
| `devices.js` | Catálogo de dispositivos, marcos, recortes (Dynamic Island, notch, punch-hole, Duo plegable) y layouts. |
| `compositor.js` | Compositor compartido (módulo con estado): cámara virtual con resortes, proyección 3D WebGL2 + zoom nativo (`u_cam`), antialiasing SDF (`u_pad`), fondos, sombra (`shadow`), botones laterales (`hw`), burbuja de cámara, HUD de teclas, cursor y zoom planificado (`plan`). Todo recibe el instante `now` explícito. |
| `rec-worker.js` | Grabación en vivo: pacer de 60 fps bloqueado en fase y reloj virtual de pausa; además guarda la «toma» (captura cruda H.264 + cámara + registro de eventos con el mismo reloj, `t0` = inicio de MediaRecorder). |
| `compose-worker.js` | Recomposición del editor desde la toma: `still` (un fotograma) y `render` (rejilla exacta de 60 fps + audio original vía `writeMp4`). Cada petición importa una instancia nueva de `compositor.js?i=N` y deja obsoleta la anterior. |
| `motion.js` | Movimiento de estudio compartido por `rec-worker.js` y `render-worker.js`: resorte críticamente amortiguado exacto, dedo suavizado (`SmoothCursor`), campo de desenfoque de cámara (`cameraBlur`) y pasada WebGL2 (`MotionBlur`). Matemática pura probada en `scripts/verify.mjs`. |
| `loudness.js` | Sonoridad BS.1770-4 (filtro K, compuertas), ganancia acotada y limitador con anticipación. Matemática pura, probada en `scripts/verify.mjs`. |
| `audio-worker.js` | Normaliza el audio al abrir el editor (dos pasadas WebCodecs). Mide el retardo del códec AAC con un impulso y descarta esas muestras: sin eso el audio sale ~30 ms tarde. El editor sustituye la pista con `withAudio` en `ed.orig` y en `ed.parsed`. |
| `recbg.js` | Catálogo de fondos (`BG_PRESETS`: lineales `a/b` y de malla `base/blobs`), muestras CSS y render a tamaño exacto; imagen de fondo persistida en IndexedDB. Las muestras de los tres paneles se generan desde el catálogo (`fillBgSwatches`). |
| `keyhud.js` | Agrupador de pulsaciones para la píldora de teclas en pantalla. |
| `mp4.js` | Parser fMP4 y escritor MP4 estándar con soporte `elst` y preservación de discontinuidades `tfdt` en video (`stts`) y audio (`elst`). El video se alinea a la rejilla de 1/60 s desde el primer frame (MediaRecorder sella al recibir, con vaivén). |
| `timeline.js` | Funciones puras de línea de tiempo: detección de pausas (`detectIdle`), segmentos (`segmentsOf`), cortes (`addCut`, `cutAround`) y zoom suave (`zoomAt`, `zoomCrop`). |
| `render-worker.js` | Recodificación H.264 + AAC vía WebCodecs (`VideoDecoder`/`VideoEncoder`/`AudioDecoder`/`AudioEncoder`) para cortes intermedios, tramos 4× y keyframes de zoom. |
| `gif-worker.js` | Generador de GIF animado en worker desde muestras decodificadas. |
| `takes.js` | Tomas repetibles, persistencia segura (nunca guarda contraseñas en claro), reproducción cross-device y exportación a Playwright `.spec.ts` / JSON. |
| `batch.js` | Grabación en lote multi-dispositivo/tema/idioma reutilizando una sola autorización de `getDisplayMedia`. |
| `shot-studio.js`, `overlay.js`, `annotate.js` | Estudio de capturas HD, comparador Antes/Después (cortina interactiva) y anotación en vivo. El estudio pinta el objeto plano (marco + captura + anotaciones) y, con perspectiva, lo proyecta con WebGL2 (`glProject`); el puntero vuelve a coordenadas de la captura con la homografía inversa (`lastMap`). En escritorio recibe la captura sin bisel (`desk`) y dibuja la ventana o la MacBook. |
| `push-sim.js`, `xray.js`, `palette.js`, `console-panel.js`, `ui.js` | Simulador Push iOS/Android, capas X-Ray, paleta `⌘K`, consola de iframe y utilidades DOM/toast. |

## Verificación obligatoria tras cambios

### 1. Sintaxis de todos los `.js` y `manifest.json`
```bash
node -e '
const fs = require("fs"), cp = require("child_process"), path = require("path");
for (const f of fs.readdirSync(".").filter(f => f.endsWith(".js")).sort()) {
  const src = fs.readFileSync(f, "utf8");
  const isMod = /^\s*(import|export)\b/m.test(src);
  const r = cp.spawnSync(process.execPath, isMod ? ["--input-type=module", "--check"] : ["--check"], { input: src, encoding: "utf8" });
  if (r.status !== 0) { console.error("FAIL:", f, r.stderr); process.exit(1); }
}
JSON.parse(fs.readFileSync("manifest.json", "utf8"));
console.log("ALL JS + manifest.json OK");
'
```

### 2. Verificación de salidas de video (si se toca grabación/render/mp4)
Comprobar que cualquier MP4 exportado pase sin advertencias ni errores de timestamps:
```bash
ffmpeg -v warning -i salida.mp4 -f null -
```

## Decisiones técnicas y gotchas críticos (no romper)

- **Captura al tamaño exacto (bug OOPIF de Chromium):** si el cuadro de la captura es más grande que el recorte de Element Capture, Chromium renderiza la pestaña a más densidad y los iframes de otro origen se maquetan más anchos (402 → 503/618 px), también en la ventana. Toda llamada a `getDisplayMedia()` pide `width`/`height` exactos del recorte en píxeles físicos, hacia abajo (`captureSize()` en `simulator.js`, `ctx.captureSize` en `batch.js`); con eso se puede reescalar el panel antes de capturar (enfoque `setSolo`). `applyConstraints()` después de `restrictTo()` no deshace la sobre-densidad. Pedir más resolución que la del recorte siempre rompe los iframes: no hay captura de video HiDPI posible. «Solo pantalla» con compositor sigue usando `.rec-screen-only` y el recorte `crop` del worker.
- **Fotos nativas con `chrome.debugger`:** `nativeShooter()` adjunta el depurador a la propia pestaña, sube `deviceScaleFactor` con `Emulation.setDeviceMetricsOverride` (`width/height: 0`, la ventana no cambia) y usa `Page.captureScreenshot` con `clip`. Así el iframe se rasteriza de nuevo y sale a la densidad real del dispositivo. `clip.scale` solo amplía el raster existente: no usarlo para ganar resolución. Si no se puede adjuntar (DevTools abierto), vuelve a `captureVisibleTab`. Siempre `close()` en `finally`.
- **Hover/pointer táctil en CSS:** en dispositivos táctiles, `inject.js` reescribe las reglas `@media (hover…/pointer…)` legibles (hojas, `@import`, `insertRule`, `replace(Sync)`) con el mismo `fixQuery` de `matchMedia`. Las hojas de otro origen sin CORS no se pueden leer y quedan igual.
- **WebGL2 3D + Auto-Zoom:** La cámara virtual (`u_cam`) se proyecta en el *vertex shader* y `cv` se compone 1:1 en `ctx` (`setTransform(1,0,0,1,0,0)`); no volver a escalar `cv` en 2D o el texto saldrá borroso. Mantener `u_pad = (4, 4)` en la pasada del dispositivo para preservar antialiasing SDF en lados rectos.
- **Barras del navegador:** `layout()` (devices.js) reserva `bottomBar` para la cápsula de Safari y marca `hideTop` donde la barra superior se va con el scroll. El estado minimizado (`p.barMin`) lo decide la página con el mensaje `bar` (inject.js, solo con scroll del documento); `viewH`/`viewTop` dan el viewport real. Con el teclado, inject.js pide `pan` cuando desplazar el documento no alcanza y el simulador traslada el iframe.
- **Rendimiento de grabación:** `MAX_PX` (compositor.js) limita el lienzo en vivo y la captura cruda a ~3,3 MP; por encima, el H.264 por hardware no llega a 60 fps. La captura cruda (`rawTrack`) va con `prefer-software`: dos codificadores por hardware a la vez hacen que MediaRecorder descarte fotogramas en silencio. El indicador de toque solo se dibuja con `touch: true` (teléfonos y tablets) y fases `down`/`move`.
- **Cursor suavizado y desenfoque:** `rec-worker.js` es un *module worker* (`new Worker(..., { type: 'module' })`) porque importa `motion.js`. Con «Cursor suavizado», `body.rec-cursor` oculta `.tdot`/`.tripple` para que el dedo no salga dos veces; el compositor lo dibuja con `project()`, que debe replicar exactamente el *vertex shader* 3D. El desenfoque compara estados reales de cámara entre frames (después de `clampView`), nunca las velocidades del resorte, y tras un frame con estela fuerza uno nítido (`fxPending`) para que el video no quede congelado a medio movimiento.
- **Toma y recomposición:** el margen capturado alrededor del dispositivo lleva pintado el fondo de la grabación, así que al recomponer con formato fijo `composeConfig` recorta a `geo.device` con `devRad` y el compositor redibuja sombra y botones (`hw`) en la máscara. En «Todos» el fondo y el formato quedan bloqueados por lo mismo. Los zooms `auto:true` de `ed.zooms` se convierten en `plan` y nunca van a `render-worker.js` (usa `mz()`).
- **Zoom del editor a 60 fps:** en `render-worker.js`, `emit` cuantiza cada frame al slot entero de 1/60 s y `fillSegZoom` ancla la rejilla de salida a `lastOut`; anclarla al frame de origen deja huecos de 26–33 ms cuando un frame llega antes de 1/60 s y se descarta.
- **Pausa/reanudación en grabación:** `togglePause()` debe sincronizar `MediaRecorder`, `rec.worker` (`pause`/`resume` con reloj virtual `pausedTotal`) y `AudioContext.suspend()/resume()`, además de ignorar foco, teclas y marcadores mientras `rec.paused` es verdadero.
- **Cortes pegados a A o B:** Cuando `needsRender(segs, zooms)` es `false`, usar siempre `segs[0].s0` y `segs[0].s1` (no `ed.a * ed.dur` / `ed.b * ed.dur`) tanto en `editedBlob()` como en `exportGif()`.
- **Jerarquía de `z-index`:** `#toast` (`60`) > `#cmdk` (`40`) > `#shotstudio` (`35`) > `#batchmodal` (`30`) > `#recdone` (`25`).
- **Privacidad de contraseñas:** Los campos de contraseña nunca deben persistirse en claro en `chrome.storage.local`, tomas ni exportaciones Playwright; mantener el rastreo por `secretEls` (`WeakSet`) incluso si el usuario alterna `type="password" → "text"`.
- **Sincronización multi-dispositivo:** Solo replicar interacciones entre paneles del mismo `origin`.
