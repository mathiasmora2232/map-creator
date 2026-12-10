"""Ordenar un mapa en capas y grupos (sin Claude, sin escribir): decide la capa de cada objeto por su tipo y nombre, y agrupa cada torre,
edificio y tramo de muralla. Devuelve un plan que se convierte en operaciones del motor (`operaciones_de`): las escribe quien llama con
`OPS.aplicar` (todo o nada, historial, dry_run). Lo usan la herramienta `ordenar_mapa` del MCP y `construir`/`colocar_asset` al crear;
la gemela del editor (solo capas por tipo y un grupo por llamada a construir) es `OOOrdenar` en `editor/src/construccion/ordenar.ts`."""

from __future__ import annotations

import re

from . import espacio as E

# nombre de la capa, color y orden
CAPAS = {
    "Murallas": ("#8d7b68", 1),
    "Interiores": ("#b07d4f", 2),
    "Decoración": ("#7aa874", 3),
    "Luces": ("#e8c547", 4),
    "Terreno": ("#5f8f5a", 5),
}

_CONSTRUCCION = {"muro", "techo", "habitacion", "fundacion", "puerta", "ventana", "hueco", "trampilla", "escalera", "rampa", "balcon",
                 "edificio", "kit", "suelo"}
_LUZ = re.compile(r"\b(?:luz|luces|farola|lampara|foco|reflector|aplique|luminaria|antorcha|antorchas|vela|velas|candelabro|brasero|"
                  r"pebetero|hoguera|fogata|farol|linterna|chimenea encendida)\b")
_TERRENO = re.compile(r"\b(?:arbol|arboles|palmera|arbusto|pino|planta|seto|flor|flores|cesped|hierba|matorral|roca|rocas|piedra|piedras|"
                      r"tronco|follaje|camino|sendero|calle|carretera|agua|rio|lago|estanque|charco|terreno|colina|monte|pasto|arena|"
                      r"grava|acantilado|foso)\b")
_ESTRUCTURA = re.compile(r"\b(?:muro|muros|muralla|pared|torre|torres|torreon|torreta|almena|almenas|adarve|columna|pilar|contrafuerte|"
                         r"bastion|baluarte|garita|barbacana|porton|portal|arco|puente levadizo|rastrillo|escalera|rampa|tejado|techo|"
                         r"cubierta|fundacion|cimiento|suelo|piso|edificio|castillo|fortaleza)\b")
# lo que da nombre a un edificio: sus piezas y lo que tiene dentro van con él
_EDIFICIO = re.compile(r"\b(?:torre|torreon|torre del homenaje|edificio|casa|capilla|iglesia|castillo|caseta|cabana|molino|establo|"
                       r"herreria|taberna|posada|granero|cuartel|barracon|almacen|bodega|garita|templo|palacio|mansion|tienda)\b")


def _etq(m: E.Mapa, i: str) -> tuple[str, str]:
    d = m.docs[i][1]
    t = str(d.get("tipo") or "")
    b = E.base_tipo(t)
    return b, E._llano(t.split(":")[-1] + " " + m.nombre_doc(i) + " " + b).replace("_", " ")


def capa_de(m: E.Mapa, i: str, dentro: set) -> str:
    """La capa que le toca a un objeto. dentro = ids que están dentro de un edificio o una habitación (interiores)."""
    # primero por lo que ES (tipo, categoría del catálogo, uso de la ficha del modelo); las palabras del nombre, solo si eso no lo dice
    c = E.clase(m, i)
    if c == "luz":
        return "Luces"
    if c in ("vegetacion", "roca", "calle"):
        return "Terreno"
    if c in ("muro", "suelo", "techo", "puerta", "ventana", "hueco", "escalera", "balcon", "edificio", "estructura"):
        return "Murallas"
    if c == "otro":
        b, e = _etq(m, i)
        if _LUZ.search(e):
            return "Luces"
        if _TERRENO.search(e) and not _ESTRUCTURA.search(e):
            return "Terreno"
        if b in _CONSTRUCCION or _ESTRUCTURA.search(e):
            return "Murallas"
    return "Interiores" if i in dentro else "Decoración"


def _dentro(P, x, z, holgura=0.3) -> bool:
    if E.dentro(x, z, P):
        return True
    return any(E._seg((x, z), P[k], P[(k + 1) % len(P)]) <= holgura for k in range(len(P)))


