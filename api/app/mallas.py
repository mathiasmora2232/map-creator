"""Mallas de las piezas de un modelo. Tiene su gemela en sitio/src/creador/mallas.ts: mismas fórmulas y el mismo orden de vértices
(api/pruebas/prueba_mallas.py compara las dos). Si cambias una, cambia la otra.

Cada forma devuelve (vértices, normales, triángulos) en tamaño 1, centrada en el origen; la pieza la escala con `tamano`. Lo que se mide
en metros (bisel, radio del tubo) se divide antes por el tamaño, así sale redondo aunque la pieza esté estirada.
"""
import math

FORMAS = ("caja", "cilindro", "cono", "esfera", "cupula", "prisma", "torno", "extrusion", "tubo", "loft", "malla")
DETALLES = ("basico", "medio", "alto")
SEG = {"basico": 12, "medio": 24, "alto": 40}               # lados de lo redondo
FILAS = {"basico": 8, "medio": 12, "alto": 20}              # de polo a polo en una esfera
BISEL = {"basico": 0, "medio": 1, "alto": 2}                # pasos de un borde redondeado
TRAMO = {"basico": 3, "medio": 6, "alto": 10}               # puntos por tramo en curvas
ANILLO = {"basico": 16, "medio": 28, "alto": 44}            # puntos por sección del loft
PLIEGUE = math.cos(math.radians(40))                        # por debajo de 40° entre caras, la arista se ve suave


def _norm(x, y, z):
    ln = math.sqrt(x * x + y * y + z * z) or 1.0
    return (x / ln, y / ln, z / ln)


def _caja(s, bisel, det):
    h = (s[0] / 2, s[1] / 2, s[2] / 2)
    pasos = BISEL[det]
    r = min(bisel, min(h) * 0.98)
    if r <= 1e-5 or pasos == 0:
        pasos, r = 0, 0.0
    corr = [math.tan(math.pi / 4 * k / pasos) * r for k in range(pasos, 0, -1)] if pasos else []
    v, n, t = [], [], []
    ejes = []
    for k in range(3):
        i = h[k] - r
        ejes.append([-i - c for c in corr] + [-i, i] + [i + c for c in reversed(corr)])
    for k, sg in ((0, 1), (0, -1), (1, 1), (1, -1), (2, 1), (2, -1)):
        a, b = (k + 1) % 3, (k + 2) % 3
        ua, ub = ejes[a], ejes[b]
        base = len(v)
        for x in ua:
            for y in ub:
                p = [0.0, 0.0, 0.0]
                p[k], p[a], p[b] = sg * h[k], x, y
                q = [max(-(h[j] - r), min(h[j] - r, p[j])) for j in range(3)]
                if r > 0:
                    d = _norm(p[0] - q[0], p[1] - q[1], p[2] - q[2])
                    v.append((q[0] + d[0] * r, q[1] + d[1] * r, q[2] + d[2] * r))
                    n.append(d)
                else:
                    v.append(tuple(p))
                    nn = [0.0, 0.0, 0.0]
                    nn[k] = float(sg)
                    n.append(tuple(nn))
        w = len(ub)
        for i in range(len(ua) - 1):
            for j in range(w - 1):
                A, B, C, D = base + i * w + j, base + (i + 1) * w + j, base + (i + 1) * w + j + 1, base + i * w + j + 1
                t += [(A, B, C), (A, C, D)] if sg > 0 else [(A, C, B), (A, D, C)]
    return _a_unidad(v, n, s) + (t,)


def _a_unidad(v, n, s):
    return ([(p[0] / s[0], p[1] / s[1], p[2] / s[2]) for p in v], [_norm(q[0] * s[0], q[1] * s[1], q[2] * s[2]) for q in n])


