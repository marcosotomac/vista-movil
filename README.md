<div align="center">

<img src="icons/128.png" alt="Vista Móvil" width="84" height="84" />

# Vista Móvil

**Simulador móvil multi-dispositivo y estudio de grabación 60 fps / 3D para navegadores Chromium.**

[![CI](https://github.com/marcosotomac/vista-movil/actions/workflows/ci.yml/badge.svg)](https://github.com/marcosotomac/vista-movil/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/marcosotomac/vista-movil?color=007aff&label=release)](https://github.com/marcosotomac/vista-movil/releases)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-34c759)](manifest.json)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-5856d6)](scripts/verify.mjs)
[![License: MIT](https://img.shields.io/badge/license-MIT-black)](LICENSE)

*Sin bundler · Sin dependencias · 100 % local · WebGL2 + WebCodecs + Insertable Streams*

</div>

---

## Capturas reales exportadas desde Vista Móvil

<table>
  <tr>
    <td width="67%" align="center">
      <img src="docs/media/studio-3d-screen-16x9-blur-hud.png" alt="Estudio 16:9 Solo pantalla con 3D WebGL2, blur vivo, teclado iOS y HUD de teclas" />
      <br />
      <sub><strong>16:9 · Solo pantalla · 3D WebGL2 + Auto-Zoom nativo + Fondo blur + Teclado iOS + HUD de teclas</strong></sub>
    </td>
    <td width="33%" align="center">
      <img src="docs/media/studio-3d-zoom-9x16.png" alt="Estudio 9:16 Dispositivo con 3D WebGL2 dinámico, zoom nativo y degradado Océano" />
      <br />
      <sub><strong>9:16 · Dispositivo · 3D Dinámico + Zoom 1.5× + Océano</strong></sub>
    </td>
  </tr>
</table>

---

## Características principales

### Simulador móvil y entorno realista
- **Catálogo completo:** iPhone (Dynamic Island, notch, botón Home e **iPhone Duo plegable** con posturas abierta, cerrada y semiabierta), Pixel, Galaxy, iPad y dimensiones personalizadas.
- **Vista multi-dispositivo:** comparación en paralelo con escala compartida, rotación, modo presentación y **sincronización de interacciones** (toques, scroll y escritura en el mismo origen).
- **Emulación nativa:** User-Agent y viewport táctil, teclados virtuales iOS y Android (claro/oscuro), **simulador de notificaciones Push** (iOS 18 / Android 15), geolocalización, idioma/zona horaria, tema claro/oscuro, accesibilidad visual (daltonismo/contraste) y modo preciso vía `chrome.debugger`.
- **Paleta de comandos (`⌘K`):** cambia de dispositivo, aplica presets multi-panel o ejecuta cualquier acción sin soltar el teclado.

### Estudio de grabación (estilo Recordly / Screen Studio)
- **Compositor GPU 60 fps en Web Worker (`rec-worker.js`):** perspectiva 3D WebGL2 con antialiasing SDF completo en esquinas y lados rectos, auto-zoom suave con resortes críticamente amortiguados proyectado a resolución nativa (`u_cam`), cadencia bloqueada en fase a **60.00 fps exactos** (monitores 60–240 Hz), fondos de estudio/imagen/blur vivo, burbuja de cámara arrastrable y HUD de teclas.
- **Formatos listos para publicar:** `Original`, `9:16` (`1080×1920`), `1:1` (`1440×1440`) y `16:9` (`1920×1080`) en modo **Dispositivo**, **Solo pantalla** o **Todos**.
- **Audio y pausa reales:** mezcla de pestaña + micrófono con limitador suave anti-saturación, pausa/reanudación con reloj virtual sincronizado, marcadores en vivo (`M`) y protección de narración por voz frente a la aceleración 4×.
- **Editor post-grabación integrado:** remux MP4 instantáneo sin recodificar (`mp4.js`, preservando discontinuidades `tfdt`), cortes A/B e intermedios, aceleración **4×** de pausas sin actividad, **keyframes de zoom** interactivos, recodificación H.264 + AAC por WebCodecs (`render-worker.js`), exportación **GIF**, fotograma PNG y compartir / arrastrar directo.

### QA, diseño y automatización
- **Inspector estilo Figma Dev Mode:** medidas, distancias entre elementos, tipografía, colores y copia de CSS.
- **Modo X-Ray (SPA-aware):** capas de layout, overflow horizontal, contraste/accesibilidad y jerarquía de encabezados con `MutationObserver`.
- **Privacidad / Blur:** difuminado puntual o detección automática de correos, teléfonos, tarjetas y contraseñas (enmascaradas con `WeakSet`).
- **Estudio de capturas y página completa:** capturas HD con fondo/sombra/formato, captura de scroll completo y **cortina Antes/Después** (en vivo y en Estudio).
- **Tomas repetibles y lotes:** graba flujos táctiles multi-página, reprodúcelos en otro dispositivo/idioma, expórtalos a **Playwright `.spec.ts`** o JSON y genera lotes multi-versión con una sola autorización de captura.

---

## Instalación

### Desde GitHub Releases (más rápido)
1. Descarga `vista-movil-v1.0.0.zip` desde [Releases](https://github.com/marcosotomac/vista-movil/releases) y descomprímelo.
2. Abre `chrome://extensions` en Helium, Chrome, Brave o Arc.
3. Activa **Modo desarrollador** y pulsa **Cargar descomprimida** eligiendo la carpeta extraída.

### Desde el código fuente
```bash
git clone https://github.com/marcosotomac/vista-movil.git
```
Carga la carpeta `vista-movil` en `chrome://extensions` → **Cargar descomprimida** y pulsa `Alt+Shift+M` (o el icono de la extensión) en cualquier pestaña.

---

## Atajos de teclado

| Atajo | Acción |
|---|---|
| `⌘K` | Abrir paleta de comandos |
| `Alt+Shift+M` | Abrir la pestaña actual en Vista Móvil |
| `R` | Rotar dispositivo activo |
| `V` | Abrir / detener grabación |
| `M` | Añadir marcador durante la grabación |
| `Shift+N` | Lanzar simulador de notificación Push |
| `Espacio` / `⌫` | Reproducir o eliminar selección en el editor |
| `Escape` | Cerrar modal / cancelar cuenta regresiva o modo activo |

---

## Arquitectura

```mermaid
flowchart LR
  BG["background.js\n(MV3 SW · DNR · Debugger)"] --> SIM["simulator.js\n(Escenario · Grabación · Editor)"]
  SIM <--> INJ["inject.js\n(Iframes · Touch · X-Ray · Inspector · Takes)"]
  SIM --> REC["rec-worker.js\n(Compositor 60 fps · WebGL2 3D · Zoom)"]
  REC --> MR["MediaRecorder\n(fMP4 H.264 + AAC)"]
  MR --> MP4["mp4.js\n(Demux + Remux elst sin pérdida)"]
  MP4 --> REND["render-worker.js\n(WebCodecs: Cortes · 4× · Zoom)"]
  MP4 --> GIF["gif-worker.js\n(Exportación GIF)"]
```

- **Núcleo:** `manifest.json`, `background.js`, `simulator.html`, `simulator.css`, `simulator.js`, `inject.js`, `devices.js`, `ui.js`.
- **Grabación y video:** `rec-worker.js`, `recbg.js`, `keyhud.js`, `mp4.js`, `timeline.js`, `render-worker.js`, `gif-worker.js`.
- **QA, estudio y automatización:** `takes.js`, `batch.js`, `shot-studio.js`, `overlay.js`, `annotate.js`, `push-sim.js`, `xray.js`, `palette.js`, `console-panel.js`.

---

## Desarrollo y verificación

```bash
# Validar sintaxis de los 21 módulos JS, manifest.json, higiene y pruebas unitarias
node scripts/verify.mjs

# Generar paquete .zip limpio listo para distribución (solo archivos de runtime)
node scripts/package.mjs
```

Documentación adicional:
- [AGENTS.md](AGENTS.md) — mapa técnico e invariantes críticas para agentes de código y contribuidores.
- [CONTRIBUTING.md](CONTRIBUTING.md) — flujo de desarrollo local y convenciones.
- [SECURITY.md](SECURITY.md) — privacidad 100 % local y justificación de permisos MV3.
- [CHANGELOG.md](CHANGELOG.md) — historial de versiones.

---

## Licencia

Distribuido bajo licencia [MIT](LICENSE).
