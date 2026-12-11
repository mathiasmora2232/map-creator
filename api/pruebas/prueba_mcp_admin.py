"""MCP de administración (/mcp/admin, api/app/mcp_admin.py, docs/mcp/ADMIN.md): tokens de desarrollo (crear, validar, revocar, IP,
vencimiento), que un token normal o alguien sin rol admin no entra, scopes, cada herramienta (con dry_run las que escriben), registro de
actividad «vía MCP admin», sin secretos en las respuestas, OAuth con el scope «admin» y el límite de peticiones.

Contra un servidor de PRUEBA con OO_URL_PUBLICA igual a su propia dirección y OO_ADMINS=admin-prueba@prueba.test (como prueba_oauth.py):
    OO_URL_PUBLICA=http://127.0.0.1:8078 uvicorn app.main:app --port 8078
    python api/pruebas/prueba_mcp_admin.py http://127.0.0.1:8078
"""
import asyncio
import json
import os
import sys
import time
import urllib.parse

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import cliente  # noqa: E402
from cliente import BASE, Cliente  # noqa: E402
from prueba_mcp_permisos import ADMIN, cuenta  # noqa: E402
from prueba_oauth import autorizar, form, pkce, qs, registrar  # noqa: E402

from mcp import ClientSession  # noqa: E402
from mcp.client.streamable_http import create_mcp_http_client, streamable_http_client  # noqa: E402

TODOS = ["usuarios", "enlaces", "tokens", "config", "registros", "novedades", "mantenimiento", "fallos"]
ADMIN_TOOLS = ["listar_usuarios", "ver_usuario", "editar_usuario", "cerrar_sesiones_usuario", "listar_enlaces_registro", "crear_enlace_registro",
               "editar_enlace_registro", "revocar_enlace_registro", "listar_solicitudes_acceso", "aceptar_solicitud_acceso",
               "rechazar_solicitud_acceso", "listar_tokens", "revocar_token", "ver_registro_actividad", "ver_errores_recientes",
               "ver_configuracion", "editar_configuracion", "estado_servidor", "ver_novedades", "proponer_novedad", "reconstruir_miniaturas",
               "recalcular_consumo", "limpiar_papelera_vieja", "forzar_reindexado", "listar_fallos", "ver_fallo", "cambiar_fallo"]


def comprobar(cond, texto, extra=None):
    cliente.comprobar(bool(cond), texto + ("" if cond or extra is None else "  → %s" % str(extra)[:500]))


class Mcp:
    def __init__(self, token, ruta="/mcp/admin"):
        self.token, self.ruta = token, ruta

    async def __aenter__(self):
        self.http = create_mcp_http_client(headers={"Authorization": "Bearer " + self.token})
        self._t = streamable_http_client(BASE + self.ruta, http_client=self.http)
        r, w = (await self._t.__aenter__())[:2]
        self.s = ClientSession(r, w)
        await self.s.__aenter__()
        await self.s.initialize()
        return self

    async def __aexit__(self, *a):
        await self.s.__aexit__(*a)
        await self._t.__aexit__(*a)
        await self.http.aclose()

    async def herramientas(self):
        return [t.name for t in (await self.s.list_tools()).tools]

    async def llamar(self, _h, **args):
        r = await self.s.call_tool(_h, args)
        texto = "".join(getattr(c, "text", "") for c in r.content)
        if getattr(r, "is_error", False):
            return {"_error": texto}
        sc = getattr(r, "structured_content", None)
        if isinstance(sc, dict) and "result" in sc and len(sc) == 1:
            sc = sc["result"]
        return sc if isinstance(sc, dict) else json.loads(texto)


def rpc(token, ruta="/mcp/admin/", metodo="tools/list", params=None):
    """Petición JSON-RPC directa: (status, cabeceras, cuerpo). Para los rechazos (el cliente MCP oficial se queda colgado si falla al abrir)."""
    cab = {"Accept": "application/json, text/event-stream"}
    if token:
        cab["Authorization"] = "Bearer " + token
    st, h, d = Cliente().pedir("POST", ruta, json_={"jsonrpc": "2.0", "id": 1, "method": metodo, "params": params or {}}, cab=cab)
    try:
        d = json.loads(d)
    except ValueError:
        pass
    return st, {k.lower(): v for k, v in h.items()}, d


