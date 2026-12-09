# Plan: pasar Map Creator a Rust

> **Estado: aprobado (2026-12-09).** Todo lo nuevo de servidor y de cálculo pesado se hace en Rust. El asistente de IA y el MCP se
> quedan en Python por ahora (fase 5 en pausa). Un PR a `main` por fase; nada se publica sin el sí de Mathias.
>
> - **Fase 0 — hecha:** puerta de entrada (`servidor/`) que reenvía a Python, modo sombra con comparador, `/api/salud` en Rust,
>   contrato congelado (`servidor/contrato/openapi.json` + `tests/contrato.rs`), CI (`.github/workflows/rust.yml`: fmt, clippy
>   `-D warnings`, sin `unwrap`/`expect` fuera de las pruebas, `cargo test`), imagen (`servidor/Dockerfile`) y servicio `puerta` en el
>   compose con el perfil `rust` (apagado). Las pruebas de Python y la del navegador pasan a través de la puerta. Encenderla en
>   producción (apuntar el túnel a la puerta) es un paso aparte, con su sí.
> - **Fase 1 — en curso:** crate `nucleo` (sin dependencias, se usa desde el motor WASM y desde el servidor).
>   - Hecho: exportar a FBX binario 7.4, OBJ+MTL (ZIP) y .unitypackage desde el GLB del editor (`nucleo::convertir`, en el motor:
>     `convertir`, interfaz 5), con DEFLATE propio. Probado: `cargo test` (vuelve a leer FBX, ZIP, tar.gz), Blender 4 y assimp abren el
>     FBX y el OBJ de un mapa real (12 000 objetos), y `editor/pruebas/prueba_exportar.mjs` exporta desde el menú.
>     Unity no se pudo probar en un contenedor: necesita una licencia con cuenta de Unity (ver `nucleo/README.md`).
>   - Falta: mallas de las piezas, espacio/revisor y escaleras.

## Qué se quiere

- El **servidor** (`api/`, Python, unas 7 400 líneas, 111 rutas y 33 herramientas MCP) pasa a Rust **por partes**.
- **Sin cortar el servicio** y **sin migrar datos de golpe**: la base de datos es la misma todo el tiempo.
- Cada parte se pasa con un **contrato** y con pruebas que comparan la respuesta vieja con la nueva.
- El **editor sigue en TypeScript**. Solo sus cálculos pesados de geometría pasan al motor WASM (`motor/`, que ya existe).

## Cómo: los dos servidores a la vez

```
Cloudflare ──► servidor Rust (puerta de entrada) ──► lo que ya está en Rust: lo contesta él
                                               └──► lo demás: se lo pasa a Python, igual que hoy
                         ambos usan la misma base PostgreSQL
```

- El servidor Rust se pone **delante** y reenvía a Python todo lo que todavía no sabe hacer. Cloudflare y el dominio no cambian.
- Herramientas: `axum` (rutas), `tokio`, `sqlx` (PostgreSQL), `argon2`, `lettre` (correo), `rmcp` (MCP) y `serde`.
- **Cada ruta se enciende o se apaga sola** con una lista en la configuración. Si una falla, vuelve a Python en un minuto, sin
  desplegar de nuevo.
- Las **migraciones** de la base las sigue aplicando Python hasta el final, para que nunca haya dos dueños. Rust lee los mismos archivos
  de `api/migraciones/`.

## Contratos y comparación

1. **Contrato congelado**: se guarda el `openapi.json` que genera hoy FastAPI y un ejemplo real de cada respuesta (incluidos los
   errores `{"error", "code"}`). Rust tiene que dar la misma forma.
2. **Las pruebas de siempre contra los dos**: las de `api/pruebas/*.py` (catálogo, texturas, MCP, asistente, API, correo) corren
   contra Python y contra Rust, y tienen que dar lo mismo.
3. **Modo sombra en producción**, solo para lecturas (GET): Rust contesta en segundo plano la misma petición, se comparan las dos
   respuestas, se apuntan las diferencias, y la persona recibe **siempre la de Python**. Una ruta se pasa a Rust cuando lleva una
   semana sin diferencias.
4. **Escrituras**: se comparan en el entorno de prueba, con peticiones grabadas sobre dos copias iguales de la base.

## Orden propuesto

