"""Encargos del asistente: el trabajo de cada mensaje corre en el SERVIDOR y no se corta si la persona cambia de página, cierra la pestaña
o se cae la conexión.

    POST /api/asistente                          (panel)     {version: 2, sesion, desde, mensaje?, clave?, tope_pasos?, tope_gasto?}
    POST /api/asistente/creador                  (creador)   igual
    POST /api/proyectos/{pid}/asistente          (editor)    igual                → 202 {encargo, n}
    GET  /api/asistente/sesiones/{sid}/vivo?desde=n   eventos (SSE): mensaje, encargo, revisiones. Se reconecta solo (Last-Event-ID).
    GET  /api/asistente/encargos?proyecto&asset       encargos activos del usuario (el editor y el creador los retoman al abrir)
    POST /api/asistente/encargos/{id}/detener
    POST /api/asistente/encargos/{id}/tomar      {pestana}               la pestaña se queda con las herramientas del navegador
    POST /api/asistente/encargos/{id}/resultados {pestana, resultados}   y entrega lo que salió
    POST /api/asistente/encargos/{id}/revisar    {pestana}               editor: ids para la revisión final (una sola pestaña)

Cómo funciona:
- Crear un encargo guarda el texto del usuario y una fila en asistente_encargos (en_cola). Un solo encargo activo por conversación (índice
  único): si llega otro texto mientras trabaja → 409 «ocupada» con el encargo, para que la pestaña se una a él. El mismo envío repetido
  (misma `clave`) devuelve el mismo encargo, sin duplicar nada.
- Cada proceso tiene un trabajador (`arrancar`). Toma encargos con FOR UPDATE SKIP LOCKED y un candado que vence (candado_hasta) y que
  renueva mientras trabaja. Si el proceso muere, el candado vence y otro proceso lo retoma desde lo que quedó guardado en la base.
- Un paso: llamar a Claude y guardar la respuesta. Las herramientas del panel se ejecutan aquí. Las del editor y el creador las ejecuta una
  pestaña: el encargo queda «esperando» hasta que una la toma (/tomar, con plazo) y entrega los resultados. Si esa pestaña desaparece, al
  vencer el plazo esas herramientas se dan por interrumpidas (nunca se ejecutan dos veces) y el encargo sigue.
- Topes por encargo: pasos (llamadas a Claude) y gasto estimado con el uso que devuelve la API. Botón Detener: corta la llamada en curso
  (lo no guardado se pierde, lo guardado queda) o espera a que acabe la herramienta que se está ejecutando.
- Se recupera solo: reintenta si la API está saturada o falla la red, y si la API rechaza un bloque thinking reintenta sin ellos
  (asistente._llamar_claude). La persona ve un mensaje claro, nunca el texto crudo de la API.
- Avisos entre procesos con LISTEN/NOTIFY de PostgreSQL (canal «asistente»); si se pierde un aviso, todo se repasa igual cada pocos segundos.
"""
import asyncio
import datetime
import json
import logging
import os
import socket
import time
import uuid

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from .. import config, db
from ..seguridad import exigir_rol, parsear_uuid, usuario_actual
from . import adjuntos as RADJ
from . import asistente as AS
from . import sesiones_asistente as SES
from .. import juegos as JU

log = logging.getLogger("uvicorn.error")
router = APIRouter(tags=["asistente"])

YO = "%s-%d-%s" % (socket.gethostname(), os.getpid(), uuid.uuid4().hex[:6])
CANAL = "asistente"
ACTIVOS = ("en_cola", "trabajando", "esperando")
MAX_A_LA_VEZ = 8           # encargos que lleva a la vez cada proceso
REPASO = 2.0               # s entre repasos de la cola aunque no llegue ningún aviso
VIDA_FLUJO = 600           # s que dura una conexión de eventos (el navegador se reconecta solo)
REINTENTOS = (3, 10, 30)   # s de espera entre reintentos si la API está saturada o no responde
INTERRUMPIDA = "Se interrumpió antes de terminar. Comprueba cómo quedó antes de repetirlo."
DETENIDA = "El usuario detuvo el encargo antes de esta herramienta."
ACTUALIZADO = HTTPException(409, {"error": "El asistente se actualizó: recarga la página.", "code": "actualizado"})


def _error(status: int, texto: str, code: str, **mas) -> HTTPException:
    return HTTPException(status, {"error": texto, "code": code, **mas})


# ───────────── avisos entre procesos ─────────────
_esperas: dict[str, set] = {}          # sesión → eventos de las conexiones que la miran (en este proceso)
_despertar = asyncio.Event()
_corriendo: dict[str, asyncio.Task] = {}
_fase: dict[str, str] = {}             # encargo → "pensando" mientras espera a Claude (solo entonces Detener corta en seco)
_cortar: dict[str, str] = {}           # encargo → por qué se canceló su tarea (detener | candado)
_fondo: list = []


def _al_aviso(_con, _pid, _canal, carga: str) -> None:
    tipo, _, valor = carga.partition(":")
    if tipo == "s":
        for ev in list(_esperas.get(valor, ())):
            ev.set()
    elif tipo == "t":
        _despertar.set()
    elif tipo == "d":
        t = _corriendo.get(valor)
        if t and _fase.get(valor) == "pensando":
            _cortar[valor] = "detener"
            t.cancel()