def nuevo_token(adm, nombre="La central", scopes=None, dias=7, ips=None):
    st, t = adm.j("POST", "/api/admin/tokens-desarrollo", {"nombre": nombre, "scopes": scopes or TODOS, "dias": dias, "ips": ips or []})
    assert st == 201, (st, t)
    return t


async def main():
    adm, adm_id = cuenta("Admin", ADMIN)
    yo = adm.j("GET", "/api/cuenta/yo")[1]
    if yo.get("rol") != "admin":
        print("(sin OO_ADMINS=admin-prueba@prueba.test no se puede probar el MCP de administración)")
        cliente.fallos += 1
        return

    # ── tokens de desarrollo (Administración → Tokens de desarrollo)
    t = nuevo_token(adm)
    comprobar(t["token"].startswith("mcadm_") and t["prefijo"] == t["token"][:12] and t["scopes"] == TODOS and t["estado"] == "activo",
              "crear token de desarrollo: mcadm_…, prefijo y scopes", t)
    comprobar('claude mcp add --transport http map-creator-admin %s/mcp/admin --header "Authorization: Bearer %s"' % (BASE, t["token"]) == t["comando"],
              "devuelve el comando de Claude Code listo para copiar", t["comando"])
    comprobar(t["enlace_claude"].startswith("https://claude.ai/customize/connectors?modal=add-custom-connector")
              and urllib.parse.quote(BASE + "/mcp/admin", safe="") in t["enlace_claude"], "y el enlace de claude.ai", t["enlace_claude"])
    st, lista = adm.j("GET", "/api/admin/tokens-desarrollo")
    comprobar(st == 200 and any(x["id"] == t["id"] for x in lista["tokens"]) and "token" not in json.dumps(lista["tokens"][0]).replace('"token', "")
              and t["token"] not in json.dumps(lista), "la lista no trae el token completo", lista)
    comprobar([s["id"] for s in lista["scopes"]] == TODOS and lista["dias_max"] == 30, "la lista trae los scopes y el máximo de 30 días")
    for cuerpo, que in (({"nombre": "x", "scopes": TODOS, "dias": 31}, "más de 30 días"), ({"nombre": "x", "scopes": ["todo"]}, "un scope que no existe"),
                        ({"nombre": "x", "scopes": []}, "sin scopes"), ({"nombre": "x", "scopes": TODOS, "ips": ["no-es-ip"]}, "una IP mal escrita")):
        st, _ = adm.j("POST", "/api/admin/tokens-desarrollo", cuerpo)
        comprobar(st == 400, "rechaza " + que, st)
    st, d = Cliente().j("POST", "/api/admin/tokens-desarrollo", {"nombre": "x", "scopes": TODOS}, cab={"Authorization": "Bearer " + t["token"]})
    comprobar(st == 401, "con un token de desarrollo no se fabrican más tokens", st)

    # ── quién no entra
    ana, ana_id = cuenta("Ana-admin-mcp")
    st, _ = ana.j("POST", "/api/admin/tokens-desarrollo", {"nombre": "x", "scopes": TODOS})
    comprobar(st == 403, "alguien sin rol admin no crea tokens de desarrollo", st)
    st, _ = ana.j("GET", "/api/admin/tokens-desarrollo")
    comprobar(st == 403, "ni los ve", st)
    st, tn = ana.j("POST", "/api/cuenta/tokens", {"nombre": "normal"})
    st, h, _ = rpc(tn["token"])
    comprobar(st == 401, "un token normal (mc_) no entra en /mcp/admin", st)
    st, tna = adm.j("POST", "/api/cuenta/tokens", {"nombre": "normal del admin"})
    st, _h, _ = rpc(tna["token"])
    comprobar(st == 401, "tampoco el token normal de un admin", st)
    st, _ = Cliente().j("POST", "/api/admin/tokens-desarrollo", {"nombre": "x", "scopes": TODOS}, cab={"Authorization": "Bearer " + tna["token"]})
    comprobar(st == 403, "ni con el token normal de un admin (solo desde el navegador)", st)
    Cliente().j("DELETE", "/api/cuenta/tokens/" + tna["id"])
    st, h, _ = rpc(None)
    comprobar(st == 401 and 'resource_metadata="%s/.well-known/oauth-protected-resource/mcp/admin"' % BASE in h.get("www-authenticate", "")
              and 'scope="admin"' in h.get("www-authenticate", ""), "sin token: 401 con el recurso y el scope de administración", h.get("www-authenticate"))
    st, _h, _ = rpc(t["token"], "/mcp/")
    comprobar(st == 401, "un token de desarrollo no vale en el MCP normal", st)
    st, _ = Cliente().j("GET", "/api/cuenta/yo", cab={"Authorization": "Bearer " + t["token"]})
    comprobar(st == 401, "ni en la API REST", st)
    st, _h, _ = rpc(t["token"], "/mcp/admin")
    comprobar(st == 200, "/mcp/admin sin la barra final también responde", st)

    # ── herramientas
    async with Mcp(t["token"]) as m:
        nombres = await m.herramientas()
        comprobar(all(n in nombres for n in ADMIN_TOOLS) and "crear_mapa" in nombres and "publicar_assets" in nombres,
                  "tiene todas las del MCP normal y las de administración (%d)" % len(nombres), sorted(set(ADMIN_TOOLS) - set(nombres)))

        # usuarios
        r = await m.llamar("listar_usuarios", buscar=ana.j("GET", "/api/cuenta/yo")[1]["email"])
        comprobar(len(r["usuarios"]) == 1 and r["usuarios"][0]["id"] == ana_id and "ultimo_login" in r["usuarios"][0] and "gasto_mes" in r["usuarios"][0],
                  "listar_usuarios con búsqueda, último login y consumo", r)
        r = await m.llamar("ver_usuario", usuario=ana_id)
        comprobar(r["usuario"]["id"] == ana_id and "sesiones" in r and "uso" in r and r["tokens"] and r["tokens"][0]["nombre"] == "normal"
                  and tn["token"] not in json.dumps(r), "ver_usuario: sesiones, consumo y tokens sin el secreto", r)
        r = await m.llamar("editar_usuario", usuario=ana_id, rol="lector", ia_llamadas_hora=7, dry_run=True)
        comprobar(r.get("ensayo") and set(r["cambios"]) == {"rol", "ia_llamadas_hora"}, "editar_usuario en ensayo dice qué cambiaría", r)
        comprobar(adm.j("GET", "/api/admin/usuarios/%s/actividad" % ana_id)[1]["usuario"]["rol"] == "editor", "…y no cambia nada")
        r = await m.llamar("editar_usuario", usuario=ana_id, rol="lector", permisos_seccion={"assets": "editar"}, ia_llamadas_hora=7)
        f = adm.j("GET", "/api/admin/usuarios/%s/actividad" % ana_id)[1]["usuario"]
        comprobar(f["rol"] == "lector" and f["ia_llamadas_hora"] == 7 and f["permisos_propios"] == {"assets": "editar"}, "editar_usuario de verdad", f)
        r = await m.llamar("editar_usuario", usuario=ana_id, limites_del_servidor=["ia_llamadas_hora"], rol="editor", permisos_seccion={"assets": None})
        f = adm.j("GET", "/api/admin/usuarios/%s/actividad" % ana_id)[1]["usuario"]
        comprobar(f["ia_llamadas_hora"] is None and f["rol"] == "editor" and f["permisos_propios"] == {}, "límites del servidor y permisos como el rol", f)
        r = await m.llamar("editar_usuario", usuario=adm_id, suspendido=True)
        comprobar("_error" in r and "dueño del token" in r["_error"], "no puede suspender ni cambiar al dueño del token", r)
        r = await m.llamar("editar_usuario", usuario=ana_id, permisos_seccion={"mapas": "publicar"})
        comprobar("_error" in r, "un nivel que no existe da error", r)
        r = await m.llamar("editar_usuario", usuario=ana_id, suspendido=True, dry_run=True)
        comprobar(r.get("ensayo") and "suspendido" in r["cambios"], "suspender en ensayo", r)
        r = await m.llamar("editar_usuario", usuario=ana_id, suspendido=True)
        st, _ = ana.j("GET", "/api/cuenta/yo")
        comprobar(st == 401, "suspender corta la sesión de la persona", st)
        await m.llamar("editar_usuario", usuario=ana_id, suspendido=False)
        r = await m.llamar("cerrar_sesiones_usuario", usuario=ana_id, dry_run=True)
        comprobar(r.get("ensayo") and "se_cerrarian" in r, "cerrar_sesiones_usuario en ensayo", r)
        r = await m.llamar("cerrar_sesiones_usuario", usuario=ana_id)
        comprobar(r.get("ok") and "cerradas" in r, "cerrar_sesiones_usuario", r)
        r = await m.llamar("ver_usuario", usuario="nadie@prueba.test")
        comprobar("_error" in r, "un usuario que no existe da error claro", r)

        # enlaces de registro
        r = await m.llamar("crear_enlace_registro", rol="lector", permisos_seccion={"assets": "ver"}, usos=2, dias=3, dry_run=True)
        comprobar(r.get("ensayo") and r["se_crearia"]["rol"] == "lector", "crear_enlace_registro en ensayo", r)
        r = await m.llamar("crear_enlace_registro", rol="admin")
        comprobar("_error" in r and "administradores" in r["_error"], "un enlace nunca crea administradores", r)
        r = await m.llamar("crear_enlace_registro", rol="lector", permisos_seccion={"assets": "ver"}, usos=2, dias=3, nota="mcp admin")
        enl = r
        comprobar(r["enlace"].startswith(BASE + "/invitacion/") and r["rol"] == "lector" and r["usos_max"] == 2, "crear_enlace_registro da el enlace", r)
        r = await m.llamar("listar_enlaces_registro")
        mio = [e for e in r["enlaces"] if e["id"] == enl["id"]]
        comprobar(mio and "token" not in mio[0] and "ruta" not in mio[0] and enl["enlace"].rsplit("/", 1)[1] not in json.dumps(r),
                  "listar_enlaces_registro sin el enlace secreto", mio)
        r = await m.llamar("editar_enlace_registro", enlace=enl["id"], mas_usos=3, dry_run=True)
        comprobar(r.get("ensayo") and r["cambiaria"]["mas_usos"] == 3, "editar_enlace_registro en ensayo", r)
        r = await m.llamar("editar_enlace_registro", enlace=enl["id"], mas_usos=3, rol="editor")
        comprobar(r["enlace"]["usos_max"] == 5 and r["enlace"]["cuenta_rol"] == "editor", "editar_enlace_registro", r)
        r = await m.llamar("revocar_enlace_registro", enlace=enl["id"], dry_run=True)
        comprobar(r.get("ensayo"), "revocar_enlace_registro en ensayo", r)
        r = await m.llamar("revocar_enlace_registro", enlace=enl["id"])
        r2 = await m.llamar("listar_enlaces_registro", estado="revocada")
        comprobar(r.get("ok") and any(e["id"] == enl["id"] for e in r2["enlaces"]), "revocar_enlace_registro", r)

        # solicitudes de acceso
        suf = str(int(time.time() * 1000))
        for n in ("a", "b"):
            Cliente().j("POST", "/api/acceso", {"nombre": "Pide " + n, "email": "pide-%s-%s@prueba.test" % (n, suf), "mensaje": "hola"})
        r = await m.llamar("listar_solicitudes_acceso")
        sol = {s["email"]: s["id"] for s in r["solicitudes"]}
        sa, sb = sol.get("pide-a-%s@prueba.test" % suf), sol.get("pide-b-%s@prueba.test" % suf)
        comprobar(sa and sb and r["pendientes"] >= 2, "listar_solicitudes_acceso", r)
        r = await m.llamar("aceptar_solicitud_acceso", solicitud=sa, rol="lector", dry_run=True)
        comprobar(r.get("ensayo") and r["solicitud"] == "atendida", "aceptar en ensayo", r)
        r = await m.llamar("aceptar_solicitud_acceso", solicitud=sa, rol="lector", enviar_correo=False)
        comprobar(r.get("ok") and "/invitacion/" in r["enlace"] and r["estado"] == "atendida", "aceptar_solicitud_acceso crea el enlace", r)
        r = await m.llamar("aceptar_solicitud_acceso", solicitud=sa)
        comprobar("_error" in r, "no se acepta dos veces", r)
        r = await m.llamar("rechazar_solicitud_acceso", solicitud=sb, dry_run=True)
        comprobar(r.get("ensayo"), "rechazar en ensayo", r)
        r = await m.llamar("rechazar_solicitud_acceso", solicitud=sb)
        r2 = await m.llamar("listar_solicitudes_acceso", estado="descartada")
        comprobar(r.get("ok") and any(s["id"] == sb for s in r2["solicitudes"]), "rechazar_solicitud_acceso", r)

        # tokens
        r = await m.llamar("listar_tokens", usuario=ana_id)
        comprobar(any(x["tipo"] == "personal" and x["nombre"] == "normal" for x in r["tokens"]) and tn["token"] not in json.dumps(r)
                  and "hash" not in json.dumps(r), "listar_tokens sin secretos ni hashes", r)
        r = await m.llamar("listar_tokens", tipo="desarrollo")
        comprobar(any(x["id"] == t["id"] for x in r["tokens"]) and t["token"] not in json.dumps(r), "listar_tokens de desarrollo", r)
        r = await m.llamar("revocar_token", token_id=tn["id"], tipo="personal", dry_run=True)
        comprobar(r.get("ensayo") and rpc(tn["token"], "/mcp/")[0] == 200, "revocar_token en ensayo (sigue valiendo)", r)
        r = await m.llamar("revocar_token", token_id=tn["id"], tipo="personal")
        comprobar(r.get("ok") and rpc(tn["token"], "/mcp/")[0] == 401, "revocar_token: el token deja de valer", r)

        # registros
        r = await m.llamar("ver_registro_actividad", evento="mcp_admin", limite=50)
        ev = [e for e in r["eventos"] if (e.get("detalle") or {}).get("herramienta") == "editar_usuario"]
        comprobar(ev and ev[0]["detalle"]["via"] == "mcp_admin" and ev[0]["detalle"]["token"] == "La central" and ev[0]["actor_id"] == adm_id,
                  "el registro apunta «vía MCP admin» con el nombre del token", r["eventos"][:2])
        comprobar(len([e for e in r["eventos"] if (e.get("detalle") or {}).get("herramienta") == "cerrar_sesiones_usuario"
                       and e.get("usuario_id") == ana_id]) == 1,
                  "los ensayos no se apuntan (cerrar_sesiones_usuario: uno de verdad y uno en ensayo → 1 línea)")
        r = await m.llamar("ver_registro_actividad", tipo="admin", usuario=ana_id, texto="", desde="2020-01-01")
        comprobar(any(e["evento"] == "usuario_cambiar" for e in r["eventos"]), "filtros por tipo, usuario y fecha", r["eventos"][:2])
        r = await m.llamar("ver_errores_recientes")
        comprobar(isinstance(r["servidor"], list) and isinstance(r["encargos"], list), "ver_errores_recientes", r)

        # configuración
        r = await m.llamar("ver_configuracion")
        txt = json.dumps(r)
        comprobar(any(e["clave"] == "registro_abierto" for e in r["editables"]) and "mapcreator:mapcreator" not in txt
                  and not any(x["secreto"] and x["valor"] not in ("configurado", "no configurado") for x in r["solo_lectura"]),
                  "ver_configuracion sin valores secretos", [x for x in r["solo_lectura"] if x["secreto"]])
        r = await m.llamar("editar_configuracion", cambios={"ia_limite_dia": 55}, dry_run=True)
        comprobar(r.get("ensayo") and r["cambiaria"]["ia_limite_dia"]["despues"] == 55, "editar_configuracion en ensayo", r)
        r = await m.llamar("editar_configuracion", cambios={"ia_limite_dia": 55})
        r2 = await m.llamar("ver_configuracion")
        e = [x for x in r2["editables"] if x["clave"] == "ia_limite_dia"][0]
        comprobar(r.get("ok") and e["valor"] == 55 and e["origen"] == "base", "editar_configuracion se guarda en la base y se aplica", e)
        r = await m.llamar("editar_configuracion", cambios={"ia_limite_dia": None})
        r2 = await m.llamar("ver_configuracion")
        e = [x for x in r2["editables"] if x["clave"] == "ia_limite_dia"][0]
        comprobar(e["origen"] == "env", "null vuelve al valor del .env", e)
        r = await m.llamar("editar_configuracion", cambios={"SMTP_PASS": "x"})
        comprobar("_error" in r and ".env" in r["_error"], "lo del .env es de solo lectura", r)
        r = await m.llamar("editar_configuracion", cambios={"ia_limite_hora": -3})
        comprobar("_error" in r, "valores fuera de rango se rechazan", r)

        # resumen
        r = await m.llamar("estado_servidor")
        comprobar(r["cifras"]["usuarios"] >= 2 and "version" in r["version"] and r["salud"]["base"].startswith("bien") and r["migraciones_recientes"]
                  and "base" in r["cifras"], "estado_servidor: cifras, salud, versión, base y migraciones", r)

        # novedades
        r = await m.llamar("ver_novedades")
        comprobar(r["actual"]["version"] and isinstance(r["versiones"], list), "ver_novedades", r)
        r = await m.llamar("proponer_novedad", seccion="Agregado", titulo="MCP de administración", texto="Los administradores pueden conectar sus agentes.")
        comprobar(r["linea"] == "- **MCP de administración.** Los administradores pueden conectar sus agentes." and r["publicado"] is False
                  and "Sin publicar" in r["como_aplicarlo"], "proponer_novedad da la línea y explica que no publica", r)
        r = await m.llamar("proponer_novedad", seccion="Otra", titulo="x", texto="y")
        comprobar("_error" in r, "proponer_novedad valida la sección", r)

        # mantenimiento
        for nombre, args in (("reconstruir_miniaturas", {}), ("recalcular_consumo", {}), ("limpiar_papelera_vieja", {}),
                             ("forzar_reindexado", {"tabla": "ajustes"})):
            r = await m.llamar(nombre, dry_run=True, **args)
            comprobar(r.get("ensayo") and "_error" not in r, nombre + " en ensayo", r)
        r = await m.llamar("limpiar_papelera_vieja", dias=5)
        comprobar("_error" in r, "limpiar_papelera_vieja exige 30 días como mínimo", r)
        r = await m.llamar("reconstruir_miniaturas", clase="piezas", limite=3)
        comprobar("rehechas" in r, "reconstruir_miniaturas de verdad", r)
        r = await m.llamar("recalcular_consumo")
        comprobar("rellenadas" in r and isinstance(r["usuarios"], list), "recalcular_consumo de verdad", r)
        r = await m.llamar("forzar_reindexado", modo="analizar", tabla="ajustes")
        comprobar(r.get("ok"), "forzar_reindexado (ANALYZE) de verdad", r)
        r = await m.llamar("forzar_reindexado", modo="reindexar", tabla="no_existe; DROP TABLE x")
        comprobar("_error" in r, "forzar_reindexado no acepta tablas inventadas", r)

        # una herramienta normal con el token de administración queda apuntada como «vía MCP admin»
        p = await m.llamar("crear_mapa", nombre="Mapa desde el MCP admin", ancho=20, largo=20)
        st, act = adm.j("GET", "/api/admin/auditoria?evento=mcp_herramienta&limite=20")
        comprobar(any((e.get("detalle") or {}).get("via") == "mcp_admin" and (e.get("detalle") or {}).get("token") == "La central"
                      for e in act["eventos"]), "las herramientas normales también se apuntan «vía MCP admin»", act["eventos"][:2])

    # ── scopes
    ts = nuevo_token(adm, "Solo registros", ["registros"])
    async with Mcp(ts["token"]) as m:
        r = await m.llamar("listar_usuarios")
        comprobar("_error" in r and "usuarios" in r["_error"], "sin el scope «usuarios» no lista usuarios", r)
        r = await m.llamar("ver_errores_recientes")
        comprobar("_error" not in r, "con su scope sí", r)
        r = await m.llamar("estado_servidor")
        comprobar("_error" not in r, "estado_servidor vale con cualquier scope", r)

    # ── restricción por IP y revocar
    ti = nuevo_token(adm, "Solo desde otra IP", ["registros"], ips=["203.0.113.7/32"])
    comprobar(rpc(ti["token"])[0] == 401, "un token limitado a otra IP no entra")
    ti2 = nuevo_token(adm, "Desde aquí", ["registros"], ips=["0.0.0.0/0", "::/0"])
    comprobar(rpc(ti2["token"])[0] == 200, "con la IP permitida sí")
    st, _ = adm.j("DELETE", "/api/admin/tokens-desarrollo/" + ti2["id"])
    comprobar(st == 200 and rpc(ti2["token"])[0] == 401, "revocar un token de desarrollo lo corta al momento", st)
    st, _ = adm.j("DELETE", "/api/admin/tokens-desarrollo/" + ti2["id"])
    comprobar(st == 404, "revocarlo dos veces da 404", st)

    # ── vencido
    if os.environ.get("DATABASE_URL"):
        import asyncpg
        con = await asyncpg.connect(os.environ["DATABASE_URL"])
        tv = nuevo_token(adm, "Vencerá", ["registros"], dias=1)
        await con.execute("UPDATE tokens_admin SET creado = now() - interval '2 days', vence = now() - interval '1 day' WHERE id = $1::uuid", tv["id"])
        comprobar(rpc(tv["token"])[0] == 401, "un token vencido no entra")
        try:
            await con.execute("UPDATE tokens_admin SET vence = creado + interval '40 days' WHERE id = $1::uuid", tv["id"])
            comprobar(False, "la base no deja un vencimiento de más de 30 días")
        except asyncpg.CheckViolationError:
            comprobar(True, "la base no deja un vencimiento de más de 30 días")
        await con.close()

    # ── si el dueño deja de ser admin, sus tokens dejan de valer
    bea, bea_id = cuenta("Bea-admin-mcp")
    adm.j("PATCH", "/api/admin/usuarios/" + bea_id, {"rol": "admin"})
    tb = nuevo_token(bea, "De Bea", ["usuarios"])
    comprobar(rpc(tb["token"])[0] == 200, "el token de otra admin funciona")
    async with Mcp(tb["token"]) as m:
        r = await m.llamar("editar_usuario", usuario=adm_id, rol="editor")
        comprobar("_error" in r and "OO_ADMINS" in r["_error"], "no se le quita el rol a un administrador fijado (ni al último)", r)
    adm.j("PATCH", "/api/admin/usuarios/" + bea_id, {"rol": "editor"})
    comprobar(rpc(tb["token"])[0] == 401, "si deja de ser admin, su token deja de valer")
    adm.j("PATCH", "/api/admin/usuarios/" + bea_id, {"rol": "admin"})
    adm.j("PATCH", "/api/admin/usuarios/" + bea_id, {"suspendido": True})
    comprobar(rpc(tb["token"])[0] == 401, "si se suspende, tampoco")
    adm.j("PATCH", "/api/admin/usuarios/" + bea_id, {"suspendido": False, "rol": "editor"})

    # ── OAuth con el scope «admin»
    st, d = Cliente().j("GET", "/.well-known/oauth-protected-resource/mcp/admin")
    comprobar(st == 200 and d["resource"] == BASE + "/mcp/admin" and d["scopes_supported"] == ["admin"], "metadatos del recurso de administración", d)
    if os.environ.get("DATABASE_URL"):     # el registro dinámico tiene tope por IP y hora (como en prueba_oauth.py)
        import asyncpg
        con = await asyncpg.connect(os.environ["DATABASE_URL"])
        await con.execute("UPDATE oauth_clientes SET creado = creado - interval '2 hours' WHERE creado > now() - interval '1 hour'")
        await con.close()
    st, cli = registrar("Central de prueba")
    v, reto = pkce()
    st, loc, cuerpo = autorizar(adm, cli["client_id"], reto, scope="mapas admin", resource=BASE + "/mcp/admin")
    q = qs(loc)
    comprobar(st == 302 and q.get("code"), "un admin autoriza el scope «admin»", (st, loc))
    comprobar("ADMINISTRAR" in cuerpo, "la pantalla de permiso dice que podrá administrar")
    st, tok = form("/oauth/token", {"grant_type": "authorization_code", "code": q.get("code", ""), "redirect_uri": "http://127.0.0.1:33418/callback",
                                    "code_verifier": v, "client_id": cli["client_id"]})
    comprobar(st == 200 and tok.get("scope") == "mapas admin", "el token OAuth trae el scope admin", tok)
    comprobar(rpc(tok["access_token"])[0] == 200, "el token OAuth de administración entra en /mcp/admin")
    comprobar(rpc(tok["access_token"], "/mcp/")[0] == 401, "y no en el MCP normal")
    st, tok2 = form("/oauth/token", {"grant_type": "refresh_token", "refresh_token": tok["refresh_token"], "client_id": cli["client_id"]})
    comprobar(st == 200 and tok2.get("scope") == "mapas admin" and rpc(tok2["access_token"])[0] == 200, "al refrescar sigue siendo de administración", tok2)
    v, reto = pkce()
    st, loc, cuerpo = autorizar(adm, cli["client_id"], reto)
    st, tokn = form("/oauth/token", {"grant_type": "authorization_code", "code": qs(loc).get("code", ""), "redirect_uri": "http://127.0.0.1:33418/callback",
                                     "code_verifier": v, "client_id": cli["client_id"]})
    comprobar(st == 200 and rpc(tokn["access_token"])[0] == 401, "un token OAuth normal (scope mapas) no entra en /mcp/admin", tokn)
    ana, _ = cuenta("Ana-admin-mcp")
    v, reto = pkce()
    st, loc, cuerpo = autorizar(ana, cli["client_id"], reto, scope="mapas admin", resource=BASE + "/mcp/admin")
    comprobar(st == 403 and "administrador" in cuerpo, "alguien sin rol admin no puede autorizar el scope «admin»", (st, cuerpo[:200]))

    # ── límite de peticiones (al final: deja el ajuste bajo un momento)
    tl = nuevo_token(adm, "Límite", ["config"])
    async with Mcp(tl["token"]) as m:
        r = await m.llamar("editar_configuracion", cambios={"mcp_admin_limite_min": 4})
        comprobar(r.get("ok"), "baja el límite a 4 por minuto", r)
    tr = nuevo_token(adm, "Ráfaga", ["registros"])
    estados = [rpc(tr["token"])[0] for _ in range(6)]
    comprobar(estados[:4] == [200] * 4 and estados[-1] == 429, "pasado el límite por minuto responde 429", estados)
    tv = nuevo_token(adm, "Vuelta", ["config"])        # el límite es por token: con uno nuevo se vuelve al valor del .env al momento
    async with Mcp(tv["token"]) as m:
        r = await m.llamar("editar_configuracion", cambios={"mcp_admin_limite_min": None})
        comprobar(r.get("ok"), "vuelve el límite del .env", r)
    for x in (t, ts, ti, tl, tr, tv):
        adm.j("DELETE", "/api/admin/tokens-desarrollo/" + x["id"])


if __name__ == "__main__":
    asyncio.run(main())
    print("fallos=%d" % cliente.fallos)
    sys.exit(1 if cliente.fallos else 0)