def _torno(perfil, seg):
    """Gira un perfil [(radio, y)] alrededor de Y. Cerrado (primero = último): un aro. Abierto: se tapa solo por los extremos."""
    P = [(float(a), float(b)) for a, b in perfil]
    cerrado = abs(P[0][0] - P[-1][0]) < 1e-6 and abs(P[0][1] - P[-1][1]) < 1e-6 and len(P) > 3
    area = sum(P[i][0] * P[(i + 1) % len(P)][1] - P[(i + 1) % len(P)][0] * P[i][1] for i in range(len(P)))
    if not cerrado:     # por el eje: (0, y último) → (0, y primero)
        Q = P + [(0.0, P[-1][1]), (0.0, P[0][1])]
        area = sum(Q[i][0] * Q[(i + 1) % len(Q)][1] - Q[(i + 1) % len(Q)][0] * Q[i][1] for i in range(len(Q)))
    if area < 0:
        P.reverse()
    if not cerrado:
        if P[0][0] > 1e-6:
            P.insert(0, (0.0, P[0][1]))
        if P[-1][0] > 1e-6:
            P.append((0.0, P[-1][1]))
    nt = []
    for i in range(len(P) - 1):
        dr, dy = P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]
        ln = math.hypot(dr, dy) or 1.0
        nt.append((dy / ln, -dr / ln))
    v, n, t = [], [], []
    m = len(nt)
    for i in range(m):
        if abs(P[i + 1][0] - P[i][0]) < 1e-9 and abs(P[i + 1][1] - P[i][1]) < 1e-9:
            continue
        ext = []
        for lado, otro in ((0, i - 1), (1, i + 1)):
            if cerrado:
                otro %= m
            nn = nt[i]
            if 0 <= otro < m and nt[i][0] * nt[otro][0] + nt[i][1] * nt[otro][1] > PLIEGUE:
                a, b = nt[i][0] + nt[otro][0], nt[i][1] + nt[otro][1]
                ln = math.hypot(a, b) or 1.0
                nn = (a / ln, b / ln)
            ext.append((P[i + lado], nn))
        base = len(v)
        for j in range(seg + 1):
            a = 2 * math.pi * j / seg
            c, s = math.cos(a), math.sin(a)
            for (r, y), nn in ext:
                v.append((r * c, y, r * s))
                n.append((nn[0] * c, nn[1], nn[0] * s))
        for j in range(seg):
            A, B = base + 2 * j, base + 2 * j + 2
            if ext[1][0][0] > 1e-6:
                t.append((A, A + 1, B + 1))
            if ext[0][0][0] > 1e-6:
                t.append((A, B + 1, B))
    return v, n, t


def _bisel_perfil(r0, r1, b, by, pasos):
    """Perfil de un cilindro o cono con los bordes redondeados (radio b en horizontal, by en vertical)."""
    if b <= 1e-6 or pasos == 0:
        return [(r0, -0.5), (r1, 0.5)]
    P = []
    for k in range(pasos * 2 + 1):
        a = math.pi / 2 * k / (pasos * 2)
        P.append((max(0.0, r0 - b + b * math.sin(a)), -0.5 + by - by * math.cos(a)))
    if r1 > b:
        for k in range(pasos * 2 + 1):
            a = math.pi / 2 * k / (pasos * 2)
            P.append((r1 - b + b * math.cos(a), 0.5 - by + by * math.sin(a)))
    else:
        P.append((r1, 0.5))
    return P


