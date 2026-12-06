# Política de Seguridad

## Arquitectura y privacidad

Vista Móvil funciona **100 % en local** dentro del navegador:

- **Sin telemetría ni servidores remotos:** ninguna captura, grabación, toma repetible o dato de navegación se envía a terceros.
- **Almacenamiento estrictamente local:** las preferencias y tomas se guardan en `chrome.storage.local` e IndexedDB del perfil del navegador.
- **Protección de contraseñas:** los campos `input[type="password"]` y con `autocomplete` de contraseña se rastrean en memoria (`WeakSet`) y se enmascaran automáticamente (`•` / `process.env.TEST_PASSWORD`) en el HUD de teclas, tomas repetibles y exportaciones de Playwright, incluso si el usuario muestra el campo temporalmente.
- **Aislamiento de origen:** la sincronización de interacciones entre múltiples paneles solo replica eventos entre iframes del mismo `origin`.

## Justificación de permisos MV3

| Permiso | Uso |
|---|---|
| `declarativeNetRequest` | Ajustar cabeceras de respuesta y User-Agent únicamente en los iframes cargados por el simulador. |
| `scripting` | Inyectar `inject.js` para eventos táctiles, teclado virtual, X-Ray, Inspector y privacidad. |
| `storage` | Persistir preferencias locales, dispositivos personalizados y tomas repetibles. |
| `contextMenus` | Añadir la opción «Abrir en Vista Móvil» al menú contextual. |
| `debugger` | Emulación precisa bajo demanda (geolocalización, idioma, zona horaria y métricas de dispositivo). |

## Cómo reportar una vulnerabilidad

Si encuentras un problema de seguridad, **no abras un issue público**. Escribe a través de [GitHub Security Advisories](https://github.com/marcosotomac/vista-movil/security/advisories/new) detallando:

1. Versión de la extensión y navegador (Helium / Chrome / Brave + SO).
2. Pasos mínimos para reproducir el problema.
3. Impacto estimado o prueba de concepto.

Responderemos con confirmación y plan de corrección lo antes posible.