def _miembros_de(m: E.Mapa, sitio: dict, libres: set) -> list[str]:
    """Lo que cae dentro de la huella de un edificio o habitación (y más chico que él)."""
    P = sitio.get("contorno") or sitio["huella"]
    area = abs(E._area(P))
    out = []
    for i in sorted(libres):
        o = m.objetos.get(i)
        if o is None or i == sitio["id"]:
            continue
        x, z = E._centro(o)
        if o["y1"] < sitio["y0"] - 0.5 or not _dentro(P, x, z):
            continue
        if abs(E._area(o.get("contorno") or o["huella"])) > area * 1.05:
            continue
        out.append(i)
    return out


def _de_pared(m: E.Mapa, grupo: set, libres: set) -> set:
    """Las puertas, ventanas y huecos de las paredes del grupo."""
    return {i for i in libres if (m.docs[i][1].get("datos") or {}).get("muro") in grupo}


def plan(m: E.Mapa, ids: list[str] | None = None, agrupados: set | None = None, forzar: bool = False, agrupar: bool = True) -> dict:
    """{"capas": {id: capa}, "grupos": [{nombre, ids}]}. ids: solo esos (por defecto todo el mapa). agrupados: ids que ya están en un
    grupo (no se tocan). Sin forzar solo cambia de capa lo que está en «General» (no pisa lo que ya ordenó alguien)."""
    mirar = [i for i in (ids if ids is not None else list(m.docs)) if i in m.docs]
    agrupados = set(agrupados or ())
    libres = {i for i in mirar if i not in agrupados}
    grupos: list[dict] = []
    dentro: set = set()
    if agrupar:
        # 1) edificios y torres con nombre, de mayor a menor: sus piezas y lo que tienen dentro
        sitios = sorted((m.objetos[i] for i in libres if i in m.objetos and (m.objetos[i]["base"] in ("edificio", "kit")
                         or _EDIFICIO.search(_etq(m, i)[1]))), key=lambda o: -abs(E._area(o.get("contorno") or o["huella"])))
        for s in sitios:
            if s["id"] not in libres:
                continue
            g = {s["id"], *_miembros_de(m, s, libres)}
            g |= _de_pared(m, g, libres)
            dentro |= g - {s["id"]}
            if len(g) >= 2:
                grupos.append({"nombre": E.nombre(s), "ids": sorted(g)})
                libres -= g
        # 2) habitaciones: sus paredes, techo, suelo y lo de dentro
        for h in sorted((m.objetos[i] for i in libres if i in m.objetos and m.objetos[i]["base"] == "habitacion" and m.objetos[i].get("contorno")),
                        key=lambda o: -abs(E._area(o["contorno"]))):
            if h["id"] not in libres:
                continue
            P = h["contorno"]
            g = {h["id"]}
            for i in list(libres):
                o = m.objetos.get(i)
                if o is None:
                    continue
                if o["base"] == "muro":
                    a, b = E.extremos_pared(o)
                    if _dentro(P, *a, E.union_pared(o)) and _dentro(P, *b, E.union_pared(o)):
                        g.add(i)
                elif _dentro(P, *E._centro(o), 0.05) and abs(E._area(o.get("contorno") or o["huella"])) <= abs(E._area(P)) * 1.05:
                    g.add(i)
            g |= _de_pared(m, g, libres)
            dentro |= {i for i in g if m.objetos.get(i) and m.objetos[i]["base"] not in _CONSTRUCCION}
            if len(g) >= 2:
                grupos.append({"nombre": E.nombre(h) if h["nombre"] else "Edificio %d" % (len(grupos) + 1), "ids": sorted(g)})
                libres -= g
        # 3) lo que queda de muralla: paredes unidas por los extremos, con sus puertas y ventanas
        muros = [m.objetos[i] for i in sorted(libres) if i in m.objetos and m.objetos[i]["base"] == "muro"]
        padre = {o["id"]: o["id"] for o in muros}

        def raiz(k):
            while padre[k] != k:
                padre[k] = padre[padre[k]]
                k = padre[k]
            return k
        for a_i, a in enumerate(muros):
            ea = E.extremos_pared(a)
            for b in muros[a_i + 1:]:
                if abs(a["y"] - b["y"]) > 0.3:
                    continue
                eb = E.extremos_pared(b)
                tol = max(E.union_pared(a), E.union_pared(b))
                if any(E._seg(p, *eb) <= tol for p in ea) or any(E._seg(p, *ea) <= tol for p in eb):
                    padre[raiz(a["id"])] = raiz(b["id"])
        comp: dict = {}
        for o in muros:
            comp.setdefault(raiz(o["id"]), set()).add(o["id"])
        n = 0
        for c in sorted(comp.values(), key=lambda c: -len(c)):
            g = c | _de_pared(m, c, libres)
            if len(g) >= 2:
                n += 1
                grupos.append({"nombre": "Muralla" if n == 1 else "Muralla %d" % n, "ids": sorted(g)})
                libres -= g
    else:
        for o in m.objetos.values():
            if o["id"] in mirar and (o["base"] in ("edificio", "kit") or _EDIFICIO.search(_etq(m, o["id"])[1])):
                dentro |= set(_miembros_de(m, o, set(mirar)))
    capas = {}
    for i in mirar:
        actual = m.docs[i][1].get("capa") or "General"
        if forzar or actual == "General":
            c = capa_de(m, i, dentro)
            if c != actual:
                capas[i] = c
    return {"capas": capas, "grupos": grupos}


