<div align="center">

<img src="icons/128.png" alt="Vista Móvil" width="96" height="96" />

# Vista Móvil

**Simulador multi-dispositivo y estudio de grabación 60 fps para navegadores Chromium.**<br />
Prueba tu web en 36 dispositivos a la vez y graba demos listas para publicar sin salir del navegador.

[![CI](https://github.com/marcosotomac/vista-movil/actions/workflows/ci.yml/badge.svg)](https://github.com/marcosotomac/vista-movil/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/marcosotomac/vista-movil?color=007aff&label=release)](https://github.com/marcosotomac/vista-movil/releases)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-34c759)](manifest.json)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-5856d6)](scripts/verify.mjs)
[![License: MIT](https://img.shields.io/badge/license-MIT-black)](LICENSE)

[**Descargar**](https://github.com/marcosotomac/vista-movil/releases/latest) ·
[Simulador](#-simulador) ·
[Estudio de grabación](#-estudio-de-grabación) ·
[QA y diseño](#-qa-y-diseño) ·
[Atajos](#%EF%B8%8F-atajos-de-teclado) ·
[Arquitectura](#-arquitectura)

<br />

<img src="docs/media/hero-multi-device.png" alt="Vista Móvil mostrando la misma página en un iPhone 18 Pro y un Pixel 9 lado a lado" width="100%" />

<sub>Captura real: iPhone 18 Pro y Pixel 9 con la misma página, barras del navegador nativas de cada sistema.</sub>

</div>

<br />

<table>
  <tr>
    <td align="center" width="25%"><h3>36</h3><sub>dispositivos: iPhone, Pixel, Galaxy, iPad, Surface y escritorio</sub></td>
    <td align="center" width="25%"><h3>60.00 fps</h3><sub>compositor WebGL2 en un Worker, cadencia fija en monitores de 60 a 240 Hz</sub></td>
    <td align="center" width="25%"><h3>0</h3><sub>dependencias, bundlers o servidores: todo corre en tu equipo</sub></td>
    <td align="center" width="25%"><h3>MP4 · GIF · PNG</h3><sub>en 9:16, 1:1, 16:9 u original, editables antes de exportar</sub></td>
  </tr>
</table>

---

## 📱 Simulador

Cada panel es un iframe con el viewport, el User-Agent y los eventos táctiles del dispositivo real. El marco, la isla dinámica, la barra de estado y la barra de direcciones de Safari o Chrome se dibujan alrededor del contenido sin tocar tu página.

<table>
  <tr>
    <td width="62%"><img src="docs/media/iphone-duo-postures.png" alt="iPhone Duo plegable cerrado y abierto" /></td>
    <td width="38%" valign="top">
      <h4>iPhone Duo plegable</h4>
      <p>Posturas cerrada, abierta y semiabierta con bisagra visible. Cambia con <kbd>D</kbd> y comprueba cómo responde tu layout al desplegarse.</p>
      <h4>Combinaciones</h4>
      <p>iPhone + Android, todos los tamaños de teléfono, teléfono + tablet, teléfono, tablet y escritorio, familia Apple y familia Android en un clic.</p>
      <h4>Interacción sincronizada</h4>
      <p>Toques, scroll y escritura se replican en todos los paneles del mismo origen.</p>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/media/ios-keyboard.png" alt="Teclado iOS en pantalla sobre un campo de búsqueda" width="300" /><br /><sub><b>Teclados iOS y Android</b><br />claro y oscuro, aparecen al enfocar un campo</sub></td>
    <td width="50%" align="center"><img src="docs/media/push-notification.png" alt="Notificación push simulada de iOS" width="300" /><br /><sub><b>Notificaciones push</b><br />banners de iOS 18 y Android 15 para demos (<kbd>⇧</kbd><kbd>N</kbd>)</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/media/apple-family-preset.png" alt="Combinación familia Apple con iPhone SE, iPhone 18 Pro, iPhone Duo y iPad mini" width="100%" />
  <br /><sub><b>Vista multi-dispositivo</b> · familia Apple con escala compartida; rota, presenta o captura todos a la vez</sub>
</p>

<details>
<summary><b>Todo lo que emula el simulador</b></summary>

<br />

| Área | Qué incluye |
|---|---|
| Dispositivos | iPhone SE → 18 Pro Max, iPhone Air, iPhone Duo, Pixel 7 → 11 Pro XL, Galaxy S24/S25/S26, Galaxy Z Fold 5, Redmi, Moto G, iPad mini/Air/Pro, Galaxy Tab S9, Surface Pro, MacBooks, monitores y tamaño libre |
| Identidad | User-Agent y Client Hints por dispositivo, pantalla táctil, `devicePixelRatio` |
| Entorno | Geolocalización, idioma, zona horaria, tema claro/oscuro, nivel de batería, red |
| Accesibilidad | Protanopia, deuteranopia, tritanopia, acromatopsia, visión borrosa y contraste reducido aplicados dentro del iframe |
| Capas | Superposición de un diseño exportado (Figma o cualquier imagen) con opacidad y alineación |
| Modo preciso | Emulación vía `chrome.debugger` cuando necesitas que el sitio vea un móvil de verdad |
| Navegación | Barra de URL, historial, recientes, abrir en pestaña y recarga de todos los paneles (<kbd>⌘</kbd><kbd>R</kbd>) |

</details>

---

## 🎬 Estudio de grabación

Graba el dispositivo, solo la pantalla o todos los paneles. El video sale compuesto con fondo, sombra, zoom automático y perspectiva 3D, sin pasar por un editor externo.

<table>
  <tr>
    <td width="67%" align="center">
      <img src="docs/media/studio-3d-screen-16x9-blur-hud.png" alt="Exportación 16:9 con perspectiva 3D, fondo desenfocado, teclado iOS y teclas en pantalla" />
      <br /><sub><b>16:9 · Solo pantalla</b> · 3D, auto-zoom, fondo desenfocado y teclas en pantalla</sub>
    </td>
    <td width="33%" align="center">
      <img src="docs/media/studio-3d-zoom-9x16.png" alt="Exportación 9:16 del dispositivo con 3D dinámico y zoom" />
      <br /><sub><b>9:16 · Dispositivo</b> · 3D dinámico, zoom 1.5× y fondo Océano</sub>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="36%" valign="top" align="center"><img src="docs/media/recording-setup.png" alt="Panel de grabación con modo, formato, fondo, zoom, 3D, micrófono, cámara y teclas" /></td>
    <td width="64%" valign="top">

#### Antes de grabar
- **Qué grabar:** dispositivo, solo pantalla o todos los paneles.
- **Formato:** original, `9:16` (1080×1920), `1:1` (1440×1440) o `16:9` (1920×1080).
- **Fondo:** 15 fondos generados a la resolución exacta del video (sobrios como Niebla u Océano y degradados de malla como Aurora, Atardecer o Lavanda), imagen propia o desenfoque en vivo.
- **Cámara y micrófono:** burbuja de cámara arrastrable y mezcla de audio de la pestaña con tu voz y limitador suave.
- **Teclas en pantalla:** muestra los atajos que pulsas durante la demo.
- **Cursor suavizado:** el dedo se dibuja en el video con trayectoria suave, onda al tocar y estela de movimiento; el temblor de la mano desaparece.
- **Desenfoque de movimiento:** los paneos y acercamientos de la cámara llevan un desenfoque leve, como una cámara real. También se aplica a los zooms que agregas en el editor.
- **Enfoque:** con varios dispositivos abiertos, el que grabas ocupa todo el escenario para que el video tenga más resolución; los demás vuelven al terminar.

#### Mientras grabas
- Pausa y reanuda sin saltos en el audio.
- Marca momentos con <kbd>M</kbd> para encontrarlos luego en el editor.
- Anota con flechas, óvalos y trazos (<kbd>A</kbd>) o censura datos sensibles (<kbd>B</kbd>).

</td>
  </tr>
</table>

<img src="docs/media/editor-timeline.png" alt="Editor posterior a la grabación con línea de tiempo, cortes, zoom, aceleración y exportación" width="100%" />

#### Después de grabar

| Acción | Cómo |
|---|---|
| Recortar inicio y fin | Arrastra las asas amarillas de la línea de tiempo |
| Cortar un tramo | <kbd>C</kbd> en el cabezal, <kbd>⌫</kbd> para quitarlo |
| Acelerar pausas 4× | Detecta los tramos sin actividad y protege los que tienen voz |
| Zoom manual | <kbd>Z</kbd> añade un keyframe de zoom que puedes mover y ajustar |
| Exportar | **Guardar video** (MP4 H.264 + AAC), **GIF**, fotograma PNG, compartir o arrastrar el archivo fuera |

El panel **Estilo** (`E`) recompone el video desde la captura cruda: cambia fondo, formato, márgenes, esquinas, sombra, zoom automático (bloques editables en la línea de tiempo), 3D, cursor y cámara sin volver a grabar, y elige la resolución de salida hasta 4K. `compose-worker.js` usa el mismo compositor que la grabación en vivo.

El audio sale con volumen normalizado (−16 LUFS, picos bajo −1 dBFS, medido según BS.1770), sin desfase con el video.

Sin cambios, el MP4 se re-empaqueta al instante sin recodificar. Con cortes, aceleración o zoom, `render-worker.js` lo recodifica con WebCodecs.

---

## 🔍 QA y diseño

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/media/xray-ux-audit.png" alt="Rayos X de UX móvil con contraste WCAG, alcance del pulgar y áreas seguras" /><br /><sub><b>Rayos X de UX móvil</b> (<kbd>X</kbd>)<br />objetivos táctiles menores de 44 px, overflow horizontal, contraste WCAG AA, alcance del pulgar y áreas seguras</sub></td>
    <td width="50%" align="center"><img src="docs/media/inspector.png" alt="Inspector con medidas, tipografía y color del elemento" /><br /><sub><b>Inspector estilo Dev Mode</b> (<kbd>I</kbd>)<br />medidas, distancias, tipografía, colores y copia de CSS con <kbd>C</kbd></sub></td>
  </tr>
</table>

| | Herramienta | Para qué |
|---|---|---|
| 📸 | **Estudio de capturas** | Capturas a resolución nativa del dispositivo (iPhone a 1206 × 2622); en escritorio, ventana de Safari o MacBook con notch y barra de menús; perspectiva 3D, fondo con los colores de la web, sombra en capas; página completa con scroll cosido; cortina antes/después |
| 🙈 | **Privacidad** | Difumina elementos a mano o detecta correos, teléfonos, tarjetas y contraseñas |
| 🔁 | **Tomas repetibles** | Graba un flujo táctil y reprodúcelo en otro dispositivo o idioma; exporta a Playwright `.spec.ts` o JSON |
| 📦 | **Lotes** | Genera capturas o videos de varias combinaciones con una sola autorización de captura |
| 🧾 | **Consola** | Errores y `console.*` de cada panel sin abrir DevTools |

<p align="center">
  <img src="docs/media/command-palette.png" alt="Paleta de comandos buscando la palabra graba" width="72%" />
  <br /><sub><b>Paleta de comandos</b> (<kbd>⌘</kbd><kbd>K</kbd>): dispositivos, combinaciones, ajustes y acciones con búsqueda difusa</sub>
</p>

---

## 🚀 Instalación

**Desde Releases** (recomendado)

1. Descarga `vista-movil-v1.0.0.zip` desde [Releases](https://github.com/marcosotomac/vista-movil/releases/latest) y descomprímelo.
2. Abre `chrome://extensions` en Helium, Chrome, Brave, Edge o Arc.
3. Activa **Modo desarrollador** → **Cargar descomprimida** → elige la carpeta.

**Desde el código**

```bash
git clone https://github.com/marcosotomac/vista-movil.git
```

Carga la carpeta en `chrome://extensions` y abre cualquier pestaña en el simulador con <kbd>Alt</kbd><kbd>Shift</kbd><kbd>M</kbd> o el icono de la extensión.

> Requiere un navegador Chromium reciente (WebCodecs, Insertable Streams y Element Capture).

---

## ⌨️ Atajos de teclado

<table>
  <tr><th colspan="2">Simulador</th><th colspan="2">Grabación y editor</th></tr>
  <tr><td><kbd>⌘</kbd><kbd>K</kbd></td><td>Paleta de comandos</td><td><kbd>V</kbd></td><td>Grabar / detener</td></tr>
  <tr><td><kbd>Alt</kbd><kbd>Shift</kbd><kbd>M</kbd></td><td>Abrir la pestaña actual</td><td><kbd>M</kbd></td><td>Marcador durante la grabación</td></tr>
  <tr><td><kbd>N</kbd></td><td>Agregar dispositivo</td><td><kbd>Espacio</kbd></td><td>Reproducir / pausar en el editor</td></tr>
  <tr><td><kbd>R</kbd></td><td>Rotar</td><td><kbd>C</kbd></td><td>Cortar en el cabezal</td></tr>
  <tr><td><kbd>D</kbd></td><td>Abrir / cerrar plegable</td><td><kbd>Z</kbd></td><td>Añadir zoom</td></tr>
  <tr><td><kbd>F</kbd></td><td>Mostrar / ocultar marco</td><td><kbd>⌫</kbd></td><td>Quitar corte o zoom seleccionado</td></tr>
  <tr><td><kbd>S</kbd></td><td>Captura del dispositivo</td><td><kbd>Enter</kbd></td><td>Guardar video</td></tr>
  <tr><td><kbd>P</kbd></td><td>Modo presentación</td><td><kbd>A</kbd></td><td>Dibujar sobre la pantalla</td></tr>
  <tr><td><kbd>O</kbd></td><td>Capa de diseño</td><td><kbd>B</kbd></td><td>Privacidad / desenfoque</td></tr>
  <tr><td><kbd>X</kbd></td><td>Rayos X</td><td><kbd>T</kbd></td><td>Tomas repetibles</td></tr>
  <tr><td><kbd>I</kbd></td><td>Inspector</td><td><kbd>⌘</kbd><kbd>Z</kbd></td><td>Deshacer trazo o censura</td></tr>
  <tr><td><kbd>⇧</kbd><kbd>N</kbd></td><td>Notificación push</td><td><kbd>Esc</kbd></td><td>Cerrar, cancelar o salir del modo activo</td></tr>
  <tr><td></td><td></td><td><kbd>E</kbd></td><td>Estilo del video en el editor</td></tr>
</table>

---

## 🧩 Arquitectura

```mermaid
flowchart LR
  BG["background.js<br/>Service worker · DNR · debugger"] --> SIM["simulator.js<br/>Escenario · grabación · editor"]
  SIM <-->|postMessage| INJ["inject.js<br/>Iframes · táctil · Rayos X · inspector · tomas"]
  SIM --> REC["rec-worker.js<br/>Compositor 60 fps · WebGL2 3D · zoom"]
  REC --> MR["MediaRecorder<br/>fMP4 H.264 + AAC"]
  MR --> MP4["mp4.js<br/>Remux sin recodificar"]
  MP4 --> REND["render-worker.js<br/>WebCodecs: cortes · 4× · zoom"]
  MP4 --> GIF["gif-worker.js<br/>Exportación GIF"]
```

<details>
<summary><b>Mapa de módulos</b></summary>

<br />

| Grupo | Archivos |
|---|---|
| Núcleo | `manifest.json` · `background.js` · `simulator.html` · `simulator.css` · `simulator.js` · `inject.js` · `devices.js` · `ui.js` |
| Grabación y video | `rec-worker.js` · `motion.js` · `recbg.js` · `keyhud.js` · `mp4.js` · `timeline.js` · `render-worker.js` · `gif-worker.js` |
| QA, estudio y automatización | `takes.js` · `batch.js` · `shot-studio.js` · `overlay.js` · `annotate.js` · `push-sim.js` · `xray.js` · `palette.js` · `console-panel.js` |

Las invariantes que no se deben romper (protocolo `{__vm:1, t}`, reloj de grabación, dts monótonos, límites de OOPIF) están en [AGENTS.md](AGENTS.md).

</details>

<details>
<summary><b>Cómo funciona la grabación</b></summary>

<br />

1. `getDisplayMedia` captura la pestaña al tamaño exacto del recorte, en píxeles físicos, y Element Capture (`restrictTo`) la recorta al escenario. Sin reescalado, los iframes conservan su ancho real.
2. `MediaStreamTrackProcessor` entrega los fotogramas a `rec-worker.js`, que los compone en un `OffscreenCanvas` WebGL2: fondo, sombra, perspectiva 3D con antialiasing SDF y zoom con resortes críticamente amortiguados. Mientras la cámara se mueve, una pasada WebGL2 promedia cada píxel a lo largo de su desplazamiento real (obturador de 180°), y el dedo se dibuja encima con su propio resorte y estela.
3. Un `MediaStreamTrackGenerator` emite el resultado a 60 fps exactos, con la cadencia anclada en fase al reloj de grabación.
4. `MediaRecorder` escribe fMP4; `mp4.js` lo re-empaqueta con `elst` y respeta las discontinuidades `tfdt` de las pausas.
5. Si editas, `render-worker.js` decodifica y recodifica con WebCodecs aplicando cortes, aceleración y keyframes de zoom.

</details>

<details>
<summary><b>Privacidad y permisos</b></summary>

<br />

Nada sale de tu equipo: no hay analítica, cuentas ni servidores. Las grabaciones viven en memoria hasta que las guardas y las imágenes de fondo en IndexedDB local.

| Permiso | Motivo |
|---|---|
| `declarativeNetRequest` | Quitar `X-Frame-Options`/`frame-ancestors` y fijar el User-Agent solo en los iframes del simulador |
| `scripting` | Inyectar `inject.js` en los paneles |
| `debugger` | Modo preciso de emulación, solo cuando lo activas |
| `storage` | Ajustes y dispositivos propios |
| `contextMenus` | “Abrir en Vista Móvil” desde el menú contextual |

Detalle completo en [SECURITY.md](SECURITY.md).

</details>

---

## 🛠️ Desarrollo

```bash
node scripts/verify.mjs    # sintaxis de los 22 módulos, manifest, higiene y pruebas unitarias
node scripts/package.mjs   # zip limpio con solo los archivos de runtime
```

Tras editar, recarga la extensión desde la paleta (**Recargar extensión Vista Móvil**). Cada push pasa por [CI](.github/workflows/ci.yml) y cada tag `v*` publica un release con el zip.

| Documento | Contenido |
|---|---|
| [AGENTS.md](AGENTS.md) | Mapa técnico e invariantes para agentes de código y contribuidores |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Flujo de desarrollo y convenciones de commits |
| [SECURITY.md](SECURITY.md) | Modelo de privacidad y reporte de vulnerabilidades |
| [CHANGELOG.md](CHANGELOG.md) | Historial de versiones |

---

<div align="center">

Distribuido bajo licencia [MIT](LICENSE).

</div>