| Fase | Qué | Por qué en este orden | Tiempo |
|---|---|---|---|
| 0 | Esqueleto Rust: puerta de entrada que reenvía todo a Python, comparador, contrato congelado, `clippy` y pruebas en CI. Contenedor nuevo en el stack. | Sin riesgo: no contesta nada todavía. | 1 semana |
| 1 | **Cálculo puro, sin base**: mallas, modelos (GLB y miniatura), revisor del mapa (`espacio.py`), escaleras y validación de texturas. Un solo crate (`nucleo`) que también se compila a WASM. | Es lo más fácil de comparar (mismos números) y quita las **gemelas** Python/TypeScript: `mallas.py` + `mallas.ts` y `datos_escalera` + `escaleras.ts` pasan a ser un único código. | 2 semanas |
| 2 | **Lecturas**: biblioteca, plantillas, lista de proyectos y el sondeo de documentos del editor (ETag). | El sondeo cada 2 s es lo que más se usa; Rust lo hace con menos memoria. El modo sombra cubre el riesgo. | 2 semanas |
| 3 | **Escrituras sencillas**: documentos del editor, proyectos, plantillas, biblioteca y subida de archivos. | Ya está probado el acceso a la base. | 3 semanas |
| 4 | **Cuenta y seguridad**: entrar, sesiones (mismo hash SHA-256 del token), claves argon2id (Rust lee las que ya hay), códigos, correo e invitaciones. | Es lo más delicado: se hace cuando todo lo demás ya funciona. | 2 semanas |
| 5 | **Asistente y MCP**: llamadas a Claude y servidor MCP con `rmcp`. | Anthropic no tiene SDK oficial en Rust: hay que usar HTTP directo y mantenerlo a mano. **Propuesta**: dejarlo en Python más tiempo, o para siempre, si no compensa. | 3 semanas |
| 6 | **Retirar Python**: Rust aplica las migraciones y se quita el reenvío. | Solo cuando no quede nada en Python. | 1 semana |

**Total**: unas 14 semanas de trabajo, o **3 a 4 meses** de calendario contando revisiones. Cada fase es un PR y se puede parar en
cualquiera: lo que ya está en Rust sigue funcionando junto a Python.

## Geometría del editor que conviene pasar al motor WASM

El editor sigue en TypeScript (interfaz, escena de three.js, asas, menús). Pasan al motor los cálculos que se repiten mucho o tardan
en mapas grandes:

1. **Recorte de losas y huecos de escalera** (`editor/lib/recorte.ts`, hoy con `polygon-clipping`): se repasa cada vez que se arma
   el mapa. En Rust, con `i_overlay`.
2. **Paredes con huecos** (`huecos_pared.ts`, `huecos.ts`): partir cada muro alrededor de puertas y ventanas.
3. **Escaleras** (`escaleras.ts`): la misma función que el servidor (fase 1). Se acaba la regla «si cambias una, cambia la otra».
4. **Mallas de las piezas** (`sitio/src/creador/mallas.ts`): el mismo `nucleo` de la fase 1. El creador y el servidor dan siempre lo
   mismo, sin prueba de gemelas.
5. **Contornos de agua y caminos** (`agua_formas.ts`: ensanchar polígonos).
6. **Exportar**: unir caras y armar el GLB del mapa (el GLB ya está en `motor/src/glb.rs`; falta unir las caras antes).

Regla de siempre (`CLAUDE.md`): lo que el motor acelera de algo que ya existía conserva su versión en TypeScript por si el motor no
carga, y todo lleva `cargo test`.

## Riesgos y cómo se cubren

| Riesgo | Cómo se cubre |
|---|---|
| Diferencias pequeñas en las respuestas (decimales, orden, fechas, textos de error) | El comparador las encuentra antes de pasar la ruta; contrato congelado. |
| Sesiones o claves que dejan de valer | Mismo formato de cookie y de hash; prueba de entrar con cuentas viejas en los dos servidores. |
| Dos programas tocando la base a la vez | Misma base y mismas transacciones; las migraciones solo las aplica uno (Python hasta la fase 6). |
| Una ruta nueva falla en producción | Se devuelve a Python con la lista de rutas, sin desplegar. |
| Asistente sin SDK oficial en Rust | Se deja para el final, o en Python. |
| Memoria en el VPS con dos servidores | Rust suma unos 30–60 MB; Python baja a medida que deja de contestar. |
| Compilar pesa en la PC | Se compila en contenedor o en CI; nunca con menos de 4 GB libres. No se instala `rustup` en la PC sin preguntar. |

## Lo que necesito de Mathias

1. **Sí o no** para empezar la fase 0.
2. Si el asistente y el MCP (fase 5) se quedan en Python o pasan también a Rust.