def _esfera(mitad, det, irregular, semilla):
    seg, an = SEG[det], FILAS[det]
    filas = an // 2 if mitad else an
    v, n, t = [], [], []
    for j in range(filas + 1):
        th = (math.pi / 2) * j / filas if mitad else math.pi * j / an
        for i in range(seg + 1):
            ph = 2 * math.pi * (i % seg) / seg
            x, y, z = math.sin(th) * math.cos(ph), math.cos(th), math.sin(th) * math.sin(ph)
            v.append((0.5 * x, y - 0.5, 0.5 * z) if mitad else (0.5 * x, 0.5 * y, 0.5 * z))
            n.append((x, y / 2, z) if mitad else (x, y, z))
    for j in range(filas):
        for i in range(seg):
            a, b = j * (seg + 1) + i, (j + 1) * (seg + 1) + i
            if j > 0:
                t.append((a, a + 1, b + 1))
            if mitad or j < filas - 1:
                t.append((a, b + 1, b))
    if irregular > 0:
        v = [_bulto(p, irregular, semilla, -0.5 if mitad else None) for p in v]
        n = _normales_suaves(v, t, n)
    else:
        n = [_norm(*q) for q in n]
    if mitad:
        ult = filas * (seg + 1)
        c0 = len(v)
        v.append((0.0, -0.5, 0.0))
        n.append((0.0, -1.0, 0.0))
        for i in range(seg):
            v.append(v[ult + i])
            n.append((0.0, -1.0, 0.0))
        for i in range(seg):
            t.append((c0, c0 + 1 + i, c0 + 1 + (i + 1) % seg))
    return v, n, t


def _bulto(p, k, sem, suelo):
    """Deforma un punto con ruido suave y repetible: rocas, copas de árbol, tela."""
    x, y, z = p
    s = sem * 1.7
    f = (math.sin(5.1 * x + 1.3 * s) * math.cos(4.3 * z - 0.7 * s) + math.sin(6.7 * y + 2.1 * s + 2.0 * x)
         + 0.6 * math.sin(11.3 * x + 9.1 * z + s) * math.cos(10.1 * y - s)) / 2.6
    e = 1 + k * f
    return (x * e, y if suelo is not None and y <= suelo + 1e-9 else (y * e if suelo is None else suelo + (y - suelo) * e), z * e)


def _normales_suaves(v, t, resp):
    """Normales promediadas entre vértices que coinciden (une la costura)."""
    ac: dict = {}
    def clave(p):
        return (math.floor(p[0] * 1e5 + 0.5), math.floor(p[1] * 1e5 + 0.5), math.floor(p[2] * 1e5 + 0.5))
    for a, b, c in t:
        A, B, C = v[a], v[b], v[c]
        u = (B[0] - A[0], B[1] - A[1], B[2] - A[2])
        w = (C[0] - A[0], C[1] - A[1], C[2] - A[2])
        nn = (u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0])
        for p in (A, B, C):
            q = ac.setdefault(clave(p), [0.0, 0.0, 0.0])
            q[0] += nn[0]
            q[1] += nn[1]
            q[2] += nn[2]
    out = []
    for i, p in enumerate(v):
        q = ac.get(clave(p))
        out.append(_norm(*q) if q and q[0] * q[0] + q[1] * q[1] + q[2] * q[2] > 1e-24 else _norm(*resp[i]))
    return out


def _prisma():
    A, B, C = (-0.5, -0.5), (0.5, -0.5), (0.0, 0.5)
    return _extrusion([A, B, C], (1, 1, 1), 0, "basico", duro=True)


def area2(P):
    return sum(P[i][0] * P[(i + 1) % len(P)][1] - P[(i + 1) % len(P)][0] * P[i][1] for i in range(len(P)))


