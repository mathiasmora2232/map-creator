"""Ajustes que se cambian en caliente (editar_configuracion del MCP de administración) y estado de la configuración sin secretos.

- EDITABLES: los que se pueden guardar en la base (tabla `ajustes`, migración 027). Mientras estén ahí pisan el valor del .env; quitarlos
  (valor null) vuelve al del .env. Se aplican al momento en este proceso y los demás procesos los recogen en ≤ 30 s (`refrescar`, que
  llama el middleware de main.py).
- `estado()`: cada ajuste con su origen (env o base) y su valor, salvo los secretos, que solo dicen si están configurados. NUNCA se
  devuelve un valor secreto ni el .env.
"""
import os
import time

from . import config, db

# clave → (atributo de config, variable del .env, tipo, mínimo, máximo, qué es)
EDITABLES = {
    "registro_abierto": ("REGISTRO_ABIERTO", "OO_REGISTRO_ABIERTO", bool, None, None, "Cualquiera puede crear una cuenta (si no, solo con enlace)"),
    "ia_limite_hora": ("ASISTENTE_LIMITE_HORA", "OO_ASISTENTE_LIMITE_HORA", int, 0, 100000, "Llamadas a la IA por usuario y hora (0 = sin límite)"),
    "ia_limite_dia": ("ASISTENTE_LIMITE_DIA", "OO_ASISTENTE_LIMITE_DIA", int, 0, 1000000, "Llamadas a la IA por usuario y día (0 = sin límite)"),
    "ia_tope_mes": ("ASISTENTE_TOPE_MES", "OO_ASISTENTE_TOPE_MES", float, 0, 100000, "US$ de IA por usuario y mes (0 = sin tope)"),
    "ia_tokens_mes": ("ASISTENTE_TOKENS_MES", "OO_ASISTENTE_TOKENS_MES", int, 0, 10**12, "Tokens de IA por usuario y mes (0 = sin tope)"),
    "ia_tope_pasos": ("ASISTENTE_TOPE_PASOS", "OO_ASISTENTE_TOPE_PASOS", int, 1, 500, "Llamadas a Claude por encargo del asistente"),
    "ia_tope_gasto": ("ASISTENTE_TOPE_GASTO", "OO_ASISTENTE_TOPE_GASTO", float, 0.01, 1000, "US$ estimados por encargo del asistente"),
    "max_proyectos": ("MAX_PROYECTOS", "OO_MAX_PROYECTOS", int, 1, 100000, "Mapas por usuario"),
    "max_tokens_usuario": ("MAX_TOKENS_USUARIO", "OO_MAX_TOKENS", int, 1, 1000, "Tokens personales del MCP por usuario"),
    "mcp_admin_limite_min": ("MCP_ADMIN_LIMITE_MIN", "OO_MCP_ADMIN_LIMITE_MIN", int, 1, 100000, "Peticiones por minuto y token al MCP de administración"),
}
# solo lectura (viven en el .env): (variable, atributo de config o None, es secreto)
SOLO_ENV = [
    ("DATABASE_URL", "DATABASE_URL", True), ("OO_ADMINS", "ADMINS", False), ("OO_URL_PUBLICA", "URL_PUBLICA", False),
    ("OO_COOKIE_SEGURA", "COOKIE_SEGURA", False), ("OO_IP_CABECERA", "IP_CABECERA", False), ("OO_DIR_ARCHIVOS", "DIR_ARCHIVOS", False),
    ("OO_ACCESO_HORAS", "ACCESO_HORAS", False), ("OO_INACTIVIDAD_HORAS", "INACTIVIDAD_HORAS", False), ("OO_MANTENER_DIAS", "MANTENER_DIAS", False),
    ("OO_MAX_SUBIDA_MB", "MAX_SUBIDA_MB", False), ("OO_MAX_DOC_MB", "MAX_DOC_MB", False),
    ("SMTP_HOST", "SMTP_HOST", False), ("SMTP_PORT", "SMTP_PORT", False), ("SMTP_USER", "SMTP_USER", True), ("SMTP_PASS", "SMTP_PASS", True),
    ("SMTP_FROM", "SMTP_FROM", False), ("ANTHROPIC_API_KEY / CLAUDE_API", "ANTHROPIC_API_KEY", True),
    ("OO_ASISTENTE_MODELO", "ASISTENTE_MODELO", False), ("OO_ASISTENTE_ESFUERZO", "ASISTENTE_ESFUERZO", False),
    ("OO_CLAVE_SERVIDOR", None, True), ("OO_NUCLEO_URL", None, False), ("OO_COMMIT", None, False),
]
_SECRETO = ("PASS", "CLAVE", "SECRET", "TOKEN", "KEY", "API", "DATABASE_URL", "PRIVAD")
_ENV = {k: getattr(config, a) for k, (a, *_r) in EDITABLES.items() if hasattr(config, a)}   # valores del .env (al importar)
_CADA_S = 30
_ultimo = 0.0


