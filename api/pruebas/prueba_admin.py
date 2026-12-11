"""Panel de administración: roles, permisos por sección, IA por usuario (acceso, límites, tope y consumo), suspender y reactivar,
cerrar sesiones, borrar cuentas con confirmación, último administrador y registro de auditoría filtrable. Con el Claude falso.

Contra un servidor de PRUEBA con OO_ADMINS=admin-prueba@prueba.test (y el Claude falso en ANTHROPIC_BASE_URL):
    DATABASE_URL=… python api/pruebas/prueba_admin.py http://127.0.0.1:8077
DATABASE_URL hace falta para la prueba del último administrador (deja a uno solo un momento y lo restaura).
"""
import asyncio
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import cliente  # noqa: E402
from cliente import Cliente, comprobar  # noqa: E402

suf = str(int(time.time() * 1000))
CLAVE = "clave-segura-1"
ADMIN = "admin-prueba@prueba.test"
SES = "/api/asistente/sesiones"


def cuenta(nombre, email=None):
    c, email = Cliente(), email or f"{nombre}-{suf}@prueba.test"
    st, u = c.j("POST", "/api/cuenta/registro", {"nombre": nombre, "email": email, "clave": CLAVE})
    if st == 409:
        st, u = c.j("POST", "/api/cuenta/entrar", {"email": email, "clave": CLAVE})
    assert st == 200, (st, u)
    return c, u["id"] if isinstance(u, dict) and "id" in u else c.j("GET", "/api/cuenta/yo")[1]["id"]


def entrar(email):
    c = Cliente()
    return c, c.j("POST", "/api/cuenta/entrar", {"email": email, "clave": CLAVE})[0]


def ficha(adm, uid):
    return next(u for u in adm.j("GET", "/api/admin/usuarios")[1] if u["id"] == uid)


def turno_ia(c, texto):
    st, s = c.j("POST", SES, {})
    if st != 201:
        return st, s
    st, r = c.j("POST", "/api/asistente", {"version": 2, "sesion": s["id"], "desde": 0, "mensaje": texto})
    if st != 202:
        return st, r
    fin = time.time() + 30
    while time.time() < fin:
        v = c.j("GET", SES + "/" + s["id"])[1]
        if v.get("encargo") and v["encargo"]["estado"] in ("terminado", "detenido", "error", "esperando"):
            return 200, v["encargo"]
        time.sleep(0.25)
    return 0, None


adm, admin_id = cuenta("Admin", ADMIN)
comprobar(adm.j("GET", "/api/cuenta/yo")[1].get("rol") == "admin", "el correo de OO_ADMINS entra como administrador")
bea, bea_id = cuenta("bea")
eb = f"bea-{suf}@prueba.test"

# ── solo el administrador entra al panel
comprobar(bea.j("GET", "/api/admin/usuarios")[0] == 403 and bea.j("PATCH", f"/api/admin/usuarios/{bea_id}", {"rol": "admin"})[0] == 403,
          "quien no es administrador no ve ni cambia nada del panel")
comprobar(bea.j("GET", "/api/admin/tokens-desarrollo")[0] == 403 and bea.j("POST", "/api/admin/tokens-desarrollo", {"nombre": "x", "scopes": ["registros"]})[0] == 403
          and bea.j("DELETE", "/api/admin/tokens-desarrollo/00000000-0000-0000-0000-000000000000")[0] == 403,
          "los tokens de desarrollo (MCP admin) son solo del administrador")
st, op = adm.j("GET", "/api/admin/opciones")
comprobar(st == 200 and {s["id"] for s in op["secciones"]} >= {"mapas", "biblioteca", "assets", "juegos", "personajes", "exportar", "mcp", "asistente"},
          "el panel recibe las secciones y sus niveles")
f = ficha(adm, bea_id)
comprobar(f["rol"] == "editor" and f["permisos"]["asistente"] == "editar" and f["ultimo_login"] and "gasto_mes" in f, "ficha de usuario: rol, permisos, último login y consumo")