def triangular(P):
    """Triángulos de un polígono sencillo (orejas), en sentido antihorario."""
    idx = list(range(len(P)))
    out = []

    def cruz(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    while len(idx) > 3:
        hecho = False
        for k in range(len(idx)):
            i, j, m = idx[k - 1], idx[k], idx[(k + 1) % len(idx)]
            a, b, c = P[i], P[j], P[m]
            if cruz(a, b, c) <= 1e-12:
                continue
            if any(cruz(a, b, P[q]) >= -1e-12 and cruz(b, c, P[q]) >= -1e-12 and cruz(c, a, P[q]) >= -1e-12
                   for q in idx if q not in (i, j, m)):
                continue
            out.append((i, j, m))
            idx.pop(k)
            hecho = True
            break
        if not hecho:       # puntos alineados o polígono raro: se quita uno y se sigue
            idx.pop(0)
    if len(idx) == 3:
        out.append((idx[0], idx[1], idx[2]))
    return out


def _extrusion(perfil, s, bisel, det, duro=False):
    """Polígono en XY (tamaño 1) con fondo en Z y, si se pide, borde biselado."""
    P = [(a * s[0], b * s[1]) for a, b in perfil]
    if area2(P) < 0:
        P.reverse()
    m = len(P)
    d = s[2] / 2
    b = 0.0 if BISEL[det] == 0 else min(bisel, d * 0.9, min(s[0], s[1]) * 0.12)
    na = []
    for i in range(m):
        x, y = P[(i + 1) % m][0] - P[i][0], P[(i + 1) % m][1] - P[i][1]
        ln = math.hypot(x, y) or 1.0
        na.append((y / ln, -x / ln))
    Q = []
    for i in range(m):
        a, c = na[i - 1], na[i]
        x, y = a[0] + c[0], a[1] + c[1]
        ln = math.hypot(x, y)
        if ln < 1e-6:
            Q.append(P[i])
            continue
        k = min(2.0, 2.0 / ln) * b / ln       # inglete, con tope en las puntas muy agudas
        Q.append((P[i][0] - x * k, P[i][1] - y * k))
    v, n, t = [], [], []
    anillos = [(P, -d + b), (P, d - b)]
    if b > 1e-6:
        anillos = [(Q, -d)] + anillos + [(Q, d)]
    for i in range(m):
        j = (i + 1) % m
        n0 = n1 = na[i]
        if not duro:
            for cual, o in ((0, (i - 1) % m), (1, j)):
                if na[i][0] * na[o][0] + na[i][1] * na[o][1] > PLIEGUE:
                    w = _norm(na[i][0] + na[o][0], na[i][1] + na[o][1], 0)
                    if cual:
                        n1 = (w[0], w[1])
                    else:
                        n0 = (w[0], w[1])
        for a in range(len(anillos) - 1):
            (A, za), (B, zb) = anillos[a], anillos[a + 1]
            nz = 0.0
            if b > 1e-6 and a == 0:
                nz = -1.0
            elif b > 1e-6 and a == len(anillos) - 2:
                nz = 1.0
            base = len(v)
            v += [A[i] + (za,), A[j] + (za,), B[j] + (zb,), B[i] + (zb,)]
            n += [_norm(n0[0], n0[1], nz), _norm(n1[0], n1[1], nz), _norm(n1[0], n1[1], nz), _norm(n0[0], n0[1], nz)]
            t += [(base, base + 1, base + 2), (base, base + 2, base + 3)]
    tapa = Q if b > 1e-6 else P
    tr = triangular(tapa)
    for z, sg in ((d, 1), (-d, -1)):
        base = len(v)
        v += [q + (z,) for q in tapa]
        n += [(0.0, 0.0, float(sg))] * m
        t += [(base + a, base + c, base + e) if sg > 0 else (base + a, base + e, base + c) for a, c, e in tr]
    return _a_unidad(v, n, s) + (t,)


def _curva(P, pasos, cerrado):
    """Catmull-Rom por los puntos dados."""
    if len(P) < 3 or pasos < 2:
        return list(P)
    out, m = [], len(P)
    for i in range(m if cerrado else m - 1):
        def en(k):
            return P[k % m] if cerrado else P[max(0, min(m - 1, k))]
        a, b, c, d = en(i - 1), en(i), en(i + 1), en(i + 2)
        for k in range(pasos):
            u = k / pasos
            out.append(tuple(0.5 * (2 * b[q] + (c[q] - a[q]) * u + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * u * u
                                    + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * u * u * u) for q in range(3)))
    if not cerrado:
        out.append(tuple(P[-1]))
    return out


def _tubo(camino, s, radio, det, recto):
    P = [(a[0] * s[0], a[1] * s[1], a[2] * s[2]) for a in camino]
    cerrado = len(P) > 3 and all(abs(P[0][k] - P[-1][k]) < 1e-6 for k in range(3))
    if cerrado:
        P = P[:-1]
    C = list(P) if recto else _curva(P, TRAMO[det], cerrado)
    m, seg = len(C), max(6, SEG[det] // 2)
    tang = []
    for i in range(m):
        a = C[(i - 1) % m] if cerrado else C[max(0, i - 1)]
        b = C[(i + 1) % m] if cerrado else C[min(m - 1, i + 1)]
        tang.append(_norm(b[0] - a[0], b[1] - a[1], b[2] - a[2]))
    T = tang[0]
    ref = (0.0, 1.0, 0.0) if abs(T[1]) < 0.9 else (1.0, 0.0, 0.0)
    dt = ref[0] * T[0] + ref[1] * T[1] + ref[2] * T[2]
    N = _norm(ref[0] - dt * T[0], ref[1] - dt * T[1], ref[2] - dt * T[2])
    v, n, t = [], [], []
    marcos = []
    for i in range(m):
        T = tang[i]
        dt = N[0] * T[0] + N[1] * T[1] + N[2] * T[2]
        N = _norm(N[0] - dt * T[0], N[1] - dt * T[1], N[2] - dt * T[2])
        B = (T[1] * N[2] - T[2] * N[1], T[2] * N[0] - T[0] * N[2], T[0] * N[1] - T[1] * N[0])
        marcos.append((N, B))
        for j in range(seg + 1):
            a = 2 * math.pi * (j % seg) / seg
            c, q = math.cos(a), math.sin(a)
            d = (N[0] * c + B[0] * q, N[1] * c + B[1] * q, N[2] * c + B[2] * q)
            v.append((C[i][0] + d[0] * radio, C[i][1] + d[1] * radio, C[i][2] + d[2] * radio))
            n.append(d)
    w = seg + 1
    for i in range(m if cerrado else m - 1):
        for j in range(seg):
            A, B = i * w + j, ((i + 1) % m) * w + j
            t += [(A, A + 1, B + 1), (A, B + 1, B)]
    if not cerrado:
        for i, sg in ((0, -1), (m - 1, 1)):
            base = len(v)
            T = tang[i]
            nn = (T[0] * sg, T[1] * sg, T[2] * sg)
            v.append(C[i])
            n.append(nn)
            for j in range(seg):
                v.append(v[i * w + j])
                n.append(nn)
            for j in range(seg):
                a, b = base + 1 + j, base + 1 + (j + 1) % seg
                t.append((base, a, b) if sg > 0 else (base, b, a))
    return _a_unidad(v, n, s) + (t,)


def _pchip(xs, ys, x):
    """Interpolación suave que no se pasa de los valores dados (Fritsch–Carlson)."""
    m = len(xs)
    if m == 1:
        return ys[0]
    h = [xs[i + 1] - xs[i] for i in range(m - 1)]
    d = [(ys[i + 1] - ys[i]) / h[i] for i in range(m - 1)]
    g = [d[0]]
    for i in range(1, m - 1):
        g.append(0.0 if d[i - 1] * d[i] <= 0 else 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]))
    g.append(d[-1])
    i = 0
    while i < m - 2 and x > xs[i + 1]:
        i += 1
    u = (x - xs[i]) / h[i]
    return (ys[i] * (1 + 2 * u) * (1 - u) ** 2 + g[i] * h[i] * u * (1 - u) ** 2
            + ys[i + 1] * u * u * (3 - 2 * u) + g[i + 1] * h[i] * u * u * (u - 1))


