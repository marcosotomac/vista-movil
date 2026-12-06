## Resumen

<!-- Qué cambia este PR y por qué -->

## Tipo de cambio

- [ ] Corrección (`fix`)
- [ ] Nueva funcionalidad (`feat`)
- [ ] Rendimiento / refactor (`perf` / `refactor`)
- [ ] Documentación / CI (`docs` / `chore`)

## Lista de verificación

- [ ] `node scripts/verify.mjs` pasa al 100 %
- [ ] Sin `console.log`, código muerto ni dependencias externas añadidas
- [ ] Probado en modo claro y modo oscuro
- [ ] Si afecta grabación/exportación: verificado con `ffmpeg -v warning -i salida.mp4 -f null -` sin advertencias
- [ ] Si afecta «Solo pantalla» o WebGL2 3D: revisadas las invariantes en `AGENTS.md`