async def _avisar(con, sid=None, trabajo=False, detener=None) -> None:
    """Dentro de una transacción, el aviso sale al confirmarla."""
    for carga in ([f"s:{sid}"] if sid else []) + (["t:"] if trabajo else []) + ([f"d:{detener}"] if detener else []):
        await con.execute("SELECT pg_notify($1, $2)", CANAL, carga)


async def _escuchar() -> None:
    while True:
        con = None
        try:
            con = await asyncpg.connect(config.DATABASE_URL)
            await con.add_listener(CANAL, _al_aviso)
            while not con.is_closed():
                await asyncio.sleep(5)
                await con.execute("SELECT 1")
        except asyncio.CancelledError:
            raise
        except Exception as e:     # se cayó la base o la conexión: se reintenta; mientras, los repasos periódicos cubren
            log.warning("encargos: sin avisos de la base (%s); reintento", e)
            await asyncio.sleep(3)
        finally:
            if con and not con.is_closed():
                await con.close()


def arrancar() -> None:
    """Desde el arranque de la app (main.vida): un trabajador y una escucha por proceso."""
    if not config.ASISTENTE_ACTIVO:
        return
    log.info("encargos: trabajador %s", YO)
    _fondo.extend([asyncio.create_task(_escuchar()), asyncio.create_task(_bucle())])


async def parar() -> None:
    for t in _fondo + list(_corriendo.values()):
        t.cancel()
    await asyncio.gather(*_fondo, *_corriendo.values(), return_exceptions=True)
    _fondo.clear()


# ───────────── ficha y estado ─────────────
def ficha(e) -> dict | None:
    if not e:
        return None
    return {"id": str(e["id"]), "sesion": str(e["sesion_id"]), "estado": e["estado"], "actividad": e["actividad"], "motivo": e["motivo"],
            "error": e["error"], "pasos": e["pasos"], "tope_pasos": e["tope_pasos"], "gasto": round(float(e["gasto"]), 4),
            "tope_gasto": round(float(e["tope_gasto"]), 4), "detener": e["detener"], "revisar": e["revisar"] is not None,
            "tomado": e["editor"] is not None, "creado": _iso(e["creado"]), "actualizado": _iso(e["actualizado"])}