# ── rol lector: solo mira
st, p = bea.j("POST", "/api/proyectos", {"nombre": "Mapa de Bea", "plantilla": "vacio"})
comprobar(st == 201, "como editora crea un mapa")
pid = p["id"]
st, r = adm.j("PATCH", f"/api/admin/usuarios/{bea_id}", {"rol": "lector"})
comprobar(st == 200 and r["rol"] == "lector", "el admin la pasa a solo lectura")
st, r = bea.j("POST", "/api/proyectos", {"nombre": "Otro", "plantilla": "vacio"})
comprobar(st == 403 and r.get("code") == "permiso_denegado" and "administrador" in r.get("error", ""), "como lectora no puede crear mapas (mensaje claro)")
comprobar(bea.j("GET", "/api/proyectos")[0] == 200 and bea.j("GET", f"/api/proyectos/{pid}")[0] == 200, "…pero sí ver sus mapas")
st, r = bea.j("PATCH", f"/api/proyectos/{pid}", {"nombre": "Cambiado"})
comprobar(st == 403, "…y no cambiar su propio mapa")
comprobar(bea.j("GET", f"/api/proyectos/{pid}/historial")[0] == 200, "…ve el historial de cambios del servidor")
comprobar(bea.j("POST", f"/api/proyectos/{pid}/historial/1/deshacer")[0] == 403, "…pero no deshace")
comprobar(bea.j("POST", f"/api/proyectos/{pid}/papelera-objetos/restaurar", {"ids": [1]})[0] == 403, "…ni restaura de la papelera")
comprobar(bea.j("GET", "/api/cuenta/yo")[1]["permisos"]["mapas"] == "ver", "su cuenta muestra los permisos que tiene")

# ── permisos por sección (sobre el rol)
adm.j("PATCH", f"/api/admin/usuarios/{bea_id}", {"rol": "editor", "permisos": {"assets": "ver", "mcp": "ninguno", "exportar": "ninguno"}})
st, r = bea.j("POST", "/api/biblioteca/modelos", {"nombre": "Cubo", "piezas": [{"forma": "caja", "pos": [0, 0.5, 0], "tam": [1, 1, 1]}]})
comprobar(st == 403 and r.get("seccion") == "assets", "con «Mis assets: ver» no puede crear assets")
comprobar(bea.j("GET", "/api/biblioteca/assets")[0] == 200, "…pero sí ver la lista")
adm.j("PATCH", f"/api/admin/usuarios/{bea_id}", {"permisos": {"personajes": "ver"}})
st, r = bea.j("POST", "/api/personajes", {"nombre": "Pj", "parametros": {}})
comprobar(st == 403 and r.get("seccion") == "personajes", "con «Personajes: ver» no puede crear personajes")
comprobar(bea.j("GET", "/api/personajes")[0] == 200, "…pero sí ver los personajes")
adm.j("PATCH", f"/api/admin/usuarios/{bea_id}", {"permisos": {"personajes": "editar"}})
st, pj = bea.j("POST", "/api/personajes", {"nombre": "Pj", "parametros": {}})
comprobar(st == 201 and bea.j("POST", f"/api/personajes/{pj['id']}/publicar")[1].get("seccion") == "personajes", "con «Personajes: editar» crea pero no publica")
adm.j("PATCH", f"/api/admin/usuarios/{bea_id}", {"permisos": {"personajes": None}})
comprobar(bea.j("POST", "/api/cuenta/tokens", {"nombre": "x"})[0] == 403, "sin «MCP» no puede crear tokens de acceso")
comprobar(bea.j("GET", "/api/cuenta/conexiones")[0] == 403, "sin «MCP» tampoco ve ni gestiona las apps conectadas (OAuth)")
comprobar(bea.j("GET", f"/api/proyectos/{pid}/exportar")[0] == 403, "sin «Exportar» no puede exportar")
comprobar(adm.j("PATCH", f"/api/admin/usuarios/{bea_id}", {"permisos": {"assets": "volar"}})[0] == 400, "un nivel que no existe se rechaza")
adm.j("PATCH", f"/api/admin/usuarios/{bea_id}", {"permisos": {"assets": None, "mcp": None, "exportar": None}})
comprobar(ficha(adm, bea_id)["permisos_propios"] == {}, "quitar el permiso propio vuelve al del rol")
st, tok = bea.j("POST", "/api/cuenta/tokens", {"nombre": "script"})
comprobar(st == 201 and tok.get("token", "").startswith("mc_"), "con MCP otra vez, crea un token de acceso")

