# Changelog

Todos los cambios notables de **Vista Móvil** se documentan en este archivo.
El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y [Versionado Semántico](https://semver.org/lang/es/).

## [Sin publicar]

### Añadido
- **Edición no destructiva del estilo:** la grabación guarda también la captura cruda (H.264) y un registro de toques, teclas y cámara. En el editor, el panel **Estilo** (`E`) cambia formato, fondo, margen, esquinas, sombra, zoom automático, 3D, cursor (tamaño y ocultar en reposo), desenfoque, teclas y cámara sin volver a grabar: vista previa al instante y recomposición completa a 60 fps.
- **Zoom automático editable:** los zooms que salen de los toques aparecen como bloques «Auto» en la línea de tiempo; se mueven, se alargan, cambian de intensidad o se borran.
- **Resolución de exportación:** 720p, 1080p, 1440p o 4K. Por defecto, la menor en la que la captura sale 1:1 sin reescalar; el codificador usa ~0,2 bits por píxel (hasta 80 Mbps) y el nivel H.264 5.2 para 4K a 60 fps.
- **Volumen normalizado:** al abrir el editor, el audio se mide según ITU-R BS.1770 y se lleva a −16 LUFS (hasta +12 dB) con un limitador con anticipación que deja los picos bajo −1 dBFS. Se compensa el retardo del códec AAC (la sincronía queda a 0,1 ms del original) y, si el audio ya está en su punto, no se recodifica.
- **Estudio de capturas renovado:** en escritorio, la captura sale en una ventana de Safari (semáforo, dirección con candado y barra teñida con el color de la web) o en una MacBook con notch, barra de menús de macOS, bisel, bisagra y base de aluminio. Perspectiva 3D (Izquierda, Derecha, Arriba) proyectada con WebGL2, con mipmaps y anisotropía para que el texto inclinado siga nítido. Las anotaciones quedan pegadas a la pantalla aun en perspectiva. Sombra en tres capas que sigue la silueta y grano de película fino en la foto exportada.
- **Fondos con forma:** Cintas, Coral, Rayos, Brasas, Rejilla y Prisma, además del fondo **Web**, que arma cintas con los colores dominantes de la propia página. Las muestras de los botones se pintan con el mismo generador.
- **Fondos de pantalla:** diez degradados de malla nuevos (Aurora, Atardecer, Lavanda, Menta, Durazno, Cítrico, Bosque, Ciruela, Hielo y Medianoche) en grabación, editor y estudio de fotos. Se generan por código al tamaño exacto del video o la foto, nítidos hasta 4K y con tramado contra bandas.
- **Cursor suavizado:** el compositor dibuja el dedo con trayectoria de resorte, estado presionado, onda al tocar y estela de movimiento, también en perspectiva 3D.
- **Desenfoque de movimiento:** pasada WebGL2 leve en paneos y acercamientos de la cámara virtual y en los keyframes de zoom del editor.
- **Fotos a resolución nativa:** capturas del dispositivo, de página completa y láminas a la densidad real de cada equipo (iPhone 18 Pro a 1206 × 2622), sin depender del tamaño de la ventana. La página completa ya no espera medio segundo entre tramos.
- **Enfoque al grabar:** con varios paneles, el dispositivo grabado ocupa el escenario con una transición suave y los demás se apartan sin recargarse. El video tiene más resolución de origen.
- Las webs dentro de teléfonos y tablets ya no aplican estilos `@media (hover: hover)` ni `(pointer: fine)`, igual que en un dispositivo táctil real.

### Corregido
- **Barra de Safari como en el iPhone:** ya no tapa la página. La web termina encima de la barra (un campo fijo abajo, como el de un chat, queda visible y se puede tocar) y la franja de la barra toma el color del pie de la página. Al bajar el documento la barra se minimiza a una cápsula con el dominio y la web gana ese alto (cambia `innerHeight`, como en iOS). Vuelve al subir, arriba del todo, al final de la página, al tocarla o al abrir otra página. El scroll de un contenedor interno no la mueve, igual que en Safari.
- **Teclado de iOS:** si el campo enfocado queda bajo el teclado, se desplaza el documento y, si no alcanza (campos fijos), toda la vista sube como en Safari, sin cambiar `innerHeight`. Encima del teclado aparece la barra de formularios con ‹ › para pasar de campo y ✓ para cerrarlo. En los iPhone con botón de inicio el teclado ya no deja franja vacía abajo.
- **Chrome en Android:** la barra de direcciones se va con el scroll y vuelve al subir (Safari horizontal hace lo mismo), y muestra el contador de pestañas y el menú ⋮. El teclado tapa la página sin achicarla, como Chrome desde la versión 108, salvo que la web pida `interactive-widget=resizes-content`.
- **Grabación fluida en todos los dispositivos:** escritorios grandes salían a 20–25 fps porque el H.264 por hardware no sostiene 60 fps sobre ~3,3 MP. Con «Original», el lienzo se limita a ~3,3 MP (escalado de alta calidad) y la captura cruda del editor se codifica por software para no competir con MediaRecorder. Medido en Apple M3: ~58 fps en iPhone, Pixel, iPad Pro 13, MacBook Pro 16 y monitor QHD.
- **Indicador de toque:** el círculo ya no persigue al puntero. En teléfonos y tablets aparece solo mientras se toca, como en las grabaciones de iOS/Android; en escritorio no se dibuja, porque la flecha real ya sale en la captura.
- Al grabar con varios paneles, Chromium ampliaba la captura y los iframes se maquetaban 1,25–1,5 veces más anchos (402 → 618 px). Ahora la captura se pide al tamaño exacto del dispositivo: el video sale píxel a píxel y la web se ve con su ancho real.
- Bitrate de grabación y exportación con techo de 40 Mbps por resolución. La exportación con zoom ya no usa solo el promedio del original (≈2 Mbps en tomas quietas), que dejaba bloques al mover la cámara.
- Las rampas de zoom del editor salían con huecos de 26–33 ms cuando la grabación tenía frames muy juntos; ahora salen a 60 fps exactos.
- Los videos guardados y exportados llevan cada fotograma en la rejilla exacta de 1/60 s. Antes MediaRecorder dejaba ±2 ms de vaivén, ffmpeg leía 90000 fps y avisaba de marcas de tiempo repetidas.

## [1.0.0] — 2026-12-06

### Añadido
- **Simulador móvil multi-panel (MV3):** catálogo de dispositivos iOS, Android, iPad, tamaño personalizado e iPhone Duo plegable (abierto, cerrado y semiabierto), teclados virtuales nativos claro/oscuro, simulador Push (iOS 18 / Android 15), geolocalización, idioma/zona horaria, daltonismo, modo presentación y paleta `⌘K`.
- **Estudio de grabación 60 fps tipo Recordly:** compositor en Web Worker con WebGL2 3D, antialiasing SDF completo en esquinas y lados rectos, zoom automático proyectado a resolución nativa, cadencia bloqueada en fase para monitores de 60–240 Hz, fondos de estudio/imagen/blur vivo, burbuja de cámara, HUD de teclas, pausa/reanudación con reloj virtual, mezcla de audio con limitador y protección de voz ante 4×.
- **Editor de video integrado:** remux MP4 sin pérdida con preservación de discontinuidades `tfdt`, cortes A/B e intermedios, aceleración 4× de pausas, keyframes de zoom suave, recodificación H.264 + AAC por WebCodecs, exportación a GIF, extracción de fotograma PNG y compartir / arrastrar directo.
- **Herramientas de QA y diseño:** Inspector estilo Figma Dev Mode, modo X-Ray reactivo a SPAs, privacidad/blur automático, estudio de capturas HD, captura de página completa, cortina Antes/Después y anotación en vivo.
- **Automatización:** tomas repetibles multi-página con enmascarado de contraseñas, exportación a Playwright `.spec.ts` / JSON y grabación en lote multi-dispositivo/tema/idioma con una sola autorización de captura.
- **Infraestructura del repositorio:** scripts de verificación y empaquetado sin dependencias (`scripts/verify.mjs`, `scripts/package.mjs`), CI/Release con GitHub Actions, plantillas de issues/PR y guía `AGENTS.md`.