def _convertir(clave: str, valor):
    a, env, tipo, mn, mx, _ = EDITABLES[clave]
    if tipo is bool:
        if isinstance(valor, bool):
            return valor
        if str(valor).strip().lower() in ("1", "true", "si", "sí", "yes", "on"):
            return True
        if str(valor).strip().lower() in ("0", "false", "no", "off"):
            return False
        raise ValueError("%s: tiene que ser true o false." % clave)
    try:
        v = tipo(valor)
    except (TypeError, ValueError):
        raise ValueError("%s: tiene que ser un número." % clave) from None
    if (mn is not None and v < mn) or (mx is not None and v > mx):
        raise ValueError("%s: entre %s y %s." % (clave, mn, mx))
    return v


def _aplicar(filas: dict) -> None:
    for k, (a, *_r) in EDITABLES.items():
        if k in filas:
            try:
                setattr(config, a, _convertir(k, filas[k]))
            except ValueError:
                setattr(config, a, _ENV.get(k))
        elif k in _ENV:
            setattr(config, a, _ENV[k])


async def cargar() -> None:
    global _ultimo
    async with db.pool.acquire() as con:
        filas = {r["clave"]: r["valor"] for r in await con.fetch("SELECT clave, valor FROM ajustes")}
    import json
    _aplicar({k: json.loads(v) if isinstance(v, str) else v for k, v in filas.items()})
    _ultimo = time.monotonic()


async def refrescar() -> None:
    """Como mucho cada 30 s (lo llama el middleware): así otros procesos ven lo que se cambió en uno."""
    if time.monotonic() - _ultimo > _CADA_S:
        try:
            await cargar()
        except Exception:  # noqa: BLE001 — sin base, se queda lo que había
            pass


def _mostrar(valor, secreto: bool):
    if secreto:
        return "configurado" if valor else "no configurado"
    if isinstance(valor, (set, frozenset)):
        return sorted(valor)
    return str(valor) if hasattr(valor, "__fspath__") else valor


async def estado() -> dict:
    async with db.pool.acquire() as con:
        filas = {r["clave"]: r for r in await con.fetch("SELECT a.clave, a.valor, a.actualizado, u.nombre FROM ajustes a "
                                                        "LEFT JOIN usuarios u ON u.id = a.por")}
    editables = []
    for k, (a, env, tipo, mn, mx, que) in EDITABLES.items():
        f = filas.get(k)
        editables.append({"clave": k, "que": que, "valor": getattr(config, a, None), "del_env": _ENV.get(k), "variable": env,
                          "origen": "base" if f else "env", "tipo": tipo.__name__, "minimo": mn, "maximo": mx,
                          **({"cambiado": f["actualizado"].isoformat(), "por": f["nombre"]} if f else {})})
    solo = [{"variable": v, "valor": _mostrar(getattr(config, a, None) if a else os.environ.get(v), sec), "secreto": sec}
            for v, a, sec in SOLO_ENV]
    vistos = {v for v, _a, _s in SOLO_ENV} | {e[1] for e in EDITABLES.values()}
    otros = [{"variable": k, "valor": _mostrar(v, any(x in k.upper() for x in _SECRETO)), "secreto": any(x in k.upper() for x in _SECRETO)}
             for k, v in sorted(os.environ.items()) if k.startswith("OO_") and k not in vistos]
    return {"editables": editables, "solo_lectura": solo + otros,
            "resumen": {"registro_abierto": config.REGISTRO_ABIERTO, "correo": config.CORREO_ACTIVO, "ia": config.ASISTENTE_ACTIVO,
                        "oauth": bool(config.URL_PUBLICA)},
            "nota": "Los valores secretos solo dicen si están configurados. Lo de solo_lectura vive en el .env: se cambia en el panel del "
                    "servidor y se redespliega."}


def validar(cambios: dict) -> dict:
    """{clave: valor convertido | None (vuelve al .env)}; ValueError con el motivo si algo no vale."""
    if not cambios:
        raise ValueError("Pasa al menos un ajuste.")
    out = {}
    for k, v in cambios.items():
        if k not in EDITABLES:
            env = next((x for x in SOLO_ENV if x[0] == k or (x[1] and x[1].lower() == k.lower())), None)
            raise ValueError("«%s» no se puede cambiar en caliente%s. Editables: %s." % (
                k, " (vive en el .env: se cambia en el panel del servidor y se redespliega)" if env or k.startswith("OO_") else "",
                ", ".join(EDITABLES)))
        out[k] = None if v is None else _convertir(k, v)
    return out


async def cambiar(cambios: dict, usuario_id) -> dict:
    import json
    async with db.pool.acquire() as con, con.transaction():
        for k, v in cambios.items():
            if v is None:
                await con.execute("DELETE FROM ajustes WHERE clave = $1", k)
            else:
                await con.execute("INSERT INTO ajustes (clave, valor, por) VALUES ($1, $2::jsonb, $3) ON CONFLICT (clave) DO UPDATE SET "
                                  "valor = excluded.valor, por = excluded.por, actualizado = now()", k, json.dumps(v), usuario_id)
    await cargar()
    return {k: getattr(config, EDITABLES[k][0]) for k in cambios}
