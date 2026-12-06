# Cómo contribuir a Vista Móvil

Gracias por ayudar a mejorar Vista Móvil. Este proyecto usa **ES Modules puros sin dependencias ni bundler**, por lo que empezar toma segundos.

## Flujo de desarrollo local

1. Haz fork y clona el repositorio:
   ```bash
   git clone https://github.com/marcosotomac/vista-movil.git
   cd vista-movil
   ```
2. Abre `chrome://extensions` en Helium o Chrome, activa **Modo desarrollador** y pulsa **Cargar descomprimida** seleccionando la raíz del repo.
3. Edita cualquier módulo y recarga con `⌘K` → **Recargar extensión Vista Móvil** (o desde `chrome://extensions`).

## Verificación antes de abrir un PR

Ejecuta siempre la verificación rápida:

```bash
node scripts/verify.mjs
```

Si modificas grabación, compositor o exportación de video:
- Comprueba que los MP4 generados pasen sin advertencias:
  ```bash
  ffmpeg -v warning -i salida.mp4 -f null -
  ```
- Revisa `AGENTS.md` para respetar invariantes críticas (OOPIF en «Solo pantalla», proyección WebGL2 3D+zoom 1:1, jerarquía `z-index` y privacidad de contraseñas).

## Convenciones

- **Estilo:** 2 espacios, comillas simples, punto y coma, UTF-8/LF (definido en `.editorconfig`).
- **Idioma:** UI, comentarios y documentación en español claro y conciso.
- **Sin dependencias externas:** prioriza APIs nativas del navegador (WebGL2, WebCodecs, OffscreenCanvas, Web Audio).
- **Commits:** [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `perf:`, `refactor:`, `test:`, `docs:`, `chore:`), un cambio lógico por commit.
