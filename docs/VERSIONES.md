# Versiones y Novedades

La versión de Map Creator sale de `CHANGELOG.md` (formato [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) en español).
Es la que se ve en el pie del menú del panel (enlace a Novedades), en el pie de la portada y en `/api/salud`
(`{"ok": true, "version": "0.12.1", "fecha": "2026-12-11", "commit": "abc1234"}`). El commit corto lo pone el despliegue (`OO_COMMIT`).

## Formato

```
## [0.13.0] - 2026-12-21
<!-- production: #90 · main: #86 #88 -->
### Agregado
- **Título corto.** Qué puede hacer ahora la persona, en una o dos frases.
### Arreglado
- **…** …
```

- Secciones, en este orden y solo si tienen algo: Agregado, Cambiado, Arreglado, Eliminado, Seguridad.
- Lenguaje para usuarios: qué notan y qué pueden hacer. Nada de archivos, funciones, tablas ni nombres técnicos.
- Una línea por punto (sin saltos dentro), con `**negrita**` al principio. Los comentarios `<!-- -->` no se ven en la app.
- La línea `main: #…` lista los PRs de `main` de esa versión: el borrador la usa para no repetirlos.
- Números 0.x hasta la 1.0 (roadmap oficial, `docs/roadmap/ROADMAP_OFICIAL.md`): cada lanzamiento quincenal sube el menor (0.13.0,
  0.14.0…) y tiene un tema; entre lanzamientos solo salen parches (0.13.1, 0.13.2…) con arreglos. La 1.0.0 es la apertura pública.
- `package.json` lleva el mismo número (el borrador lo pone y `comprobar` lo exige). El motor tiene el suyo (`VERSION` en `motor/src/lib.rs`).
- El paso de 1.12 a 0.12 se hizo una sola vez renumerando la historia (la 1.N.p pasó a ser la 0.N.p, con la misma fecha).
  `comprobar --base` lo acepta solo en ese caso (`versionBase` en `scripts/novedades.mjs`); después de la 1.0 no vuelve a valer.
- `## [Sin publicar]` se puede usar para ir apuntando: no cuenta como versión ni se muestra.

## Al publicar (antes del PR a production)

1. `npm run novedades` (= `node scripts/novedades.mjs borrador --escribir`): junta los PRs fusionados en `main` que faltan en
   `production`, los reparte por sección según el título y escribe arriba del CHANGELOG la versión nueva con la marca «borrador».
   Sin `--escribir` solo lo muestra; `--version X.Y.Z` fija el número.
2. Revisa el borrador: reescribe cada punto para usuarios, junta lo pequeño, quita lo interno y **borra la línea `<!-- borrador: … -->`**.
3. `npm run novedades:comprobar`, commit en `main` y el PR a `production`.

El flujo **Versión** (`.github/workflows/version.yml`) frena un PR a `production` si la versión no sube, si queda un borrador o si el
formato está mal. Al desplegar, `deploy.yml` exporta `OO_COMMIT` y la app lee `CHANGELOG.md` de la imagen.

## Aviso «Hay novedades»

La primera vez que alguien entra al panel tras una versión nueva sale un aviso con lo principal (Ver novedades / Ahora no) y un punto
rojo en Ayuda → Novedades. «Ahora no» cierra el aviso para esa versión; el punto se quita al abrir la página. Se guarda en la cuenta
(`preferencias.novedades_aviso` y `novedades_vista`), así que vale en cualquier navegador.

## StellarCode

Al terminar un despliegue, `deploy.yml` corre `node scripts/novedades.mjs reportar`. Mientras no estén definidos la variable
`STELLARCODE_VERSIONES_URL` y el secreto `STELLARCODE_TOKEN` en GitHub, solo avisa y no rompe nada. Cuando la API de versiones de
StellarCode exista, se definen esos dos y listo; si su contrato es distinto, se ajusta `reportar` (hoy manda
`{proyecto, version, fecha, commit, notas, entorno}` con `Authorization: Bearer`).

## Pruebas

- `python api/pruebas/prueba_novedades.py [url]`: los dos lectores (Python y Node) dan lo mismo, `comprobar` rechaza lo malo, el borrador
  clasifica, y con servidor `/api/salud` y `/api/novedades`.
- `node sitio/pruebas/prueba_novedades_nav.mjs <url> [capturas]`: aviso, punto rojo, página, versión en el pie, oscuro y móvil.
