"""Utilizables y efectos (docs/DISENO_UTILIZABLES_EFECTOS.md).

Sin servidor: la tabla api/componentes.json es idéntica a nucleo/src/componentes.json y el limpiador de Python da lo mismo que los
casos de paridad (nucleo/src/casos_componentes.json, que también pasan Rust y TypeScript):
    python api/pruebas/prueba_componentes.py            (--grabar reescribe los casos con lo que da Python)
Con servidor de PRUEBA: además el MCP (crear_efectos, marcar_utilizable, ver_objeto, crear_asset/editar_asset con utilizable,
listar_assets(uso), dry_run, permisos y deshacer):
    python api/pruebas/prueba_componentes.py http://127.0.0.1:8077
"""
import asyncio
import json
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(RAIZ / "api"))
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from app import componentes as C  # noqa: E402

CASOS = RAIZ / "nucleo/src/casos_componentes.json"
fallos = 0


def comprobar(cond, texto, extra=None):
    global fallos
    print(("BIEN   " if cond else "FALLA  ") + texto + ("" if cond or extra is None else "  → %r" % (extra,)))
    fallos += 0 if cond else 1


ENTRADAS = [
    ("arma vacía: todo por defecto", "utilizable", None, {"clase": "arma"}),
    ("arma recortada y opciones malas", "utilizable", None, {"clase": "arma", "dano": -5, "tipo": "laser", "cadencia": 2.34567,
                                                               "municion": 12.6, "agarre": [1, 2, 999], "disparo": [1, "x", 0], "raro": 1}),
    ("clase desconocida", "utilizable", None, {"clase": "nave"}),
    ("sin clase", "utilizable", None, {"dano": 3}),
    ("vehículo con ruedas, asientos y cámara", "utilizable", None, {"clase": "vehiculo", "tipo": "moto", "velocidad": 99999,
                                                                     "asientos": [[0, 0.8, 0], [1, 1], "x", [0.5, 0.8, 0]],
                                                                     "ruedas": [{"p": [1, 0.3, 0.8], "radio": 9, "motriz": True}, {"p": "x"},
                                                                                {"p": [-1, 0.3, 0.8], "gira": 1}],
                                                                     "camara": [-60, 3, 0], "recoger": True}),
    ("herramienta, llave, consumible y recogible", "utilizable", None, {"clase": "herramienta", "uso": "cavar", "durabilidad": -7}),
    ("llave con texto largo", "utilizable", None, {"clase": "llave", "numero": 3.5, "abre": "  " + "puerta norte " * 10 + "  "}),
    ("consumible negativo", "utilizable", None, {"clase": "consumible", "efecto": "veneno", "cantidad": -40, "duracion": 5, "peso": True}),
    ("recogible no apilable", "utilizable", None, {"clase": "recogible", "tipo": "gema", "apilable": False, "max_pila": 0, "valor": 1e12}),
    ("estela", "fx", "estela", {"color": "#FF0000", "ancho_inicio": 0.5, "duracion": 0}),
    ("luz con color malo", "fx", "luz", {"color": "rojo", "intensidad": 3, "sombras": True}),
    ("foco", "fx", "foco", {"angulo": 400, "inclinacion": -120}),
    ("área", "fx", "area", {"doble": True}),
    ("partículas humo (preset)", "fx", "particulas", {"preset": "humo"}),
    ("partículas chispas cambiadas", "fx", "particulas", {"preset": "chispas", "tasa": 5000, "color": "#00ff00"}),
    ("partículas preset malo", "fx", "particulas", {"preset": "nieve"}),
    ("decal", "fx", "decal", {"imagen": "grieta", "opacidad": 2}),
    ("niebla", "fx", "niebla", {"densidad": 0.8, "color": "#aabbcc"}),
    ("postpro", "fx", "postpro", {"global": True, "bloom": 1.5, "vineta": 0.4, "saturacion": -30, "tinte": "#ffeedd"}),
    ("efecto desconocido", "fx", "rayo", {}),
    ("componentes: hasta 8 y los malos fuera", "componentes", None, [{"clase": "luz", "p": [0, 1, 0], "fx": {"intensidad": 3}}] * 9
     + [{"clase": "nada"}, "x", {"clase": "estela", "giro": [90, 999], "tam": [0, 2]}]),
    ("componentes: estela y foco", "componentes", None, [{"clase": "estela", "p": [0.4, 0, 0], "fx": {"color": "#88ccff"}},
                                                        {"clase": "foco", "p": [2.2, 0.7, 0.6], "giro": [0, 10], "fx": {"alcance": 30}}]),
    ("utilizable_de: lo propio gana campo a campo", "utilizable_de", None,
     {"props": {"utilizable": {"clase": "arma", "dano": 99}}, "asset": None, "catalogo": C.de_catalogo("espada")}),
    ("utilizable_de: null = prop", "utilizable_de", None, {"props": {"utilizable": None}, "asset": {"clase": "arma"}, "catalogo": None}),
    ("utilizable_de: false = prop (el editor no guarda null)", "utilizable_de", None, {"props": {"utilizable": False}, "asset": {"clase": "arma"}, "catalogo": C.de_catalogo("espada")}),
    ("utilizable_de: del asset", "utilizable_de", None, {"props": {}, "asset": {"clase": "llave", "numero": 4}, "catalogo": None}),
    ("utilizable_de: otra clase propia tapa la del catálogo", "utilizable_de", None,
     {"props": {"utilizable": {"clase": "recogible", "valor": 5}}, "asset": None, "catalogo": C.de_catalogo("espada")}),
    ("utilizable_de: nada", "utilizable_de", None, {"props": {}, "asset": None, "catalogo": None}),
    ("utilizable_de: coche del catálogo", "utilizable_de", None, {"props": None, "asset": None, "catalogo": C.de_catalogo("coche")}),
]