# ── IA: sin acceso, con límite propio, con tope de gasto, y su consumo
adm.j("PATCH", f"/api/admin/usuarios/{bea_id}", {"permisos": {"asistente": "ninguno"}})
st, r = turno_ia(bea, "hola")
comprobar(st == 403 and r.get("code") == "permiso_denegado", "sin acceso al asistente no puede usarlo")
adm.j("PATCH", f"/api/admin/usuarios/{bea_id}", {"permisos": {"asistente": None}, "ia_llamadas_hora": 1})
st, e = turno_ia(bea, "hola")
comprobar(st == 200 and e["estado"] == "terminado", "con acceso, el asistente responde (Claude falso)")
st, e = turno_ia(bea, "otra vez")
comprobar(st == 200 and e["estado"] == "error" and "límite" in e.get("error", ""), "con su límite de 1 llamada por hora, la segunda se frena con un mensaje claro")
f = ficha(adm, bea_id)
comprobar(f["llamadas_mes"] >= 1 and f["tokens_mes"] > 0 and f["gasto_mes"] > 0 and f["ia_llamadas_hora"] == 1, "el admin ve su consumo del mes (llamadas, tokens, US$)")
adm.j("PATCH", f"/api/admin/usuarios/{bea_id}", {"ia_llamadas_hora": None, "ia_tope_mes": 0.005})
st, e = turno_ia(bea, "y otra")
comprobar(st == 200 and e["estado"] == "error" and "tope de gasto" in e.get("error", ""), "al pasar su tope de gasto del mes, se frena")
adm.j("PATCH", f"/api/admin/usuarios/{bea_id}", {"ia_tope_mes": None})
comprobar(ficha(adm, bea_id)["ia_tope_mes"] is None, "null en un límite vuelve al del servidor")
st, act = adm.j("GET", f"/api/admin/usuarios/{bea_id}/actividad")
comprobar(st == 200 and act["uso"] and act["uso"][0]["llamadas"] >= 1 and act["sesiones"], "actividad del usuario: consumo por mes y sesiones activas")

# ── suspender y reactivar
st, r = adm.j("PATCH", f"/api/admin/usuarios/{bea_id}", {"suspendido": True})
comprobar(st == 200 and r["suspendido"], "el admin la suspende")
comprobar(bea.j("GET", "/api/cuenta/yo")[0] == 401, "suspendida: su sesión se cierra")
_, st = entrar(eb)
comprobar(st == 403, "suspendida: no puede entrar")
st, _ = Cliente().j("GET", "/api/proyectos", cab={"Authorization": "Bearer " + tok["token"]})
comprobar(st == 401, "suspendida: su token de acceso tampoco sirve")
adm.j("PATCH", f"/api/admin/usuarios/{bea_id}", {"suspendido": False})
bea, st = entrar(eb)
comprobar(st == 200, "reactivada: vuelve a entrar")
comprobar(adm.j("PATCH", f"/api/admin/usuarios/{admin_id}", {"suspendido": True})[0] == 400, "el admin no puede suspenderse a sí mismo")

# ── cerrar todas sus sesiones
st, r = adm.j("POST", f"/api/admin/usuarios/{bea_id}/cerrar-sesiones")
comprobar(st == 200 and r["cerradas"] >= 1 and bea.j("GET", "/api/cuenta/yo")[0] == 401, "el admin cierra todas sus sesiones")