def _iso(t) -> str:
    """Siempre con milisegundos y en UTC: el navegador lo lee y compara dos fechas como texto (cuál es más nueva)."""
    return t.astimezone(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + "%03dZ" % (t.microsecond // 1000)


async def ultimo(con, sid):
    return await con.fetchrow("SELECT * FROM asistente_encargos WHERE sesion_id = $1 ORDER BY creado DESC LIMIT 1", sid)


async def _cambiar(eid, sid, mio: bool = True, **campos) -> bool:
    """Cambia el encargo (solo si sigue siendo de este trabajador, con mio) y avisa a quien mira la sesión."""
    sets = ", ".join(f"{k} = ${i + 2}" for i, k in enumerate(campos))
    sql = f"UPDATE asistente_encargos SET {sets}{', ' if sets else ''}actualizado = now() WHERE id = $1"
    args = [eid, *campos.values()]
    if mio:
        sql += f" AND candado = ${len(args) + 1} AND estado = 'trabajando'"
        args.append(YO)
    async with db.pool.acquire() as con, con.transaction():
        ok = await con.fetchval(sql + " RETURNING 1", *args)
        if ok:
            await _avisar(con, sid)
    return bool(ok)


async def _cerrar(eid, sid, estado: str, motivo: str = "", error: str = "", mio: bool = True, **mas) -> bool:
    campos = dict(estado=estado, motivo=motivo, error=error[:1000], actividad="", candado=None, candado_hasta=None, editor=None, editor_hasta=None,
                  terminado=None if estado in ACTIVOS else _ahora())
    return await _cambiar(eid, sid, mio, **{**campos, **mas})


def _ahora():
    return datetime.datetime.now(datetime.timezone.utc)


def _costo(modelo: str, uso: dict | None) -> float:
    e, s, lectura = config.PRECIOS_MODELO.get(modelo, config.PRECIOS_MODELO["claude-opus-5-5"])
    u = uso or {}
    escrito = u.get("cache_creation_input_tokens") or 0
    return ((u.get("input_tokens") or 0) * e + escrito * e * 1.25 + (u.get("cache_read_input_tokens") or 0) * lectura
            + (u.get("output_tokens") or 0) * s) / 1_000_000


def _motivo_texto(motivo: str, e) -> str:
    if motivo == "tope_pasos":
        return f"El asistente llegó al tope de {e['tope_pasos']} pasos en este encargo y se detuvo. Escríbele «sigue» para que continúe."
    if motivo == "tope_gasto":
        return f"El asistente llegó al tope de gasto de este encargo (unos {float(e['tope_gasto']):.2f} US$) y se detuvo. Escríbele «sigue» para que continúe."
    return ""


# ───────────── el trabajador ─────────────
async def _bucle() -> None:
    while True:
        _despertar.clear()
        try:
            await _vencidos()
            while len(_corriendo) < MAX_A_LA_VEZ:
                e = await _tomar_encargo()
                if not e:
                    break
                clave = str(e["id"])
                t = asyncio.create_task(_procesar(e))
                _corriendo[clave] = t
                t.add_done_callback(lambda _t, k=clave: (_corriendo.pop(k, None), _fase.pop(k, None), _cortar.pop(k, None)))
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("encargos: fallo al repasar la cola")
        try:
            await asyncio.wait_for(_despertar.wait(), REPASO)
        except asyncio.TimeoutError:
            pass


async def _tomar_encargo():
    async with db.pool.acquire() as con:
        return await con.fetchrow(
            "UPDATE asistente_encargos SET estado = 'trabajando', candado = $1, candado_hasta = now() + make_interval(secs => $2), actualizado = now() "
            "WHERE id = (SELECT id FROM asistente_encargos WHERE estado = 'en_cola' OR (estado = 'trabajando' AND candado_hasta < now()) "
            "ORDER BY creado FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *", YO, float(config.ASISTENTE_CANDADO))


async def _vencidos() -> None:
    """Una pestaña tomó herramientas del navegador y dejó de responder: se dan por interrumpidas y el encargo sigue."""
    async with db.pool.acquire() as con, con.transaction():
        for f in await con.fetch("UPDATE asistente_encargos SET estado = 'en_cola', motivo = 'navegador_perdido', editor = NULL, editor_hasta = NULL, "
                                 "actualizado = now() WHERE estado = 'esperando' AND editor IS NOT NULL AND editor_hasta < now() RETURNING sesion_id"):
            await _avisar(con, f["sesion_id"], trabajo=True)


async def _latir(eid, tarea: asyncio.Task) -> None:
    while True:
        await asyncio.sleep(max(1.0, config.ASISTENTE_CANDADO / 4))
        async with db.pool.acquire() as con:
            ok = await con.fetchval("UPDATE asistente_encargos SET candado_hasta = now() + make_interval(secs => $3) "
                                    "WHERE id = $1 AND candado = $2 AND estado = 'trabajando' RETURNING 1", eid, YO, float(config.ASISTENTE_CANDADO))
        if not ok:      # otro proceso lo retomó (este se quedó colgado): que deje de trabajar sin escribir nada
            _cortar[str(eid)] = "candado"
            tarea.cancel()
            return


async def _procesar(e) -> None:
    eid, sid, clave = e["id"], e["sesion_id"], str(e["id"])
    latido = asyncio.create_task(_latir(eid, asyncio.current_task()))
    try:
        await _pasos(eid, sid)
    except asyncio.CancelledError:
        if _cortar.get(clave) == "detener":
            await _cerrar(eid, sid, "detenido", "detenido")
        elif _cortar.get(clave) != "candado":
            raise
    except HTTPException as x:
        d = x.detail if isinstance(x.detail, dict) else {"error": str(x.detail)}
        await _cerrar(eid, sid, "error", d.get("code", "error"), d.get("error", "Falló el asistente."))
    except Exception:
        log.exception("encargos: fallo en el encargo %s", eid)
        await _cerrar(eid, sid, "error", "interno", "Algo falló en el servidor. Pulsa Reintentar o escríbele para seguir.")
    finally:
        latido.cancel()


async def _llamar(eid, sid, sistema: str, herramientas: list, mensajes: list, modelo: str) -> dict:
    """Llama a Claude; si la API está saturada o no responde, espera y reintenta (sin mostrar errores crudos)."""
    for i in range(len(REINTENTOS) + 1):
        try:
            return await AS._llamar_claude(sistema, herramientas, mensajes, modelo)
        except HTTPException as x:
            if x.status_code not in (429, 502) or i == len(REINTENTOS):
                raise
            log.warning("encargos: la API falló (%s); reintento %d", x.status_code, i + 1)
            await _cambiar(eid, sid, actividad=f"reintentando:{i + 1}")
            await asyncio.sleep(REINTENTOS[i])
            await _cambiar(eid, sid, actividad="pensando")
    raise AssertionError("inalcanzable")


async def _anadir(eid, sid, n: int, mensajes: list, **campos) -> bool:
    """Guarda mensajes solo si el encargo sigue siendo de este trabajador (si otro lo retomó, no se pisa nada)."""
    async with db.pool.acquire() as con, con.transaction():
        sets = "".join(f", {k} = ${i + 3}" for i, k in enumerate(campos))
        ok = await con.fetchval(f"UPDATE asistente_encargos SET actualizado = now(){sets} WHERE id = $1 AND candado = $2 AND estado = 'trabajando' RETURNING 1",
                                eid, YO, *campos.values())
        if not ok:
            return False
        await SES.anadir(con, sid, n, mensajes)
        await _avisar(con, sid)
    return True


async def _pasos(eid, sid) -> None:
    seguir = False      # pause_turn: la API pide que se le vuelva a llamar con lo que lleva
    while True:
        async with db.pool.acquire() as con:
            e = await con.fetchrow("SELECT * FROM asistente_encargos WHERE id = $1", eid)
            if not e or e["candado"] != YO or e["estado"] != "trabajando":
                return
            f = await con.fetchrow("SELECT s.*, u.nombre AS usuario_nombre FROM asistente_sesiones s JOIN usuarios u ON u.id = s.usuario_id WHERE s.id = $1", sid)
            mensajes = await SES.mensajes_de(con, sid)
        if e["detener"]:
            await _cerrar(eid, sid, "detenido", "detenido")
            return
        origen, n = f["origen"], len(mensajes)
        pendientes = AS._sin_responder(mensajes)
        if pendientes:
            usos = [b for b in mensajes[-1]["content"] if b.get("type") == "tool_use"]
            if any(b.get("name") == PROPONER for b in usos):
                if len(usos) == 1:      # se muestra en el chat y el turno termina: la elección llega como su resultado (_crear)
                    await _terminar(eid, sid, f, mensajes)
                    return
                await _anadir(eid, sid, n, [{"role": "user", "content": [{"type": "tool_result", "tool_use_id": b["id"], "is_error": True, "content": SOLA}
                                                                          for b in usos]}])
                continue
            if origen == "panel":
                if not await _herramientas_panel(eid, sid, str(f["usuario_id"]), usos, n):
                    return
                continue
            if e["motivo"] == "navegador_perdido":
                await _anadir(eid, sid, n, [{"role": "user", "content": [{"type": "tool_result", "tool_use_id": b["id"], "is_error": True, "content": INTERRUMPIDA}
                                                                          for b in usos]}], motivo="")
                continue
            # las herramientas del editor o del creador las ejecuta una pestaña: el encargo espera (sin candado) a que alguna las tome
            await _cerrar(eid, sid, "esperando", actividad="esperando:" + ",".join(b.get("name", "") for b in usos)[:300])
            return
        if mensajes and mensajes[-1]["role"] == "assistant" and not seguir:
            await _terminar(eid, sid, f, mensajes)
            return
        if e["pasos"] >= e["tope_pasos"] or float(e["gasto"]) >= float(e["tope_gasto"]):
            motivo = "tope_pasos" if e["pasos"] >= e["tope_pasos"] else "tope_gasto"
            await _cerrar(eid, sid, "detenido", motivo, _motivo_texto(motivo, e))
            return
        await AS.comprobar_ia(f["usuario_id"])  # permiso y límites de la persona: 403/429 con mensaje claro → el encargo queda en error con ese texto
        await _cambiar(eid, sid, actividad="pensando")
        sistema = f["sistema"] or AS.sistema_para(origen, f["usuario_nombre"], f["creado"])
        _fase[str(eid)] = "pensando"
        try:
            r = await _llamar(eid, sid, sistema, await AS.herramientas_de(origen), AS.unir_turnos(await RADJ.para_api(mensajes, f["usuario_id"])), e["modelo"])
        finally:
            _fase.pop(str(eid), None)
        guardar = [{"role": "assistant", "content": r["content"]}] if r["content"] else []    # la API no acepta mensajes vacíos
        primero = next((m["content"] for m in mensajes if m["role"] == "user" and SES.textos(m["content"])), "")
        titulo = f["titulo"] or SES.titulo_de(primero)
        async with db.pool.acquire() as con, con.transaction():
            gasto = _costo(e["modelo"], r.get("usage"))
            ok = await con.fetchval("UPDATE asistente_encargos SET pasos = pasos + 1, gasto = gasto + $3, actualizado = now() "
                                    "WHERE id = $1 AND candado = $2 AND estado = 'trabajando' RETURNING 1", eid, YO, gasto)
            if not ok:
                return
            await AS.registrar_uso(f["usuario_id"], origen, e["modelo"], r.get("usage"), gasto, con)
            if guardar:
                await SES.anadir(con, sid, n, guardar)
            await con.execute("UPDATE asistente_sesiones SET sistema = $2, titulo = CASE WHEN titulo = '' THEN $3 ELSE titulo END, "
                              "titulo_buscar = CASE WHEN titulo = '' THEN $4 ELSE titulo_buscar END WHERE id = $1",
                              sid, sistema, titulo, SES.normalizar(titulo))
            await _avisar(con, sid)
        parada = r.get("stop_reason")
        seguir = parada == "pause_turn"
        if parada == "refusal":
            await _cerrar(eid, sid, "terminado", "rechazo", "Claude no puede ayudar con esa petición.")
            return
        if parada == "max_tokens":
            await _cerrar(eid, sid, "terminado", "largo", "La respuesta se cortó por larga. Pídele que siga.")
            return
        if not guardar:
            await _cerrar(eid, sid, "terminado")
            return


async def _herramientas_panel(eid, sid, uid: str, usos: list, n: int) -> bool:
    """Ejecuta aquí las herramientas del panel. Detener espera a que acabe la que está en marcha (no se corta a medias)."""
    resultados = []
    for b in usos:
        async with db.pool.acquire() as con:
            detener = await con.fetchval("SELECT detener FROM asistente_encargos WHERE id = $1", eid)
        if detener:
            resultados.append({"type": "tool_result", "tool_use_id": b["id"], "is_error": True, "content": DETENIDA})
            continue
        await _cambiar(eid, sid, actividad="herramienta:" + str(b.get("name", ""))[:60])
        texto, error = await AS.ejecutar_herramienta(uid, b.get("name", ""), b.get("input") or {})
        resultados.append({"type": "tool_result", "tool_use_id": b["id"], "content": texto, **({"is_error": True} if error else {})})
    return await _anadir(eid, sid, n, [{"role": "user", "content": resultados}])


def _creados(mensajes: list) -> list[str]:
    """Ids de lo que colocó o construyó el asistente desde el último texto del usuario (para la revisión final del editor)."""
    ini = max((i for i, m in enumerate(mensajes) if m["role"] == "user" and SES.textos(m["content"])), default=0)
    usos, ids = {}, []
    for m in mensajes[ini:]:
        for b in m["content"] if isinstance(m["content"], list) else []:
            if b.get("type") == "tool_use":
                usos[b["id"]] = b.get("name")
            elif b.get("type") == "tool_result" and not b.get("is_error") and usos.get(b.get("tool_use_id")) in ("colocar_objetos", "construir"):
                try:
                    ids += [str(i) for i in json.loads(b.get("content") or "{}").get("ids") or []]
                except (ValueError, AttributeError):
                    pass
    return ids[:2000]


async def _terminar(eid, sid, f, mensajes: list) -> None:
    if f["origen"] == "panel":
        try:
            async with db.pool.acquire() as con:
                usuario = await con.fetchrow("SELECT * FROM usuarios WHERE id = $1", f["usuario_id"])
            await _cambiar(eid, sid, actividad="revisando")
            revision = await AS._revisar_encargo(dict(usuario), mensajes)
            if revision:
                await SES.guardar_revision(sid, len(mensajes), revision)
        except Exception:      # la respuesta ya está guardada: que falle el revisor no la estropea
            log.exception("revisor automático")
        await _cerrar(eid, sid, "terminado")
        return
    ids = _creados(mensajes) if f["origen"] == "editor" else []
    await _cerrar(eid, sid, "terminado", revisar=json.dumps(ids) if ids else None)


# ───────────── crear un encargo ─────────────
PROPONER = "proponer_mejoras"
SOLA = ("proponer_mejoras va sola, al final de la respuesta, sin otras herramientas en el mismo mensaje. No se hizo nada de este mensaje: "
        "vuelve a pedir las otras herramientas y después propón.")


def texto_eleccion(entrada: dict, eleccion, escribio: bool, origen: str) -> str:
    """Resultado de proponer_mejoras: lo que eligió la persona (o que escribió otra cosa). Termina en [elegidas: …] para que el chat lo pinte."""
    ms = entrada.get("mejoras") if isinstance(entrada.get("mejoras"), list) else []
    if entrada.get("tipo") == "siguientes":
        return "La persona vio las ideas para seguir" + (" y escribió un mensaje nuevo." if escribio else ".")
    el = []
    if isinstance(eleccion, dict) and isinstance(eleccion.get("elegidas"), list):
        el = sorted({i for i in eleccion["elegidas"] if isinstance(i, int) and not isinstance(i, bool) and 0 <= i < len(ms)})
    if not el:
        return ("La persona no eligió ninguna mejora." if isinstance(eleccion, dict) else "La persona no eligió de la lista: respondió con un mensaje.") + " [elegidas: ]"
    lista = "; ".join("%d) %s%s" % (i + 1, str(ms[i].get("titulo", ""))[:200], (" — " + str(ms[i].get("como"))[:400]) if ms[i].get("como") else "") for i in el)
    t = "La persona eligió aplicar estas mejoras, en este orden: " + lista + ". Aplica solo esas, ni más ni menos. "
    t += ("Antes de cambiar el mapa ya se guardó una versión «Antes de las mejoras»: se puede volver a ella. " if origen == "panel" and entrada.get("proyecto")
          else "Todo lo que hagas en este encargo se puede deshacer de una vez. " if origen == "editor" else "El modelo guarda su historial: se puede volver atrás. ")
    return t + "Al terminar, di en una línea qué hiciste en cada una. [elegidas: %s]" % ", ".join(str(i + 1) for i in el)


async def _version_antes_de_mejoras(sid, uid) -> None:
    """Mejoras de un mapa elegidas en el panel: guarda una versión antes de que el encargo empiece a tocarlo, para poder volver."""
    try:
        async with db.pool.acquire() as con:
            await SES.ficha(con, sid, uid)
            mensajes = await SES.mensajes_de(con, sid)
        if not AS._sin_responder(mensajes):
            return
        prop = next((b.get("input") or {} for b in mensajes[-1]["content"] if isinstance(b, dict) and b.get("name") == PROPONER), {})
        if prop.get("tipo") != "mejoras" or not prop.get("proyecto"):
            return
        from .. import mcp_servidor
        marca = mcp_servidor.usuario_sesion.set(str(uid))
        try:
            await mcp_servidor.guardar_version(str(prop["proyecto"]), "Antes de las mejoras")
        finally:
            mcp_servidor.usuario_sesion.reset(marca)
    except HTTPException:
        raise
    except Exception:      # sin versión se sigue: el texto del resultado no promete una que no existe
        log.exception("versión antes de las mejoras")


async def _crear(request: Request, usuario, origen: str, pid=None):
    if not config.ASISTENTE_ACTIVO:
        raise _error(503, "El asistente no está configurado en este servidor (falta ANTHROPIC_API_KEY).", "unavailable")
    cuerpo = await AS._cuerpo(request)
    if not isinstance(cuerpo, dict) or cuerpo.get("version") != 2 or "sesion" not in cuerpo:
        raise ACTUALIZADO      # una pestaña abierta antes del despliegue
    bloques = AS._mensaje_nuevo(cuerpo.get("mensaje"))
    sid, uid = parsear_uuid(cuerpo["sesion"]), usuario["id"]
    if cuerpo.get("adjuntos"):      # imágenes, PDF y modelos ya subidos (rutas/adjuntos.py): en la conversación queda su referencia
        bloques = await RADJ.referencias(cuerpo["adjuntos"], uid) + (bloques or [])
    clave = str(cuerpo.get("clave") or "")[:64]
    if origen == "panel" and isinstance(cuerpo.get("eleccion"), dict) and cuerpo["eleccion"].get("elegidas"):
        await _version_antes_de_mejoras(sid, uid)
    topes = {}
    for k, maximo in (("tope_pasos", config.ASISTENTE_TOPE_PASOS), ("tope_gasto", config.ASISTENTE_TOPE_GASTO)):
        v = cuerpo.get(k)
        topes[k] = min(maximo, v) if isinstance(v, (int, float)) and not isinstance(v, bool) and v > 0 else maximo
    try:
        async with db.pool.acquire() as con, con.transaction():
            f = await SES.ficha(con, sid, uid)
            if f["origen"] != origen or (pid and f["proyecto_id"] != pid):
                raise _error(409, "Esta conversación es de otro sitio: ábrela desde allí.", "failed_precondition")
            await con.execute("SELECT 1 FROM asistente_sesiones WHERE id = $1 FOR UPDATE", sid)    # una creación a la vez por conversación
            if clave:
                igual = await con.fetchrow("SELECT * FROM asistente_encargos WHERE sesion_id = $1 AND clave = $2", sid, clave)
                if igual:      # el navegador o la red repitieron el envío
                    n = await con.fetchval("SELECT count(*) FROM asistente_mensajes WHERE sesion_id = $1", sid)
                    return {"encargo": ficha(igual), "n": n, "repetida": True}
            activo = await con.fetchrow("SELECT * FROM asistente_encargos WHERE sesion_id = $1 AND estado = ANY($2::text[])", sid, list(ACTIVOS))
            if activo and activo["estado"] == "esperando" and bloques:
                # esperaba al editor y la persona escribe otra cosa: lo pendiente queda como interrumpido y empieza lo nuevo
                await con.execute("UPDATE asistente_encargos SET estado = 'detenido', motivo = 'nuevo_mensaje', editor = NULL, terminado = now(), "
                                  "actualizado = now() WHERE id = $1", activo["id"])
            elif activo:
                raise _error(409, "El asistente está trabajando en esta conversación. Espera a que termine o pulsa Detener.", "ocupada", encargo=ficha(activo))
            mensajes = await SES.mensajes_de(con, sid)
            guardado = await con.fetchrow("SELECT sistema, contexto, revisiones FROM asistente_sesiones WHERE id = $1", sid)
            if cuerpo.get("desde") != len(mensajes):
                raise _error(409, "La conversación siguió en otra pestaña o dispositivo. Ya está al día: vuelve a enviar tu mensaje.", "desactualizada")
            if len(mensajes) >= AS.MAX_MENSAJES or sum(len(json.dumps(m["content"])) for m in mensajes) > AS.MAX_CUERPO:
                raise _error(413, "La conversación es demasiado larga: empieza una nueva.", "resource_exhausted")
            pendientes, contexto = AS._sin_responder(mensajes), guardado["contexto"]
            propuestas = {b["id"]: b.get("input") or {} for b in (mensajes[-1]["content"] if pendientes else [])
                          if isinstance(b, dict) and b.get("type") == "tool_use" and b.get("name") == PROPONER}
            eleccion = cuerpo.get("eleccion") if propuestas else None
            if bloques is None and eleccion is None and (not mensajes or (mensajes[-1]["role"] == "assistant" and not pendientes)):
                raise _error(400, "No hay nada que continuar.", "invalid_argument")
            nuevo = []
            if bloques or eleccion is not None:
                nuevo = [{"type": "tool_result", "tool_use_id": i, "content": texto_eleccion(propuestas[i], eleccion, bool(bloques), origen)} if i in propuestas
                         else {"type": "tool_result", "tool_use_id": i, "is_error": True, "content": INTERRUMPIDA} for i in pendientes]
                # de qué trata (panel) y el juego o la carpeta (los tres chats): solo cuando cambia, así el historial solo crece
                bloque = await JU.bloque_contexto(con, await JU.carpeta_de_sesion(con, f, uid), uid, f["proyecto_id"], usuario)
                ahora = "\n\n".join(x for x in (AS._contexto(f) if origen == "panel" else "", bloque) if x)
                if ahora != contexto:
                    contexto = ahora
                    nuevo.append({"type": "text", "text": SES.INICIO_CONTEXTO + (contexto or "Esta conversación ya no es sobre nada en concreto.") + "</contexto>"})
                if f["carpeta_id"] and f["carpeta_nombre"]:      # archivos de la carpeta que esta conversación aún no vio (una sola vez)
                    refs = await JU.archivos_nuevos(con, f["carpeta_id"], f["carpeta_vistos"])
                    if refs:
                        nuevo += refs
                        await con.execute("UPDATE asistente_sesiones SET carpeta_vistos = carpeta_vistos || $2::uuid[] WHERE id = $1",
                                          sid, [parsear_uuid(r["id"]) for r in refs])
                aviso = (json.loads(guardado["revisiones"]) or {}).get(str(len(mensajes)))
                if aviso:
                    nuevo.append({"type": "text", "text": SES.INICIO_CONTEXTO + "Al terminar tu respuesta anterior, el revisor automático dijo: " + aviso + "</contexto>"})
                nuevo += bloques or []
                await SES.anadir(con, sid, len(mensajes), [{"role": "user", "content": nuevo}])
                await con.execute("UPDATE asistente_sesiones SET contexto = $2 WHERE id = $1", sid, contexto)
            e = await con.fetchrow("INSERT INTO asistente_encargos (sesion_id, usuario_id, clave, modelo, tope_pasos, tope_gasto) "
                                   "VALUES ($1, $2, $3, $4, $5, $6) RETURNING *", sid, uid, clave, config.ASISTENTE_MODELO,
                                   int(topes["tope_pasos"]), topes["tope_gasto"])
            await _avisar(con, sid, trabajo=True)
            return {"encargo": ficha(e), "n": len(mensajes) + (1 if nuevo else 0)}
    except asyncpg.UniqueViolationError:    # otro proceso creó a la vez el encargo o guardó el mensaje
        raise _error(409, "La conversación siguió en otra pestaña o dispositivo. Ya está al día: vuelve a enviar tu mensaje.", "desactualizada")


@router.post("/api/proyectos/{pid}/asistente", status_code=202)
async def encargo_editor(pid: str, request: Request, usuario=Depends(usuario_actual)):
    await exigir_rol(pid, usuario, escritura=True)
    return await _crear(request, usuario, "editor", parsear_uuid(pid))


@router.post("/api/asistente", status_code=202)
async def encargo_panel(request: Request, usuario=Depends(usuario_actual)):
    return await _crear(request, usuario, "panel")


@router.post("/api/asistente/creador", status_code=202)
async def encargo_creador(request: Request, usuario=Depends(usuario_actual)):
    return await _crear(request, usuario, "creador")


# ───────────── ver el avance (eventos con reconexión) ─────────────
def _evento(tipo: str, datos, ident=None) -> str:
    return (f"id: {ident}\n" if ident is not None else "") + f"event: {tipo}\ndata: {json.dumps(datos, ensure_ascii=False, default=str)}\n\n"


@router.get("/api/asistente/sesiones/{sid}/vivo")
async def vivo(sid: str, request: Request, desde: int = 0, usuario=Depends(usuario_actual)):
    """Manda los mensajes nuevos desde «desde», el estado del encargo y lo que dijo el revisor, a medida que cambian. El id de cada
    mensaje es cuántos hay: al reconectarse, el navegador manda Last-Event-ID y sigue justo donde se quedó."""
    async with db.pool.acquire() as con:
        f = await SES.ficha(con, parsear_uuid(sid), usuario["id"])
    sesion = f["id"]
    try:
        desde = max(0, int(request.headers.get("last-event-id") or desde))
    except ValueError:
        pass

    async def flujo():
        ev = asyncio.Event()
        _esperas.setdefault(str(sesion), set()).add(ev)
        n, visto_e, visto_r, fin = desde, None, None, time.monotonic() + VIDA_FLUJO
        try:
            yield "retry: 2000\n\n"
            while time.monotonic() < fin and not await request.is_disconnected():
                ev.clear()
                async with db.pool.acquire() as con:
                    filas = await con.fetch("SELECT n, rol, contenido FROM asistente_mensajes WHERE sesion_id = $1 AND n >= $2 ORDER BY n", sesion, n)
                    e = await ultimo(con, sesion)
                    rev = await con.fetchval("SELECT revisiones FROM asistente_sesiones WHERE id = $1", sesion)
                for r in filas:
                    yield _evento("mensaje", {"n": r["n"], "role": r["rol"], "content": json.loads(r["contenido"])}, r["n"] + 1)
                    n = r["n"] + 1
                fe = ficha(e)
                if fe != visto_e:
                    visto_e = fe
                    yield _evento("encargo", fe)
                if rev != visto_r:
                    visto_r = rev
                    yield _evento("revisiones", json.loads(rev or "{}"))
                try:
                    await asyncio.wait_for(ev.wait(), 15)
                except asyncio.TimeoutError:
                    yield ": latido\n\n"     # que Cloudflare y los proxies no corten la conexión
        finally:
            _esperas.get(str(sesion), set()).discard(ev)
            if not _esperas.get(str(sesion)):
                _esperas.pop(str(sesion), None)
    # Content-Encoding: identity → el GZipMiddleware no la comprime (comprimir guarda los eventos y llegarían todos al final)
    return StreamingResponse(flujo(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no", "Content-Encoding": "identity"})


@router.get("/api/asistente/encargos")
async def activos(proyecto: str | None = None, asset: str | None = None, usuario=Depends(usuario_actual)):
    """Encargos activos del usuario (o terminados con la revisión final pendiente), para retomarlos al abrir el editor o el creador."""
    sql = ("SELECT e.*, s.origen, s.proyecto_id, s.mapa, s.asset_id FROM asistente_encargos e JOIN asistente_sesiones s ON s.id = e.sesion_id "
           "WHERE e.usuario_id = $1 AND (e.estado = ANY($2::text[]) OR (e.revisar IS NOT NULL AND e.terminado > now() - interval '1 day'))")
    args: list = [usuario["id"], list(ACTIVOS)]
    for valor, col in ((proyecto, "s.proyecto_id"), (asset, "s.asset_id")):
        if valor:
            args.append(parsear_uuid(valor))
            sql += f" AND {col} = ${len(args)}"
    async with db.pool.acquire() as con:
        filas = await con.fetch(sql + " ORDER BY e.creado DESC LIMIT 20", *args)
    return {"encargos": [dict(ficha(e), origen=e["origen"], mapa=e["mapa"], proyecto=str(e["proyecto_id"]) if e["proyecto_id"] else None,
                              asset=str(e["asset_id"]) if e["asset_id"] else None) for e in filas]}


async def _mio(con, eid, uid):
    e = await con.fetchrow("SELECT * FROM asistente_encargos WHERE id = $1 AND usuario_id = $2", parsear_uuid(eid), uid) if parsear_uuid(eid) else None
    if not e:
        raise _error(404, "Ese encargo no existe.", "not_found")
    return e


@router.post("/api/asistente/encargos/{eid}/detener")
async def detener(eid: str, usuario=Depends(usuario_actual)):
    async with db.pool.acquire() as con, con.transaction():
        e = await _mio(con, eid, usuario["id"])
        if e["estado"] in ("en_cola", "esperando"):
            e = await con.fetchrow("UPDATE asistente_encargos SET estado = 'detenido', motivo = 'detenido', detener = true, editor = NULL, candado = NULL, "
                                   "actividad = '', terminado = now(), actualizado = now() WHERE id = $1 RETURNING *", e["id"])
        elif e["estado"] == "trabajando":
            e = await con.fetchrow("UPDATE asistente_encargos SET detener = true, actualizado = now() WHERE id = $1 RETURNING *", e["id"])
            await _avisar(con, detener=e["id"])
        await _avisar(con, e["sesion_id"])
    return {"encargo": ficha(e)}


class Pestana(BaseModel):
    pestana: str
    resultados: list[dict] | None = None


@router.post("/api/asistente/encargos/{eid}/tomar")
async def tomar(eid: str, d: Pestana, usuario=Depends(usuario_actual)):
    """La pestaña se queda con las herramientas que esperan al navegador (solo una). Repetirlo renueva el plazo."""
    pestana = d.pestana[:80]
    async with db.pool.acquire() as con, con.transaction():
        e = await _mio(con, eid, usuario["id"])
        e = await con.fetchrow("UPDATE asistente_encargos SET editor = $2, editor_hasta = now() + make_interval(secs => $3), actualizado = now() "
                               "WHERE id = $1 AND estado = 'esperando' AND (editor IS NULL OR editor = $2) RETURNING *",
                               e["id"], pestana, float(config.ASISTENTE_PLAZO_NAVEGADOR))
        if not e:
            return {"tomado": False}
        mensajes = await SES.mensajes_de(con, e["sesion_id"])
        await _avisar(con, e["sesion_id"])
    pendientes = AS._sin_responder(mensajes)
    usos = [b for b in mensajes[-1]["content"] if b.get("type") == "tool_use"] if pendientes else []
    return {"tomado": True, "n": len(mensajes), "herramientas": usos, "plazo": config.ASISTENTE_PLAZO_NAVEGADOR}


def _resultado(b) -> dict:
    if not (isinstance(b, dict) and b.get("type") == "tool_result" and isinstance(b.get("tool_use_id"), str) and isinstance(b.get("content"), str)):
        raise _error(400, "Resultado con formato no válido.", "invalid_argument")
    return {"type": "tool_result", "tool_use_id": b["tool_use_id"], "content": b["content"][:AS.MAX_RESULTADO], **({"is_error": True} if b.get("is_error") else {})}


@router.post("/api/asistente/encargos/{eid}/resultados")
async def resultados(eid: str, d: Pestana, usuario=Depends(usuario_actual)):
    """Lo que salió de las herramientas del navegador. Se guarda aunque el encargo se haya detenido mientras tanto (ya se ejecutaron)."""
    dados = {r["tool_use_id"]: r for r in map(_resultado, d.resultados or [])}
    try:
        async with db.pool.acquire() as con, con.transaction():
            e = await _mio(con, eid, usuario["id"])
            await con.execute("SELECT 1 FROM asistente_sesiones WHERE id = $1 FOR UPDATE", e["sesion_id"])
            e = await con.fetchrow("SELECT * FROM asistente_encargos WHERE id = $1", e["id"])
            mensajes = await SES.mensajes_de(con, e["sesion_id"])
            pendientes = AS._sin_responder(mensajes)
            if not pendientes:
                return {"ok": True, "repetida": True}
            de_otra = e["estado"] == "esperando" and e["editor"] != d.pestana[:80]
            if de_otra or set(dados) - set(pendientes) or e["estado"] not in ("esperando", "detenido"):
                raise _error(409, "Esas herramientas ya no son de esta pestaña.", "desactualizada")
            await SES.anadir(con, e["sesion_id"], len(mensajes), [{"role": "user", "content": [
                dados.get(i) or {"type": "tool_result", "tool_use_id": i, "is_error": True, "content": INTERRUMPIDA} for i in pendientes]}])
            if e["estado"] == "esperando":
                await con.execute("UPDATE asistente_encargos SET estado = 'en_cola', editor = NULL, editor_hasta = NULL, actividad = '', "
                                  "actualizado = now() WHERE id = $1", e["id"])
            await _avisar(con, e["sesion_id"], trabajo=True)
    except asyncpg.UniqueViolationError:
        raise _error(409, "La conversación siguió en otra pestaña o dispositivo.", "desactualizada")
    return {"ok": True}


@router.post("/api/asistente/encargos/{eid}/revisar")
async def revisar(eid: str, usuario=Depends(usuario_actual)):
    """Editor: la revisión final la hace una sola pestaña (la primera que la pide)."""
    async with db.pool.acquire() as con, con.transaction():
        e = await _mio(con, eid, usuario["id"])
        ids = await con.fetchval("SELECT revisar FROM asistente_encargos WHERE id = $1 FOR UPDATE", e["id"])
        if ids:
            await con.execute("UPDATE asistente_encargos SET revisar = NULL, actualizado = now() WHERE id = $1", e["id"])
            await _avisar(con, e["sesion_id"])
        n = await con.fetchval("SELECT count(*) FROM asistente_mensajes WHERE sesion_id = $1", e["sesion_id"])
    return {"ids": json.loads(ids) if ids else None, "n": n}