def _loft(secciones, det, recto):
    """Cuerpo que pasa por secciones a lo largo de Z: [z, ancho, y0, y1, estrecho, redondo] (0–1 del tamaño)."""
    S = [list(map(float, a)) for a in secciones]
    xs = [a[0] for a in S]
    z = []
    pasos = 1 if recto else TRAMO[det]
    for i in range(len(xs) - 1):
        z += [xs[i] + (xs[i + 1] - xs[i]) * k / pasos for k in range(pasos)]
    z.append(xs[-1])
    K = ANILLO[det]
    v, t = [], []
    for zz in z:
        if recto:
            a = S[xs.index(zz)] if zz in xs else S[-1]
        else:
            a = [zz] + [_pchip(xs, [q[k] for q in S], zz) for k in range(1, 6)]
        _, an, y0, y1, es, re_ = a
        e = 2 / (2 + (1 - re_) * 8)
        for j in range(K + 1):
            th = 2 * math.pi * (j % K) / K
            c, s = math.cos(th), math.sin(th)
            x = math.copysign(abs(c) ** e, c) if abs(c) > 1e-12 else 0.0
            y = math.copysign(abs(s) ** e, s) if abs(s) > 1e-12 else 0.0
            v.append((0.5 * an * x * (1 + (es - 1) * (y + 1) / 2), (y0 + y1) / 2 + (y1 - y0) / 2 * y - 0.5, zz - 0.5))
    w = K + 1
    for i in range(len(z) - 1):
        for j in range(K):
            A, B = i * w + j, (i + 1) * w + j
            t += [(A, A + 1, B + 1), (A, B + 1, B)]
    n = _normales_suaves(v, t, [(0.0, 0.0, 1.0)] * len(v))
    for i, sg in ((0, -1), (len(z) - 1, 1)):
        base = len(v)
        ani = v[i * w:i * w + K]
        v.append((0.0, sum(p[1] for p in ani) / K, z[i] - 0.5))
        v += ani
        n += [(0.0, 0.0, float(sg))] * (K + 1)
        for j in range(K):
            a, b = base + 1 + j, base + 1 + (j + 1) % K
            t.append((base, a, b) if sg > 0 else (base, b, a))
    return v, n, t