def operaciones_de(p: dict, capas_mapa: dict) -> list[dict]:
    """El plan → operaciones del motor: crea las capas que falten, pasa cada objeto a la suya y agrupa."""
    existentes = {str((c or {}).get("nombre") or k) for k, c in (capas_mapa or {}).items() if isinstance(c, dict)}
    ops: list[dict] = []
    por_capa: dict = {}
    for i, c in p["capas"].items():
        por_capa.setdefault(c, []).append(i)
    for c in sorted(por_capa, key=lambda c: CAPAS.get(c, ("", 99))[1]):
        if c not in existentes and c != "General":
            col, orden = CAPAS.get(c, ("#7c8a99", 9))
            ops.append({"op": "crear_capa", "nombre": c, "color": col, "orden": orden})
        ops.append({"op": "editar", "ids": sorted(por_capa[c]), "capa": c})
    for g in p["grupos"]:
        ops.append({"op": "agrupar", "ids": g["ids"], "nombre": g["nombre"][:60]})
    return ops


def resumen(p: dict) -> dict:
    cuenta: dict = {}
    for c in p["capas"].values():
        cuenta[c] = cuenta.get(c, 0) + 1
    return {"a_capas": cuenta, "grupos": [{"nombre": g["nombre"], "objetos": len(g["ids"])} for g in p["grupos"]]}


def plan_creacion(m: E.Mapa, ids: list[str], grupos: dict) -> dict:
    """Lo recién creado (una llamada a construir): capas por tipo y un grupo con todo lo construido. Las puertas, ventanas y huecos de
    una pared que ya está en un grupo entran en ese grupo (se rehace con todos sus miembros)."""
    ids = [i for i in ids if i in m.docs]
    p = plan(m, ids, agrupar=False)
    grupo_de = {str(x)[1:]: k for k, g in grupos.items() for x in (g.get("miembros") or []) if isinstance(x, str) and x.startswith("n")}
    a_grupo: dict = {}
    sueltos = []
    for i in ids:
        muro = (m.docs[i][1].get("datos") or {}).get("muro")
        if isinstance(muro, str) and muro in grupo_de and muro not in ids:
            a_grupo.setdefault(grupo_de[muro], []).append(i)
        else:
            sueltos.append(i)
    out = []
    for k, nuevos in a_grupo.items():
        g = grupos[k]
        viejos = [str(x)[1:] for x in g.get("miembros") or [] if isinstance(x, str) and x.startswith("n")]
        out.append({"nombre": str(g.get("nombre") or "Grupo"), "ids": viejos + nuevos})
    if len(sueltos) >= 2:
        es = [_etq(m, i) for i in sueltos]
        if any(re.search(r"\b(?:torre|torreon)\b", e) for _b, e in es):
            nombre = "Torre"
        elif any(b in ("habitacion", "techo") for b, _e in es):
            nombre = "Edificio"
        elif all(b in ("muro", "puerta", "ventana", "hueco") for b, _e in es):
            nombre = "Muralla"
        else:
            nombre = "Construcción"
        out.append({"nombre": nombre, "ids": sueltos})
    p["grupos"] = out
    return p
