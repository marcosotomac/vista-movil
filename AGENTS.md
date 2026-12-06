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
| `rec-worker.js` | Compositor 60 fps en Web Worker: pacer bloqueado en fase, cámara virtual con resortes, proyección 3D WebGL2 + zoom nativo (`u_cam`), antialiasing SDF (`u_pad`), fondos, burbuja de cámara, HUD de teclas y reloj virtual de pausa/reanudación. |
| `recbg.js` | Presets de fondos de estudio e imagen de fondo persistida en IndexedDB. |
| `keyhud.js` | Agrupador de pulsaciones para la píldora de teclas en pantalla. |
| `mp4.js` | Parser fMP4 y escritor MP4 estándar con soporte `elst` y preservación de discontinuidades `tfdt` en video (`stts`) y audio (`elst`). |
| `timeline.js` | Funciones puras de línea de tiempo: detección de pausas (`detectIdle`), segmentos (`segmentsOf`), cortes (`addCut`, `cutAround`) y zoom suave (`zoomAt`, `zoomCrop`). |
| `render-worker.js` | Recodificación H.264 + AAC vía WebCodecs (`VideoDecoder`/`VideoEncoder`/`AudioDecoder`/`AudioEncoder`) para cortes intermedios, tramos 4× y keyframes de zoom. |
| `gif-worker.js` | Generador de GIF animado en worker desde muestras decodificadas. |
| `takes.js` | Tomas repetibles, persistencia segura (nunca guarda contraseñas en claro), reproducción cross-device y exportación a Playwright `.spec.ts` / JSON. |
| `batch.js` | Grabación en lote multi-dispositivo/tema/idioma reutilizando una sola autorización de `getDisplayMedia`. |
| `shot-studio.js`, `overlay.js`, `annotate.js` | Estudio de capturas HD, comparador Antes/Después (cortina interactiva) y anotación en vivo. |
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

- **«Solo pantalla» y bug OOPIF de Chromium:** Con compositor activo (`canCompose`), **no** redimensionar `.device`/`.scaler`/`.sizer` antes o durante `getDisplayMedia()`; cambiar el layout del contenedor desescala los iframes de otro origen (p. ej. 402 → 503 px). Usar la clase `.rec-screen-only` (oculta `.cutout` y quita `border-radius` de `.screen`) y recortar vía `crop` en `rec-worker.js`.
- **WebGL2 3D + Auto-Zoom:** La cámara virtual (`u_cam`) se proyecta en el *vertex shader* y `cv` se compone 1:1 en `ctx` (`setTransform(1,0,0,1,0,0)`); no volver a escalar `cv` en 2D o el texto saldrá borroso. Mantener `u_pad = (4, 4)` en la pasada del dispositivo para preservar antialiasing SDF en lados rectos.
- **Pausa/reanudación en grabación:** `togglePause()` debe sincronizar `MediaRecorder`, `rec.worker` (`pause`/`resume` con reloj virtual `pausedTotal`) y `AudioContext.suspend()/resume()`, además de ignorar foco, teclas y marcadores mientras `rec.paused` es verdadero.
- **Cortes pegados a A o B:** Cuando `needsRender(segs, zooms)` es `false`, usar siempre `segs[0].s0` y `segs[0].s1` (no `ed.a * ed.dur` / `ed.b * ed.dur`) tanto en `editedBlob()` como en `exportGif()`.
- **Jerarquía de `z-index`:** `#toast` (`60`) > `#cmdk` (`40`) > `#shotstudio` (`35`) > `#batchmodal` (`30`) > `#recdone` (`25`).
- **Privacidad de contraseñas:** Los campos de contraseña nunca deben persistirse en claro en `chrome.storage.local`, tomas ni exportaciones Playwright; mantener el rastreo por `secretEls` (`WeakSet`) incluso si el usuario alterna `type="password" → "text"`.
- **Sincronización multi-dispositivo:** Solo replicar interacciones entre paneles del mismo `origin`.
