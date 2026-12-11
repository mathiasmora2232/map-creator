# Primera persona: sin Ctrl, panel compacto y teclas configurables

Encargo de Mathias del 2026-12-11. Texto original:

> 1. Ctrl para agacharse NO: Ctrl+W cierra la pestaña del navegador (y Ctrl+otras teclas también hacen cosas del navegador). Quita Ctrl
>    de cualquier atajo del modo caminar. Agacharse solo con C (u otra tecla segura). Revisa todos los atajos del editor por choques con
>    el navegador (Ctrl+W/T/N/R/L/D, etc.).
> 2. El panel de Primera persona ocupa demasiado: hazlo compacto (una barra pequeña o plegable). La lista de teclas debe venir cerrada
>    por defecto o ir en un "?" / ayuda que se abre al pedirla. Los botones de modo pueden ser íconos con tooltip.
> 3. Teclas y ajustes configurables: que cada persona pueda cambiar los atajos (rebind) de caminar y del editor en general, más ajustes
>    como sensibilidad del ratón, velocidad, campo de visión, invertir Y. Pantalla de Ajustes > Teclas con detección de conflictos y
>    "restaurar por defecto"; se guarda por usuario (servidor si hay sesión, si no local).

## Qué se hizo

### 1. Sin Ctrl

- Agacharse es **C** (o la tecla que elija cada uno). Ctrl, Alt y Cmd no hacen nada en primera persona y no se pueden asignar: el
  navegador se queda con Ctrl+W (cierra la pestaña), Ctrl+T, Ctrl+N… aunque la página intente impedirlo, y agacharse con Ctrl mientras
  se anda con W cerraba la pestaña.
- Atajos del editor revisados:

| Atajo | Antes | Ahora |
| --- | --- | --- |
| Guardar la selección como pieza | Ctrl+Mayús+P (en Firefox abre una ventana privada; no se puede impedir) | **Mayús+P**, configurable |
| Guardar una versión | Ctrl+Mayús+S (captura de pantalla en Firefox) | **Alt+S**, configurable |
| Ctrl+Z, Ctrl+Y, Ctrl+C, Ctrl+V, Ctrl+D, Ctrl+G | — | Se quedan: la página sí puede quedárselos (el editor los frena siempre) |

- Los atajos personalizados no aceptan combinaciones del navegador (`RESERVADAS` en `editor/src/nucleo/teclas.ts`: Ctrl+W/T/N/Q/R/L,
  Ctrl+Tab, Ctrl+1…9, Ctrl+Mayús+W/T/N/P, F5, F11, F12, Alt+←/→…) ni las fijas del editor (`FIJAS`: Ctrl+Z, Supr, 1–5, W A S D…).
  Uno viejo guardado con una de esas vale el de fábrica y se borra al abrir.

### 2. Panel compacto

Una barra de una fila (38 px; antes unos 390): ícono, modo (Andando / Agachado / Volando), velocidad, seis botones de solo ícono
(atravesar paredes, linterna, techos, sonido, cámara viva, foto) con la tecla en el tooltip, y a la derecha:

- **tuerca**: campo de visión, sensibilidad, invertir Y y «Cambiar teclas…»;
- **?**: la lista de teclas, hecha con las que tiene puestas cada persona;
- **×**: salir.

La ayuda y los ajustes vienen siempre cerrados al entrar.

### 3. Teclas y ajustes configurables

Ventana **«Teclas y primera persona»**: Ajustes → Teclas, la tuerca del panel, «Cambiar teclas…» de la hoja de atajos (?) y
«Atajos personalizados…» de Buscar y seleccionar.

- **Primera persona**: sensibilidad del ratón (propia; sin tocarla, la de la cámara), campo de visión, velocidad, invertir el eje Y y
  dos teclas por acción (moverse, correr, saltar, agacharse, usar, atravesar, linterna, techos, nota, acercar, foto, sonido, cámara
  viva, velocidad, campo de visión y soltar el ratón). Las teclas son físicas (`KeyboardEvent.code`), como en los juegos. Las de
  símbolo de fábrica (+ − [ ]) valen también por su carácter, para teclados que no son de EE. UU.
- **Editor**: los atajos configurables de siempre (herramientas, gizmo, aislar, reflejar…).
- **Uso**: clic en una tecla y pulsar la nueva; Supr la quita; Esc cancela.
- **Choques**: una tecla en dos acciones se marca en rojo con un aviso. En el editor, la otra acción queda sin tecla y se avisa.
- **Restaurar por defecto**: deja de fábrica la pestaña abierta.
- **Dónde se guarda**: con sesión, en la cuenta (`usuarios.preferencias.teclas_editor`: `caminar`, `atajos`, `sens`, `invertirY`, `vel`,
  `fov`), así que valen en cualquier navegador y al abrir manda lo de la cuenta. Sin sesión (modo local), en el navegador.

## Código

- `editor/src/nucleo/teclas.ts` (`OOTeclas`): tabla de acciones, `accion(e)`, `pulsada(id, teclas)`, nombres, ventana, choques,
  reservadas y guardado.
- `editor/src/escena/caminar_pro.ts` (barra y teclas) y `caminar_vivo.ts`: preguntan a `OOTeclas`.
- `editor/src/nucleo/editor.ts`: `mirar` (`AJ.sensCaminar`, `AJ.invertirY`) y las teclas de moverse (`OOTeclas.esMovimiento`).
- `productividad.ts`: los atajos.
- «Restablecer ajustes» ya no borra teclas ni atajos, que tienen su propio «Restaurar».

## Prueba

`node editor/pruebas/prueba_primera_persona_nav.mjs <url> [capturas]` (cuenta de prueba nueva). Comprueba:

- Ctrl no agacha y C sí;
- la barra es de una fila y la ayuda viene cerrada;
- tooltips, sensibilidad e invertir Y;
- cambiar teclas, rechazar Ctrl, choques y restaurar;
- atajos del editor rechazados;
- que se guarda en la cuenta y vuelve en un navegador limpio.