_CACHE: dict = {}


def unitaria(p: dict):
    f, det, s = p["forma"], p["detalle"], p["tamano"]
    en_metros = f == "tubo" or (p["bisel"] > 0 and f in ("caja", "cilindro", "cono", "extrusion"))
    k = (f, det, p["arriba"], p["bisel"], p["irregular"], p["semilla"], p["radio"], p["recto"], repr(p["perfil"] or p["camino"] or p["secciones"]),
         s if en_metros else None, repr((p.get("vertices"), p.get("poligonos"), p.get("simetria"))) if f == "malla" else None)
    m = _CACHE.get(k)
    if m is None:
        if len(_CACHE) > 400:
            _CACHE.clear()
        m = _CACHE[k] = _hacer(p)
    return m


def _hacer(p):
    f, det, s, b = p["forma"], p["detalle"], p["tamano"], p["bisel"]
    if f == "caja":
        return _caja(s if b > 0 else (1.0, 1.0, 1.0), b, det)
    if f in ("cilindro", "cono"):
        r1 = 0.0 if f == "cono" else 0.5 * p["arriba"]
        lim = min(0.45 * 0.5, (r1 or 0.5) * 0.9)
        bx, by = min(b / s[0], b / s[2], lim), min(b / s[1], 0.45)
        return _torno(_bisel_perfil(0.5, r1, min(bx, 0.22), by, BISEL[det]), SEG[det])
    if f in ("esfera", "cupula"):
        return _esfera(f == "cupula", det, p["irregular"], p["semilla"])
    if f == "prisma":
        return _prisma()
    if f == "torno":
        v, n, t = _torno([(0.5 * r, y - 0.5) for r, y in p["perfil"]], SEG[det])
        if p["irregular"] > 0:
            v = [_bulto(q, p["irregular"], p["semilla"], -0.5) for q in v]
            n = _normales_suaves(v, t, n)
        return v, n, t
    if f == "extrusion":
        return _extrusion([(x - 0.5, y - 0.5) for x, y in p["perfil"]], s if b > 0 else (1.0, 1.0, 1.0), b, det)
    if f == "tubo":
        return _tubo([(x - 0.5, y - 0.5, z - 0.5) for x, y, z in p["camino"]], s, p["radio"], det, p["recto"])
    if f == "malla":
        return malla(p["vertices"], p["poligonos"], p.get("simetria") or "")
    return _loft(p["secciones"], det, p["recto"])