# ── roles desde el panel y el último administrador
comprobar(adm.j("PATCH", f"/api/admin/usuarios/{admin_id}", {"rol": "editor"})[0] == 400, "un admin fijado en OO_ADMINS no se puede degradar desde el panel")
st, r = adm.j("PATCH", f"/api/admin/usuarios/{bea_id}", {"rol": "admin"})
comprobar(st == 200 and r["rol"] == "admin", "el admin nombra a otra administradora desde el panel")
bea, _ = entrar(eb)
comprobar(bea.j("GET", "/api/admin/usuarios")[0] == 200, "…y ella ya entra al panel")
if os.environ.get("DATABASE_URL"):
    import asyncpg

    async def solo_ella(restaurar=None):
        con = await asyncpg.connect(os.environ["DATABASE_URL"])
        try:
            if restaurar is not None:
                await con.execute("UPDATE usuarios SET rol = 'admin', es_admin = true WHERE id = ANY($1::uuid[])", restaurar)
                return None
            ids = [r["id"] for r in await con.fetch("SELECT id FROM usuarios WHERE rol = 'admin' AND id <> $1", bea_id)]
            await con.execute("UPDATE usuarios SET rol = 'editor', es_admin = false WHERE id = ANY($1::uuid[])", ids)
            return ids
        finally:
            await con.close()
    otros = asyncio.run(solo_ella())
    try:
        st, r = bea.j("PATCH", f"/api/admin/usuarios/{bea_id}", {"rol": "editor"})
        comprobar(st == 400 and "último administrador" in r.get("error", ""), "la última administradora no puede quitarse el rol")
    finally:
        asyncio.run(solo_ella(otros))
else:
    print("(sin DATABASE_URL: no se prueba el último administrador)")
st, r = bea.j("PATCH", f"/api/admin/usuarios/{bea_id}", {"rol": "editor"})
comprobar(st == 200 and r["rol"] == "editor", "con otro administrador, sí puede dejar el rol")

# ── borrar una cuenta con confirmación
caro, caro_id = cuenta("caro")
comprobar(adm.j("DELETE", f"/api/admin/usuarios/{caro_id}", {"confirmar": "otro@correo.test"})[0] == 400, "borrar pide escribir su correo: si no coincide, no borra")
st, r = adm.j("DELETE", f"/api/admin/usuarios/{caro_id}", {"confirmar": f"caro-{suf}@prueba.test"})
comprobar(st == 200 and entrar(f"caro-{suf}@prueba.test")[1] == 401, "con el correo bien escrito, la cuenta se borra")
comprobar(adm.j("DELETE", f"/api/admin/usuarios/{admin_id}", {"confirmar": ADMIN})[0] == 400, "el admin no se borra a sí mismo desde el panel")

# ── registro de auditoría filtrable
st, a = adm.j("GET", "/api/admin/auditoria?tipo=admin&usuario=" + bea_id)
evs = a["eventos"]
comprobar(st == 200 and evs and all(e["tipo"] == "admin" for e in evs) and any(e["actor_nombre"] == "Admin" and "rol" in (e["detalle"] or {}) for e in evs),
          "auditoría: quién cambió qué (rol, con antes y después)")
st, a = adm.j("GET", "/api/admin/auditoria?tipo=plataforma&q=bea-" + suf)
comprobar(st == 200 and any(e["evento"] == "mapa_crear" for e in a["eventos"]), "auditoría de la plataforma: Bea creó un mapa (filtro por correo)")
st, a = adm.j("GET", "/api/admin/auditoria?tipo=sesion&evento=entrar_ok&limite=5")
comprobar(st == 200 and len(a["eventos"]) <= 5 and all(e["evento"] == "entrar_ok" for e in a["eventos"]), "auditoría por evento y con límite")
st, a = adm.j("GET", "/api/admin/auditoria?tipo=admin&evento=usuario_borrar")
comprobar(st == 200 and any((e["detalle"] or {}).get("email") == f"caro-{suf}@prueba.test" for e in a["eventos"]), "el borrado de una cuenta queda apuntado")
comprobar(adm.j("GET", "/api/admin/auditoria?desde=ayer")[0] == 400, "una fecha mal escrita se explica")
desde = time.strftime("%Y-%m-%d")
st, a = adm.j("GET", f"/api/admin/auditoria?desde={desde}&hasta={desde}&limite=3")
comprobar(st == 200 and a["eventos"] and a["mas"] and a["siguiente"], "filtro por fechas y paginación")
st, b = adm.j("GET", f"/api/admin/auditoria?desde={desde}&limite=3&antes_de={a['siguiente']}")
comprobar(st == 200 and all(e["id"] < a["siguiente"] for e in b["eventos"]), "…la página siguiente sigue hacia atrás")

print("Fallos:", cliente.fallos)
sys.exit(1 if cliente.fallos else 0)