def calcular(que, clase, entrada):
    if que == "utilizable":
        return C.utilizable(entrada)
    if que == "fx":
        return C.fx(clase, entrada)
    if que == "componentes":
        return C.componentes(entrada)
    return C.utilizable_de(entrada.get("props"), entrada.get("asset"), entrada.get("catalogo"))


def sin_servidor(grabar: bool) -> None:
    a, b = (RAIZ / "nucleo/src/componentes.json").read_bytes(), (RAIZ / "api/componentes.json").read_bytes()
    comprobar(a == b, "api/componentes.json es idéntica a nucleo/src/componentes.json")
    if grabar:
        casos = [{"nombre": n, "que": q, **({"clase": c} if c else {}), "entrada": e, "sale": calcular(q, c, e)} for n, q, c, e in ENTRADAS]
        CASOS.write_text(json.dumps({"nota": "Lo genera api/pruebas/prueba_componentes.py --grabar; lo pasan Rust, Python y TypeScript.",
                                     "casos": casos}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print("grabados %d casos en %s" % (len(casos), CASOS))
    casos = json.loads(CASOS.read_text(encoding="utf-8"))["casos"]
    malos = [c["nombre"] for c in casos if json.dumps(calcular(c["que"], c.get("clase"), c["entrada"]), sort_keys=True)
             != json.dumps(c["sale"], sort_keys=True)]
    comprobar(not malos and len(casos) >= 20, "Python da lo mismo que los %d casos de paridad" % len(casos), malos)
    # comprobaciones de sentido (que los casos no graben un error)
    u = C.utilizable({"clase": "arma", "dano": -5, "tipo": "laser", "agarre": [1, 2, 999]})
    comprobar(u["dano"] == 0 and u["tipo"] == "cuerpo" and u["agarre"] == [1, 2, 50] and u["recoger"] is True, "arma recortada", u)
    comprobar(C.utilizable({"clase": "vehiculo"})["recoger"] is False, "un vehículo no se recoge por defecto")
    comprobar(C.fx("particulas", {"preset": "humo"})["vida"] == 4.0, "el preset de partículas pone sus valores")
    comprobar(len(C.componentes([{"clase": "luz"}] * 12)) == 8, "como mucho 8 componentes")
    comprobar(C.utilizable_de({"utilizable": None}, {"clase": "arma"}) is None, "utilizable null: es un prop")
    malos = [k for k, it in C.TABLA["catalogo_utilizables"].items() if C.utilizable(it["u"]) is None]
    comprobar(not malos, "cada utilizable del catálogo es válido", malos)


# ───────────── con servidor ─────────────

async def con_servidor() -> None:
    import cliente
    from prueba_mcp_permisos import Mcp, cuenta
    cliente.fallos = 0
    ana, ana_id = cuenta("comp-ana")
    st, tok = ana.j("POST", "/api/cuenta/tokens", {"nombre": "Efectos"})
    assert st == 201, (st, tok)
    st, p = ana.j("POST", "/api/proyectos", {"nombre": "Efectos y utilizables", "plantilla": "vacio"})
    assert st == 201, (st, p)
    pid = p["id"]
    async with Mcp(tok["token"]) as m:
        tools = {t.name for t in (await m.s.list_tools()).tools}
        comprobar({"crear_efectos", "marcar_utilizable"} <= tools, "el MCP tiene crear_efectos y marcar_utilizable")
        # efectos sueltos
        r = await m.llamar("crear_efectos", mapa=pid, efectos=[
            {"clase": "particulas", "x": 2, "z": 3, "fx": {"preset": "fuego"}},
            {"clase": "niebla", "x": 0, "z": 0, "tamano": [8, 3, 6], "fx": {"densidad": 0.7}},
            {"clase": "postpro", "x": 0, "z": 0, "tamano": [10, 4, 10], "fx": {"bloom": 1.2, "vineta": 0.3}},
            {"clase": "decal", "x": 1, "z": 1, "fx": {"imagen": "grieta"}},
            {"clase": "area", "x": 0, "y": 2.8, "z": 0, "tamano": [2, 1, 0.1]}])
        comprobar("_error" not in r and len(r.get("ids", [])) == 5, "crear_efectos: 5 efectos sueltos", r)
        ids = r.get("ids", [])
        if ids:
            v = await m.llamar("ver_objeto", mapa=pid, ids=ids[:2])
            o = (v.get("objetos") or [{}])[0]
            comprobar(str(o.get("tipo")).startswith("efecto:") and (o.get("efecto") or {}).get("clase") == "particulas"
                      and (o.get("efecto") or {}).get("fx", {}).get("tasa") == 40, "ver_objeto: el efecto limpio con su preset", o)
            o2 = (v.get("objetos") or [{}, {}])[1]
            comprobar(o2.get("datos", {}).get("sx") == 8, "el tamaño de la niebla va en sx/sy/sz", o2.get("datos"))
        r = await m.llamar("crear_efectos", mapa=pid, efectos=[{"clase": "laser", "x": 0, "z": 0}])
        comprobar("_error" in r and "laser" in r["_error"], "una clase de efecto que no existe da un error claro", r)
        # un utilizable del catálogo y componentes en él
        r = await m.llamar("colocar_asset", mapa=pid, objetos=[{"tipo": "utilizable:espada", "x": 5, "z": 5},
                                                              {"tipo": "utilizable:coche", "x": 10, "z": 0}])
        comprobar("_error" not in r and len(r.get("ids", [])) == 2, "colocar_asset con utilizables del catálogo", r)
        esp, coche = (r.get("ids") or [None, None])[:2]
        if esp:
            v = await m.llamar("ver_objeto", mapa=pid, ids=[esp, coche])
            u = (v.get("objetos") or [{}])[0].get("utilizable") or {}
            comprobar(u.get("clase") == "arma" and u.get("estela") is True and u.get("dano") == 25, "la espada del catálogo es un arma", u)
            uc = (v.get("objetos") or [{}, {}])[1].get("utilizable") or {}
            comprobar(uc.get("clase") == "vehiculo" and len(uc.get("ruedas", [])) == 4 and uc.get("recoger") is False,
                      "el coche conducible trae ruedas y asientos", uc)
            r = await m.llamar("crear_efectos", mapa=pid, efectos=[{"clase": "estela", "en_objeto": esp, "p": [0.45, 0, 0], "fx": {"color": "#88ccff"}}])
            comprobar("_error" not in r and r.get("componentes") == 1, "crear_efectos(en_objeto): estela pegada a la espada", r)
            r = await m.llamar("crear_efectos", mapa=pid, efectos=[
                {"clase": "foco", "en_objeto": coche, "p": [2.2, 0.7, 0.6], "fx": {"alcance": 30}},
                {"clase": "foco", "en_objeto": coche, "p": [2.2, 0.7, -0.6], "fx": {"alcance": 30}}])
            comprobar("_error" not in r and r.get("componentes") == 2, "faros del coche como componentes", r)
            v = await m.llamar("ver_objeto", mapa=pid, ids=[coche])
            ef = (v.get("objetos") or [{}])[0].get("efectos") or []
            comprobar(len(ef) == 2 and ef[0]["fx"]["alcance"] == 30 and ef[0]["clase"] == "foco", "ver_objeto: los componentes del coche", ef)
            # marcar_utilizable: cambiar, ensayo, volver a prop
            r = await m.llamar("marcar_utilizable", mapa=pid, ids=[esp], utilizable={"clase": "arma", "dano": 80}, dry_run=True)
            comprobar("_error" not in r and r.get("ensayo") is True, "marcar_utilizable dry_run no guarda", r)
            v = await m.llamar("ver_objeto", mapa=pid, ids=[esp])
            comprobar((v.get("objetos") or [{}])[0].get("utilizable", {}).get("dano") == 25, "…y la espada sigue con 25")
            r = await m.llamar("marcar_utilizable", mapa=pid, ids=[esp], utilizable={"clase": "arma", "dano": 80})
            comprobar("_error" not in r and r.get("marcados") == 1 and r.get("lote"), "marcar_utilizable cambia el daño (con lote)", r)
            v = await m.llamar("ver_objeto", mapa=pid, ids=[esp])
            u = (v.get("objetos") or [{}])[0].get("utilizable") or {}
            comprobar(u.get("dano") == 80 and u.get("estela") is True, "el daño nuevo y lo demás del catálogo", u)
            r = await m.llamar("marcar_utilizable", mapa=pid, ids=[esp], utilizable=None)
            v = await m.llamar("ver_objeto", mapa=pid, ids=[esp])
            comprobar((v.get("objetos") or [{}])[0].get("utilizable") is None, "utilizable=null la deja como prop", v)
            r = await m.llamar("marcar_utilizable", mapa=pid, ids=[esp], utilizable={"clase": "cohete"})
            comprobar("_error" in r, "marcar_utilizable con clase mala da error", r)
            r = await m.llamar("deshacer", mapa=pid)
            comprobar("_error" not in r, "deshacer funciona tras marcar_utilizable", r)
        # assets utilizables
        r = await m.llamar("crear_asset", nombre="Hacha de prueba", piezas=[{"forma": "caja", "tam": [0.8, 0.05, 0.05]}, {"forma": "caja", "pos": [0.35, 0, 0], "tam": [0.1, 0.05, 0.3]}],
                           utilizable={"clase": "arma", "tipo": "cuerpo", "dano": 33, "agarre": [-0.3, 0, 0]})
        aid = (r.get("asset") or {}).get("id")
        comprobar("_error" not in r and aid and (r["asset"].get("utilizable") or {}).get("dano") == 33, "crear_asset con utilizable", r)
        if aid:
            a = await m.llamar("ver_asset", asset=aid)
            comprobar((a.get("utilizable") or {}).get("dano") == 33 and a.get("categoria") == "utilizables", "ver_asset: el utilizable y la categoría", a)
            l = await m.llamar("listar_assets", texto="Hacha de prueba", uso="utilizables")
            comprobar(any(x.get("id") == aid for x in l.get("modelos", [])), "listar_assets(uso=utilizables) lo encuentra", l)
            l = await m.llamar("listar_assets", texto="Hacha de prueba", uso="props")
            comprobar(not any(x.get("id") == aid for x in l.get("modelos", [])), "…y uso=props no", l)
            r = await m.llamar("editar_asset", asset=aid, utilizable="prop")
            a = await m.llamar("ver_asset", asset=aid)
            comprobar("_error" not in r and a.get("utilizable") is None, "editar_asset(utilizable=\"prop\") lo vuelve prop", a)
            r = await m.llamar("editar_asset", asset=aid, utilizable={"clase": "herramienta", "uso": "cortar"})
            a = await m.llamar("ver_asset", asset=aid)
            comprobar((a.get("utilizable") or {}).get("uso") == "cortar", "editar_asset con otro utilizable", a)
    # permisos: con «Mapas: ver» no crea efectos
    adm, _ = cuenta("Admin", "admin-prueba@prueba.test")
    adm.j("PATCH", f"/api/admin/usuarios/{ana_id}", {"permisos": {"mapas": "ver"}})
    async with Mcp(tok["token"]) as m:
        r = await m.llamar("crear_efectos", mapa=pid, efectos=[{"clase": "luz", "x": 0, "z": 0}])
        comprobar("_error" in r and "permiso" in r["_error"].lower(), "sin «Mapas: editar» no crea efectos", r)
        r = await m.llamar("marcar_utilizable", mapa=pid, ids=["x"], utilizable={"clase": "llave"})
        comprobar("_error" in r and "permiso" in r["_error"].lower(), "…ni marca utilizables", r)
    adm.j("PATCH", f"/api/admin/usuarios/{ana_id}", {"permisos": {}})


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    sin_servidor("--grabar" in sys.argv)
    if args:
        import cliente
        asyncio.run(con_servidor())
        fallos += cliente.fallos
    print("fallos=%d" % fallos)
    sys.exit(1 if fallos else 0)