def poligonos_espejo(V, F, simetria: str):
    """Malla editable con el modificador espejo: por cada eje de `simetria` (x, y, z, en ese orden) se añade la mitad reflejada en el
    plano 0 (vértices con índice desplazado y polígonos al revés). Los polígonos que están sobre el plano se quitan (quedarían dobles).
    Igual que poligonosEspejo en mallas.ts y en modelado.ts."""
    V, F = [tuple(q) for q in V], [list(f) for f in F]
    for k, eje in enumerate("xyz"):
        if eje not in simetria:
            continue
        F = [f for f in F if not all(abs(V[i][k]) < 1e-6 for i in f)]
        n = len(V)
        V = V + [tuple(-c if j == k else c for j, c in enumerate(q)) for q in V]
        F = F + [[i + n for i in reversed(f)] for f in F]
    return V, F


def malla(V, F, simetria: str = ""):
    """Forma «malla» (modelado del creador): vértices en el cubo unidad (−0,5…0,5) y polígonos como listas de índices, en sentido
    antihorario vistos desde fuera. Caras planas (cada polígono con sus vértices y la normal de Newell) y triangulación en abanico."""
    V, F = poligonos_espejo(V, F, simetria)
    v, n, t = [], [], []
    for f in F:
        nx = ny = nz = 0.0
        for a, b in zip(f, f[1:] + f[:1]):
            p, q = V[a], V[b]
            nx += (p[1] - q[1]) * (p[2] + q[2])
            ny += (p[2] - q[2]) * (p[0] + q[0])
            nz += (p[0] - q[0]) * (p[1] + q[1])
        nn = _norm(nx, ny, nz)
        base = len(v)
        for i in f:
            v.append(V[i])
            n.append(nn)
        for j in range(1, len(f) - 1):
            t.append((base, base + j, base + j + 1))
    return v, n, t


# ───────────── texturas: coordenadas por proyección (gemela de uvTextura en mallas.ts) ─────────────
CARAS = ("derecha", "izquierda", "arriba", "abajo", "frente", "atras")   # +x −x +y −y +z −z


def _eje_mayor(w) -> int:
    """Eje al que más mira; en un empate (con margen, por el redondeo) gana el primero. Igual que ejeMayor en mallas.ts."""
    k = 0
    for i in (1, 2):
        if abs(w[i]) > abs(w[k]) + 1e-9:
            k = i
    return k


def cara_de(n, s) -> str:
    """Cara de la caja hacia la que mira una normal de la malla unitaria (con la pieza ya estirada a su tamaño)."""
    w = (n[0] / s[0], n[1] / s[1], n[2] / s[2])
    k = _eje_mayor(w)
    return CARAS[2 * k + (0 if w[k] >= 0 else 1)]


def uv_textura(v, n, s, t) -> tuple:
    """Coordenadas de textura de un vértice: se proyecta desde el eje al que más mira (en metros), luego se gira, se escala
    (t["escala"] = metros que ocupa la imagen) y se desplaza (t["mover"], en fracciones de la imagen)."""
    q = (v[0] * s[0], v[1] * s[1], v[2] * s[2])
    w = (n[0] / s[0], n[1] / s[1], n[2] / s[2])
    k = _eje_mayor(w)
    sg = 1.0 if w[k] >= 0 else -1.0
    u, vv = ((-sg * q[2], q[1]) if k == 0 else (q[0], -sg * q[2]) if k == 1 else (sg * q[0], q[1]))
    a = math.radians(t["giro"])
    c, si = math.cos(a), math.sin(a)
    u, vv = u * c - vv * si, u * si + vv * c
    return (u / t["escala"] + t["mover"][0], vv / t["escala"] + t["mover"][1])
