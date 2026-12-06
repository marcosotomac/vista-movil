# Vista Móvil

Extensión Manifest V3 para navegadores Chromium (Helium, Chrome, Brave, Arc) que convierte cualquier pestaña en un **simulador móvil y estudio de grabación/capturas de nivel nativo macOS**, sin dependencias externas ni paso de compilación.

## Características principales

### Simulador móvil y entorno
- **Catálogo de dispositivos:** iPhone (con Dynamic Island, notch, botón Home y plegable iPhone Duo con postura abierta/cerrada/semiabierta), Pixel, Galaxy, iPad y tamaño personalizado.
- **Varios dispositivos en simultáneo:** vista comparativa con escala compartida, rotación, modo presentación y **sincronización de interacciones** (toques, scroll y escritura replicados en el mismo origen).
- **Emulación realista:** User-Agent y viewport táctil, teclados virtuales nativos iOS y Android (claro y oscuro), simulador de notificaciones Push (iOS 18 / Android 15), geolocalización, idioma/zona horaria, tema claro/oscuro, accesibilidad visual (daltonismo/contraste) y modo preciso vía `chrome.debugger`.
- **Paleta de comandos (`⌘K`):** acceso rápido a cualquier dispositivo, preset multi-dispositivo, acción o recarga de la extensión.

### Estudio de grabación (estilo Recordly / Screen Studio)
- **Compositor GPU 60 fps en Web Worker (`rec-worker.js`):** perspectiva 3D WebGL2 con antialiasing SDF completo en esquinas y lados rectos, zoom automático suave con resortes críticamente amortiguados proyectado a resolución nativa, fondos (sólido, degradados de estudio, imagen propia o blur vivo), burbuja de cámara arrastrable/escalable y HUD de teclas en pantalla.
- **Formatos listos para publicar:** `Original`, `9:16` (1080×1920), `1:1` (1440×1440) y `16:9` (1920×1080), en modo **Dispositivo**, **Solo pantalla** o **Todos**.
- **Audio y pausa:** mezcla de audio de pestaña + micrófono con limitador suave para evitar saturación, pausa/reanudación con reloj virtual sincronizado y marcadores en vivo (`M`).
- **Editor post-grabación integrado:** recorte A/B instantáneo sin recodificar (`mp4.js`), cortes en medio, aceleración **4×** de pausas sin actividad (protegiendo narración por micrófono), **keyframes de zoom** interactivos, exportación MP4 (H.264 + AAC por WebCodecs), **GIF**, extracción de fotograma PNG y compartir / arrastrar directo.

### QA, inspección y capturas
- **Inspector estilo Figma Dev Mode:** cajas, distancias entre elementos, tipografía, colores y copia de CSS.
- **Modo X-Ray (SPA-aware):** capas de layout, overflow horizontal, contraste/accesibilidad y encabezados.
- **Privacidad / Blur:** difuminado puntual o detección automática de correos, teléfonos, tarjetas y contraseñas.
- **Estudio de capturas y página completa:** capturas HD con fondo/sombra/formato, captura de scroll completo y **cortina Antes/Después** (en vivo sobre el dispositivo y en el Estudio de capturas).
- **Tomas repetibles y grabación en lote:** graba secuencias táctiles multi-página (enmascarando contraseñas), reprodúcelas en otro dispositivo/idioma, expórtalas a **Playwright `.spec.ts`** o JSON y genera lotes multi-dispositivo/tema/idioma con una sola autorización de captura.

## Instalación local (Helium / Chrome)

1. Clona este repositorio:
   ```bash
   git clone https://github.com/marcosotomac/vista-movil.git
   ```
2. Abre `chrome://extensions` en Helium o Chrome.
3. Activa **Modo desarrollador** (esquina superior derecha).
4. Pulsa **Cargar descomprimida** y selecciona la carpeta `vista-movil`.
5. Haz clic en el icono de **Vista Móvil** o pulsa `Alt+Shift+M` en cualquier pestaña.

## Atajos útiles

| Atajo | Acción |
|---|---|
| `⌘K` | Abrir paleta de comandos |
| `Alt+Shift+M` | Abrir la pestaña actual en Vista Móvil |
| `R` | Rotar dispositivo activo |
| `V` | Abrir / detener grabación |
| `M` | Añadir marcador durante la grabación |
| `Shift+N` | Lanzar simulador de notificación Push |
| `Espacio` / `⌫` | Reproducir o eliminar selección en el editor de video |
| `Escape` | Cerrar modal / cancelar cuenta regresiva o modo activo |

## Arquitectura

La extensión usa ES Modules puros y APIs nativas del navegador (WebGL2, WebCodecs, Insertable Streams, OffscreenCanvas, Web Audio), sin bundler ni dependencias de `npm`:

- `manifest.json` / `background.js` — Service worker MV3, reglas `declarativeNetRequest`, emulación `chrome.debugger` y menú contextual.
- `simulator.html` / `simulator.css` / `simulator.js` — Interfaz principal, gestión de paneles, grabación, editor de video y capturas.
- `inject.js` — Script inyectado en los iframes (toques, scroll, teclado virtual, X-Ray, Inspector, privacidad, reproducción de tomas).
- `rec-worker.js` / `recbg.js` / `keyhud.js` — Compositor de video 60 fps en worker (WebGL2 3D, auto-zoom, fondos, burbuja y teclas).
- `mp4.js` / `timeline.js` / `render-worker.js` / `gif-worker.js` — Demux/remux MP4 sin pérdida, motor de línea de tiempo y recodificación H.264+AAC / GIF.
- `takes.js` / `batch.js` — Tomas repetibles, exportación a Playwright `.spec.ts` y grabación en lote.
- `shot-studio.js` / `overlay.js` / `annotate.js` / `push-sim.js` / `xray.js` / `palette.js` / `console-panel.js` / `devices.js` / `ui.js` — Módulos especializados de UI y herramientas.

## Requisitos

- Navegador basado en Chromium ≥ 116 (probado principalmente en Helium sobre macOS).
- Sin dependencias de compilación ni runtime externo.
