// Map Creator: termina de importar un mapa exportado como .unitypackage (Unity 2021 LTS o más nuevo).
// Al importar el paquete (y cada vez que cambia su mapcreator.json) crea, una sola vez:
//   - los materiales con el shader del pipeline del proyecto (Built-in, URP o HDRP), con color, texturas, metal y suavidad
//     (el terreno trae sus colores ya horneados en una textura);
//   - el prefab del mapa (Prefabs/): colisión de malla solo en lo que se pisa o con lo que se choca (no en vegetación ni adornos
//     chicos; las escaleras usan su rampa invisible «Escalera_Colision»), las luces del mapa y de braseros y antorchas, y las barras
//     de vida dibujadas en los enemigos apagadas («BarraVida»);
//   - una escena con el mapa y el ambiente del editor (sol o luna, luz ambiente, niebla) en Escenas/. Si hay una escena sin guardar
//     abierta, se crea luego desde Tools > Map Creator > Crear la escena del mapa.
//   - un prefab por objeto (Prefabs/Objetos/) solo si se pide: Tools > Map Creator > Crear un prefab por objeto.
// Utilizables: MapCreatorUtilizable con sus datos y marcadores hijos (Agarre, Disparo, Asiento_1, Entrada_1, Rueda_1, Camara).
// Efectos (hijo «Efectos» del mapa, o dentro de su objeto si van pegados): Light (puntual, foco, área), TrailRenderer, ParticleSystem,
// DecalProjector (URP), LocalVolumetricFog (HDRP; si no, niebla de partículas) y Volume (URP o HDRP) con su perfil. URP y HDRP se usan por
// reflexión: el paquete compila sin ellos.
// Los datos de cada objeto quedan en el componente MapCreatorDatos: los de juego en campos (rol, vida, llave…), la posición y el giro en
// ejes de Unity, y el JSON del editor tal cual. Los avisos de la exportación (objetos en laderas, modelos que faltaron) salen en la consola.
#if UNITY_EDITOR
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;

namespace MapCreator
{
    [System.Serializable]
    public class MaterialMC
    {
        public string nombre;
        public float[] color;
        public float metal;
        public float suavidad;
        public float[] emision;
        public string textura;
        public string normal;
        public bool transparente;
        public bool recorte;
        public bool colorDeVertices;
        public bool terreno;
    }

    [System.Serializable]
    public class ObjetoMC
    {
        public string ruta;
        public string nombre;
        public string nombre_completo;
        public string datos;
        public float[] posicion;
        public float giroY;
        public float pendiente = -1;
        public bool colision = true;
        public bool con_juego;
        public JuegoMC juego;
        public bool con_utilizable;
        public UtilizableMC utilizable;
        public bool prefab;
    }

    [System.Serializable]
    public class LuzMC
    {
        public string nombre;
        public string tipo;
        public float[] posicion;
        public float[] color;
        public float intensidad;
        public float alcance;
        public string de;
        public string ruta;
    }

    [System.Serializable]
    public class AmbienteMC
    {
        public bool hay;
        public float hora;
        public string clima;
        public string astro;
        public float[] direccion;
        public float intensidad;
        public float[] color;
        public float[] ambiente_cielo;
        public float[] ambiente_suelo;
        public float ambiente_intensidad;
        public float[] cielo_arriba;
        public float[] cielo_horizonte;
        public bool niebla;
        public float[] niebla_color;
        public float niebla_densidad;
        public float niebla_cerca;
        public float niebla_lejos;
    }

    [System.Serializable]
    public class ManifiestoMC
    {
        public int version;
        public string nombre;
        public string carpeta;
        public string fbx;
        public string ejes;
        public bool colisiones;
        public bool prefabs_objetos;
        public string[] normales;
        public MaterialMC[] materiales;
        public ObjetoMC[] objetos;
        public string[] solo_colision;
        public string[] sin_colision;
        public LuzMC[] luces;
        public EfectoMC[] efectos;
        public AmbienteMC ambiente;
        public string[] avisos;
    }

    [InitializeOnLoad]
    public class MapCreatorImportador : AssetPostprocessor
    {
        const string Marca = ".mapcreator_hecho";

        // Tras compilar el script (la primera vez que se importa el paquete) busca los mapas que faltan por terminar.
        static MapCreatorImportador()
        {
            EditorApplication.delayCall += Pendientes;
        }

        static void OnPostprocessAllAssets(string[] importados, string[] borrados, string[] movidos, string[] desde)
        {
            foreach (var r in importados)
                if (r.EndsWith("/mapcreator.json"))
                {
                    EditorApplication.delayCall += Pendientes;
                    return;
                }
        }

        static void Pendientes()
        {
            foreach (var guid in AssetDatabase.FindAssets("mapcreator t:TextAsset"))
            {
                var ruta = AssetDatabase.GUIDToAssetPath(guid);
                if (ruta.EndsWith("/mapcreator.json")) Importar(ruta, false);
            }
        }

        [MenuItem("Tools/Map Creator/Volver a importar los mapas")]
        static void VolverAImportar()
        {
            foreach (var guid in AssetDatabase.FindAssets("mapcreator t:TextAsset"))
            {
                var ruta = AssetDatabase.GUIDToAssetPath(guid);
                if (ruta.EndsWith("/mapcreator.json")) Importar(ruta, true);
            }
        }

        [MenuItem("Tools/Map Creator/Crear un prefab por objeto")]
        static void PrefabsPorObjeto()
        {
            foreach (var guid in AssetDatabase.FindAssets("mapcreator t:TextAsset"))
            {
                var ruta = AssetDatabase.GUIDToAssetPath(guid);
                if (ruta.EndsWith("/mapcreator.json")) Importar(ruta, true, true);
            }
        }

        [MenuItem("Tools/Map Creator/Crear la escena del mapa")]
        static void CrearEscenas()
        {
            if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
            foreach (var guid in AssetDatabase.FindAssets("mapcreator t:TextAsset"))
            {
                var ruta = AssetDatabase.GUIDToAssetPath(guid);
                if (!ruta.EndsWith("/mapcreator.json")) continue;
                var m = JsonUtility.FromJson<ManifiestoMC>(File.ReadAllText(ruta));
                var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(m.carpeta + "/Prefabs/" + m.nombre + ".prefab");
                if (prefab != null) Escena(m, prefab, NewSceneMode.Single);
            }
        }

        public static void Importar(string rutaManifiesto, bool forzar, bool prefabsObjetos = false)
        {
            var texto = File.ReadAllText(rutaManifiesto);
            var m = JsonUtility.FromJson<ManifiestoMC>(texto);
            if (m == null || string.IsNullOrEmpty(m.carpeta)) return;
            var marca = Path.Combine(m.carpeta, Marca);
            if (!forzar && File.Exists(marca) && File.ReadAllText(marca) == texto) return;
            var modelo = AssetDatabase.LoadAssetAtPath<GameObject>(m.fbx);
            if (modelo == null) return; // el FBX aún no está importado: se vuelve a intentar en la próxima carga

            // 1. Texturas normales
            foreach (var t in m.normales ?? new string[0])
            {
                var ti = AssetImporter.GetAtPath(t) as TextureImporter;
                if (ti != null && ti.textureType != TextureImporterType.NormalMap)
                {
                    ti.textureType = TextureImporterType.NormalMap;
                    ti.SaveAndReimport();
                }
            }

            // 2. Materiales con el shader del pipeline, y el FBX apuntando a ellos
            var rp = GraphicsSettings.currentRenderPipeline;
            var shader = rp != null && rp.defaultShader != null ? rp.defaultShader : Shader.Find("Standard");
            Carpeta(m.carpeta, "Materiales");
            var importador = AssetImporter.GetAtPath(m.fbx) as ModelImporter;
            foreach (var mm in m.materiales ?? new MaterialMC[0])
            {
                var ruta = m.carpeta + "/Materiales/" + mm.nombre + ".mat";
                var mat = AssetDatabase.LoadAssetAtPath<Material>(ruta);
                if (mat == null)
                {
                    mat = new Material(shader);
                    AssetDatabase.CreateAsset(mat, ruta);
                }
                else mat.shader = shader;
                Rellenar(mat, mm);
                EditorUtility.SetDirty(mat);
                if (importador != null)
                    importador.AddRemap(new AssetImporter.SourceAssetIdentifier(typeof(Material), mm.nombre), mat);
            }
            AssetDatabase.SaveAssets();
            if (importador != null) importador.SaveAndReimport();
            modelo = AssetDatabase.LoadAssetAtPath<GameObject>(m.fbx);

            // 3. Prefab del mapa (con colisiones y datos) y uno por objeto
            Carpeta(m.carpeta, "Prefabs");
            if (prefabsObjetos || m.prefabs_objetos) Carpeta(m.carpeta + "/Prefabs", "Objetos");
            var inst = (GameObject)PrefabUtility.InstantiatePrefab(modelo);
            PrefabUtility.UnpackPrefabInstance(inst, PrefabUnpackMode.Completely, InteractionMode.AutomatedAction);
            inst.name = m.nombre;
            // barras de vida dibujadas en los enemigos: en el juego la barra es otra
            foreach (var t in inst.GetComponentsInChildren<Transform>(true))
                if (t.name.StartsWith("BarraVida")) t.gameObject.SetActive(false);
            // piezas de solo colisión (rampas de escalera): colisión sin dibujo
            var solo = new HashSet<Transform>();
            foreach (var r in m.solo_colision ?? new string[0])
            {
                var t = Buscar(inst.transform, r);
                if (t == null) continue;
                solo.Add(t);
                var mr = t.GetComponent<MeshRenderer>();
                if (mr != null) Object.DestroyImmediate(mr);
                if (t.GetComponent<Collider>() == null && t.GetComponent<MeshFilter>() != null) t.gameObject.AddComponent<MeshCollider>();
            }
            if (m.colisiones)
            {
                var sin = new HashSet<Transform>();
                foreach (var r in m.sin_colision ?? new string[0])
                {
                    var t = Buscar(inst.transform, r);
                    if (t != null) sin.Add(t);
                }
                foreach (var mf in inst.GetComponentsInChildren<MeshFilter>(true))
                {
                    if (solo.Contains(mf.transform) || mf.GetComponent<Collider>() != null || Dentro(mf.transform, sin)) continue;
                    var mr = mf.GetComponent<Renderer>();
                    if (mr != null && Mathf.Max(mr.bounds.size.x, mr.bounds.size.y, mr.bounds.size.z) < 0.4f) continue; // adornos chicos
                    mf.gameObject.AddComponent<MeshCollider>();
                }
            }
            Luces(inst.transform, m);
            Efectos(inst.transform, m);
            foreach (var a in m.avisos ?? new string[0]) Debug.LogWarning("Map Creator («" + m.nombre + "»): " + a);
            var usados = new HashSet<string>();
            var objetos = new List<KeyValuePair<Transform, string>>();
            var conPrefabs = prefabsObjetos || m.prefabs_objetos;
            foreach (var o in m.objetos ?? new ObjetoMC[0])
            {
                var t = Buscar(inst.transform, o.ruta);
                if (t == null) continue;
                if (!string.IsNullOrEmpty(o.datos) || o.con_juego)
                {
                    var d = t.gameObject.AddComponent<MapCreatorDatos>();
                    d.json = o.datos;
                    d.nombreCompleto = string.IsNullOrEmpty(o.nombre_completo) ? o.nombre : o.nombre_completo;
                    if (o.posicion != null && o.posicion.Length == 3) d.posicion = new Vector3(o.posicion[0], o.posicion[1], o.posicion[2]);
                    d.giroY = o.giroY;
                    d.pendiente = o.pendiente;
                    d.conJuego = o.con_juego;
                    if (o.con_juego && o.juego != null) d.juego = o.juego;
                }
                if (o.con_utilizable && o.utilizable != null) Utilizable(inst.transform, t, o);
                if (!o.prefab || !conPrefabs) continue;
                var nombre = Limpio(o.nombre);
                var unico = nombre;
                for (var k = 2; !usados.Add(unico); k++) unico = nombre + "_" + k;
                objetos.Add(new KeyValuePair<Transform, string>(t, unico));
            }
            var prefabMapa = PrefabUtility.SaveAsPrefabAsset(inst, m.carpeta + "/Prefabs/" + m.nombre + ".prefab");
            foreach (var par in objetos)
            {
                var copia = Object.Instantiate(par.Key.gameObject);
                copia.name = par.Value;
                copia.transform.position = Vector3.zero;
                PrefabUtility.SaveAsPrefabAsset(copia, m.carpeta + "/Prefabs/Objetos/" + par.Value + ".prefab");
                Object.DestroyImmediate(copia);
            }
            Object.DestroyImmediate(inst);

            // 4. Escena con el mapa
            var hayEscenaSinGuardar = false;
            for (var i = 0; i < EditorSceneManager.sceneCount; i++)
                if (string.IsNullOrEmpty(EditorSceneManager.GetSceneAt(i).path)) hayEscenaSinGuardar = true;
            if (!hayEscenaSinGuardar) Escena(m, prefabMapa, NewSceneMode.Additive);
            else Debug.Log("Map Creator: para la escena de «" + m.nombre + "», usa Tools > Map Creator > Crear la escena del mapa.");

            File.WriteAllText(marca, texto);
            AssetDatabase.Refresh();
            Debug.Log("Map Creator: «" + m.nombre + "» listo: " + (m.materiales ?? new MaterialMC[0]).Length + " materiales, " + objetos.Count +
                      " prefabs de objetos y el prefab del mapa en " + m.carpeta + ".");
        }

        static bool Dentro(Transform t, HashSet<Transform> conjunto)
        {
            for (var p = t; p != null; p = p.parent)
                if (conjunto.Contains(p)) return true;
            return false;
        }

        static Color Col(float[] c, Color defecto)
        {
            return c != null && c.Length >= 3 ? new Color(c[0], c[1], c[2]) : defecto;
        }

        // Luces del mapa y de los objetos que dan luz (braseros, antorchas…), en un hijo «Luces» del mapa.
        static void Luces(Transform raiz, ManifiestoMC m)
        {
            if (m.luces == null || m.luces.Length == 0) return;
            var g = new GameObject("Luces");
            g.transform.SetParent(raiz, false);
            foreach (var l in m.luces)
            {
                var o = new GameObject(string.IsNullOrEmpty(l.nombre) ? "Luz" : l.nombre);
                o.transform.SetParent(g.transform, false);
                if (l.posicion != null && l.posicion.Length == 3) o.transform.localPosition = new Vector3(l.posicion[0], l.posicion[1], l.posicion[2]);
                var luz = o.AddComponent<Light>();
                luz.type = l.tipo == "spot" ? LightType.Spot : l.tipo == "directional" ? LightType.Directional : LightType.Point;
                luz.color = Col(l.color, Color.white);
                luz.intensity = Mathf.Clamp(l.intensidad, 0.2f, 8f);
                luz.range = l.alcance > 0 ? l.alcance : 10f;
                luz.shadows = LightShadows.None;
            }
        }

        static Vector3 V(float[] v, Vector3 defecto)
        {
            return v != null && v.Length >= 3 ? new Vector3(v[0], v[1], v[2]) : defecto;
        }

        static Color Hex(string h, Color defecto, float alfa = 1f)
        {
            Color c;
            if (string.IsNullOrEmpty(h) || !ColorUtility.TryParseHtmlString(h, out c)) c = defecto;
            c.a = alfa;
            return c;
        }

        // Un hijo vacío de `padre` en un punto dado en ejes del mapa (posición en el mapa y giro del objeto).
        static Transform Marcador(Transform raiz, Transform padre, string nombre, Vector3 base_, float giroY, float[] p)
        {
            if (p == null || p.Length < 3) return null;
            var o = new GameObject(nombre);
            o.transform.SetParent(raiz, false);
            o.transform.localPosition = base_ + Quaternion.Euler(0, giroY, 0) * new Vector3(p[0], p[1], p[2]);
            o.transform.localRotation = Quaternion.Euler(0, giroY, 0);
            o.transform.SetParent(padre, true);
            return o.transform;
        }

        static void Utilizable(Transform raiz, Transform t, ObjetoMC o)
        {
            var u = t.gameObject.AddComponent<MapCreatorUtilizable>();
            var d = o.utilizable;
            u.datos = d;
            var b = V(o.posicion, Vector3.zero);
            if (d.clase == "arma" || d.clase == "herramienta") u.agarre = Marcador(raiz, t, "Agarre", b, o.giroY, d.agarre);
            if (d.clase == "arma") u.disparo = Marcador(raiz, t, "Disparo", b, o.giroY, d.disparo);
            if (d.clase != "vehiculo") return;
            u.camara = Marcador(raiz, t, "Camara", b, o.giroY, d.camara);
            u.camaraMira = Marcador(raiz, t, "Camara_Mira", b, o.giroY, d.camara_mira);
            var asientos = new List<Transform>();
            for (var k = 0; d.asientos != null && k < d.asientos.Length; k++)
                asientos.Add(Marcador(raiz, t, k == 0 ? "Asiento_Conductor" : "Asiento_" + (k + 1), b, o.giroY, d.asientos[k].p));
            u.asientos = asientos.ToArray();
            var entradas = new List<Transform>();
            for (var k = 0; d.entradas != null && k < d.entradas.Length; k++)
                entradas.Add(Marcador(raiz, t, "Entrada_" + (k + 1), b, o.giroY, d.entradas[k].p));
            u.entradas = entradas.ToArray();
            var ruedas = new List<Transform>();
            for (var k = 0; d.ruedas != null && k < d.ruedas.Length; k++)
                ruedas.Add(Marcador(raiz, t, "Rueda_" + (k + 1) + (d.ruedas[k].motriz ? "_Motriz" : "") + (d.ruedas[k].gira ? "_Gira" : ""), b, o.giroY, d.ruedas[k].p));
            u.ruedas = ruedas.ToArray();
        }

        // ───────── efectos ─────────
        static System.Type Tipo(string nombre)
        {
            foreach (var a in System.AppDomain.CurrentDomain.GetAssemblies())
            {
                var t = a.GetType(nombre, false);
                if (t != null) return t;
            }
            return null;
        }

        static bool HayPipeline(string nombre)
        {
            var rp = GraphicsSettings.currentRenderPipeline;
            return rp != null && rp.GetType().FullName.Contains(nombre);
        }

        static Material MatEfecto(string carpeta, string nombre, Color c, bool aditivo)
        {
            Carpeta(carpeta, "Efectos");
            var ruta = carpeta + "/Efectos/" + Limpio(nombre) + ".mat";
            var sh = Shader.Find("Universal Render Pipeline/Particles/Unlit") ?? Shader.Find("HDRP/Unlit") ?? Shader.Find("Particles/Standard Unlit")
                     ?? Shader.Find("Legacy Shaders/Particles/Alpha Blended") ?? Shader.Find("Sprites/Default");
            var mat = AssetDatabase.LoadAssetAtPath<Material>(ruta);
            if (mat == null)
            {
                mat = new Material(sh);
                AssetDatabase.CreateAsset(mat, ruta);
            }
            PonerColor(mat, c, "_BaseColor", "_Color", "_UnlitColor");
            PonerNumero(mat, 1, "_Surface", "_SurfaceType");
            PonerNumero(mat, aditivo ? 2 : 0, "_Blend");
            mat.renderQueue = (int)RenderQueue.Transparent;
            EditorUtility.SetDirty(mat);
            return mat;
        }

        static Gradient Degradado(Color a, Color b)
        {
            var g = new Gradient();
            g.SetKeys(new[] { new GradientColorKey(a, 0), new GradientColorKey(b, 1) }, new[] { new GradientAlphaKey(1, 0), new GradientAlphaKey(0, 1) });
            return g;
        }

        // Pone un parámetro de un VolumeComponent (Bloom.intensity…) por reflexión y marca su override.
        static void Param(object comp, string campo, object valor)
        {
            if (comp == null) return;
            var f = comp.GetType().GetField(campo);
            var p = f != null ? f.GetValue(comp) : null;
            if (p == null) return;
            var pv = p.GetType().GetProperty("value");
            if (pv == null) return;
            var tv = pv.PropertyType;
            pv.SetValue(p, tv.IsEnum ? System.Enum.ToObject(tv, valor) : System.Convert.ChangeType(valor, tv));
            var po = p.GetType().GetProperty("overrideState");
            if (po != null) po.SetValue(p, true);
        }

        static void Efectos(Transform raiz, ManifiestoMC m)
        {
            if (m.efectos == null || m.efectos.Length == 0) return;
            var g = new GameObject("Efectos");
            g.transform.SetParent(raiz, false);
            var n = 0;
            foreach (var ef in m.efectos)
            {
                n++;
                var nombre = string.IsNullOrEmpty(ef.nombre) ? "Efecto_" + ef.clase : ef.nombre;
                var o = new GameObject(nombre);
                o.transform.SetParent(raiz, false);
                o.transform.localPosition = V(ef.posicion, Vector3.zero);
                o.transform.localRotation = Quaternion.Euler(0, ef.giroY, 0);
                var dir = V(ef.direccion, Vector3.forward);
                var caja = V(ef.caja, Vector3.one);
                var padre = g.transform;
                if (ef.componente)
                {
                    var t = Buscar(raiz, ef.ruta);
                    if (t != null && t != raiz) padre = t; // se mueve con su objeto
                }
                o.transform.SetParent(padre, true);
                o.AddComponent<MapCreatorEfecto>().datos = ef;
                var color = Hex(ef.color, Color.white);
                try { Efecto(m, ef, o, raiz.rotation, color, dir, caja, nombre + "_" + n); }
                catch (System.Exception e) { Debug.LogWarning("Map Creator: el efecto «" + nombre + "» quedó solo con sus datos: " + e.Message); }
            }
        }

        // rr: giro del mapa (dir y giroY están en sus ejes)
        static void Efecto(ManifiestoMC m, EfectoMC ef, GameObject o, Quaternion rr, Color color, Vector3 dir, Vector3 caja, string clave)
        {
            var enPlanta = rr * Quaternion.Euler(0, ef.giroY, 0);
            switch (ef.clase)
            {
                case "luz":
                case "foco":
                case "area":
                {
                    var l = o.AddComponent<Light>();
                    l.color = color;
                    l.intensity = Mathf.Clamp(ef.intensidad, 0f, 50f);
                    l.range = ef.alcance > 0 ? ef.alcance : 10f;
                    l.shadows = ef.sombras ? LightShadows.Soft : LightShadows.None;
                    if (ef.clase == "foco")
                    {
                        l.type = LightType.Spot;
                        l.spotAngle = Mathf.Clamp(ef.angulo, 1f, 170f);
                        if (dir.sqrMagnitude > 0) o.transform.rotation = rr * Quaternion.LookRotation(dir, Mathf.Abs(dir.y) > 0.99f ? Vector3.forward : Vector3.up);
                    }
                    else if (ef.clase == "area")
                    {
                        l.type = (LightType)3; // Area (Rectangle): en URP solo se hornea
                        // panel de techo: alumbra hacia abajo; ancho × fondo = caja x × z
                        l.areaSize = new Vector2(Mathf.Max(0.05f, caja.x), Mathf.Max(0.05f, caja.z));
                        l.lightmapBakeType = LightmapBakeType.Baked;
                        o.transform.rotation = enPlanta * Quaternion.Euler(90, 0, 0);
                        Debug.Log("Map Creator: la luz de área «" + o.name + "» se ve al hornear la iluminación (Window > Rendering > Lighting).");
                    }
                    else l.type = LightType.Point;
                    break;
                }
                case "estela":
                {
                    var tr = o.AddComponent<TrailRenderer>();
                    tr.time = Mathf.Max(0.02f, ef.duracion);
                    tr.startWidth = ef.ancho_inicio;
                    tr.endWidth = ef.ancho_fin;
                    tr.colorGradient = Degradado(color, Hex(ef.color_fin, color));
                    tr.sharedMaterial = MatEfecto(m.carpeta, "Estela_" + clave, color * Mathf.Max(1f, ef.brillo), true);
                    break;
                }
                case "particulas":
                case "niebla":
                {
                    if (ef.clase == "niebla" && Niebla(m, ef, o, color, caja)) break;
                    var ps = o.AddComponent<ParticleSystem>();
                    o.transform.rotation = enPlanta * Quaternion.Euler(-90, 0, 0); // la forma emite hacia +Z: que salga hacia arriba
                    var main = ps.main;
                    var sh = ps.shape;
                    sh.shapeType = ParticleSystemShapeType.Box;
                    var em = ps.emission;
                    var col = ps.colorOverLifetime;
                    col.enabled = true;
                    if (ef.clase == "niebla")
                    {
                        main.loop = true;
                        main.startLifetime = 8f;
                        main.startSpeed = 0.05f;
                        main.startSize = Mathf.Max(1f, Mathf.Min(caja.x, caja.z) * 0.6f);
                        main.startColor = new Color(color.r, color.g, color.b, Mathf.Clamp01(ef.densidad) * 0.35f);
                        main.maxParticles = 200;
                        em.rateOverTime = 12f;
                        sh.scale = new Vector3(caja.x, caja.z, caja.y);
                        col.color = new ParticleSystem.MinMaxGradient(Degradado(color, color));
                        Debug.Log("Map Creator: «" + o.name + "» es niebla de partículas (con HDRP sería LocalVolumetricFog).");
                    }
                    else
                    {
                        main.loop = ef.bucle;
                        main.startLifetime = Mathf.Max(0.05f, ef.vida);
                        main.startSpeed = ef.velocidad;
                        main.startSize = ef.tamano;
                        main.startColor = color;
                        main.gravityModifier = ef.gravedad / 9.81f;
                        main.maxParticles = Mathf.Clamp(Mathf.CeilToInt(ef.tasa * ef.vida * 1.5f), 10, 5000);
                        em.rateOverTime = ef.tasa;
                        sh.scale = new Vector3(Mathf.Max(0.01f, caja.x * 0.3f), Mathf.Max(0.01f, caja.z * 0.3f), 0.01f);
                        col.color = new ParticleSystem.MinMaxGradient(Degradado(color, Hex(ef.color_fin, color)));
                    }
                    var r = o.GetComponent<ParticleSystemRenderer>();
                    if (r != null) r.sharedMaterial = MatEfecto(m.carpeta, "Particulas_" + clave, color, ef.preset == "fuego" || ef.preset == "chispas" || ef.preset == "magia");
                    break;
                }
                case "decal":
                {
                    o.transform.rotation = enPlanta * Quaternion.Euler(90, 0, 0); // proyecta hacia abajo
                    var td = Tipo("UnityEngine.Rendering.Universal.DecalProjector") ?? Tipo("UnityEngine.Rendering.HighDefinition.DecalProjector");
                    var sh = Shader.Find("Shader Graphs/Decal") ?? Shader.Find("HDRP/Decal");
                    if (td != null && sh != null)
                    {
                        var dp = o.AddComponent(td);
                        var pr = td.GetProperty("size");
                        if (pr != null) pr.SetValue(dp, new Vector3(caja.x, caja.z, Mathf.Max(0.05f, caja.y)));
                        var fa = td.GetProperty("fadeFactor");
                        if (fa != null) fa.SetValue(dp, Mathf.Clamp01(ef.opacidad));
                        Carpeta(m.carpeta, "Efectos");
                        var ruta = m.carpeta + "/Efectos/" + Limpio("Decal_" + clave) + ".mat";
                        var mat = AssetDatabase.LoadAssetAtPath<Material>(ruta);
                        if (mat == null) { mat = new Material(sh); AssetDatabase.CreateAsset(mat, ruta); }
                        PonerColor(mat, Hex(ef.color, Color.black, ef.opacidad), "Base_Color", "_BaseColor");
                        var pm = td.GetProperty("material");
                        if (pm != null) pm.SetValue(dp, mat);
                        Debug.Log("Map Creator: el decal «" + o.name + "» (" + ef.imagen + ") necesita la Decal Renderer Feature en URP; ponle tu textura en " + ruta + ".");
                    }
                    else
                    {
                        var q = GameObject.CreatePrimitive(PrimitiveType.Quad);
                        Object.DestroyImmediate(q.GetComponent<Collider>());
                        q.name = "Decal_" + ef.imagen;
                        q.transform.SetParent(o.transform, false);
                        q.transform.localScale = new Vector3(caja.x, caja.z, 1);
                        q.transform.localPosition = new Vector3(0, 0, caja.y / 2 - 0.01f);
                        q.transform.localRotation = Quaternion.identity;
                        q.GetComponent<MeshRenderer>().sharedMaterial = MatEfecto(m.carpeta, "Decal_" + clave, Hex(ef.color, Color.black, ef.opacidad), false);
                    }
                    break;
                }
                case "postpro":
                    Volumen(m, ef, o, caja, clave);
                    break;
            }
        }

        static bool Niebla(ManifiestoMC m, EfectoMC ef, GameObject o, Color color, Vector3 caja)
        {
            var tf = Tipo("UnityEngine.Rendering.HighDefinition.LocalVolumetricFog");
            if (tf == null) return false;
            var c = o.AddComponent(tf);
            var fp = tf.GetField("parameters");
            if (fp == null) return true;
            var p = fp.GetValue(c); // struct: se cambia la copia y se vuelve a poner
            var pt = p.GetType();
            var fa = pt.GetField("albedo");
            if (fa != null) fa.SetValue(p, color);
            var fm = pt.GetField("meanFreePath");
            if (fm != null) fm.SetValue(p, Mathf.Lerp(50f, 1f, Mathf.Clamp01(ef.densidad)));
            var fs = pt.GetField("size");
            if (fs != null) fs.SetValue(p, caja);
            fp.SetValue(c, p);
            return true;
        }

        static void Volumen(ManifiestoMC m, EfectoMC ef, GameObject o, Vector3 caja, string clave)
        {
            var urp = HayPipeline("Universal");
            var ns = urp ? "UnityEngine.Rendering.Universal." : "UnityEngine.Rendering.HighDefinition.";
            var tv = Tipo("UnityEngine.Rendering.Volume");
            var tp = Tipo("UnityEngine.Rendering.VolumeProfile");
            if (tv == null || tp == null || (!urp && !HayPipeline("HighDefinition")))
            {
                Debug.LogWarning("Map Creator: «" + o.name + "» es un volumen de postprocesado: necesita URP o HDRP (los datos quedan en MapCreatorEfecto).");
                return;
            }
            var vol = o.AddComponent(tv);
            tv.GetField("isGlobal")?.SetValue(vol, ef.@global);
            tv.GetField("priority")?.SetValue(vol, ef.prioridad);
            tv.GetField("blendDistance")?.SetValue(vol, ef.suave);
            if (!ef.@global)
            {
                var bc = o.AddComponent<BoxCollider>();
                bc.isTrigger = true;
                bc.size = caja;
            }
            Carpeta(m.carpeta, "Efectos");
            var ruta = m.carpeta + "/Efectos/" + Limpio("Volumen_" + clave) + ".asset";
            var perfil = ScriptableObject.CreateInstance(tp);
            AssetDatabase.CreateAsset(perfil, ruta);
            var add = tp.GetMethod("Add", new[] { typeof(System.Type), typeof(bool) });
            System.Func<string, object> comp = nombre =>
            {
                var t = Tipo(ns + nombre);
                if (t == null || add == null) return null;
                var c = add.Invoke(perfil, new object[] { t, true });
                if (c is Object uo) AssetDatabase.AddObjectToAsset(uo, perfil);
                return c;
            };
            if (ef.bloom > 0)
            {
                var b = comp("Bloom");
                Param(b, "intensity", ef.bloom);
                Param(b, "threshold", ef.bloom_umbral);
            }
            var tinte = Hex(ef.tinte, Color.white);
            if (ef.exposicion != 0 || ef.contraste != 0 || ef.saturacion != 0 || tinte != Color.white)
            {
                var ca = comp("ColorAdjustments");
                Param(ca, "postExposure", ef.exposicion);
                Param(ca, "contrast", ef.contraste);
                Param(ca, "saturation", ef.saturacion);
                Param(ca, "colorFilter", tinte);
            }
            if (ef.temperatura != 0) Param(comp("WhiteBalance"), "temperature", ef.temperatura);
            if (ef.vineta > 0) Param(comp("Vignette"), "intensity", ef.vineta);
            if (ef.desenfoque > 0)
            {
                var dof = comp("DepthOfField");
                Param(dof, "mode", urp ? 2 : 1); // URP: Bokeh; HDRP: UsePhysicalCamera
                Param(dof, "focusDistance", ef.enfoque);
                if (urp) Param(dof, "aperture", Mathf.Lerp(32f, 1f, ef.desenfoque));
            }
            if (ef.oclusion > 0)
            {
                if (!urp) Param(comp("ScreenSpaceAmbientOcclusion"), "intensity", ef.oclusion);
                else Debug.Log("Map Creator: «" + o.name + "» pide oclusión ambiental " + ef.oclusion + ": en URP actívala en el renderer (Screen Space Ambient Occlusion).");
            }
            EditorUtility.SetDirty(perfil);
            AssetDatabase.SaveAssets();
            tv.GetField("sharedProfile")?.SetValue(vol, perfil);
        }

        // Ambiente del editor: sol o luna (dirección, color, intensidad), luz ambiente de tres colores y niebla.
        static void Ambiente(ManifiestoMC m, UnityEngine.SceneManagement.Scene escena)
        {
            var a = m.ambiente;
            if (a == null || !a.hay) return;
            Light sol = null;
            foreach (var r in escena.GetRootGameObjects())
                foreach (var l in r.GetComponentsInChildren<Light>(true))
                    if (sol == null && l.type == LightType.Directional) sol = l;
            if (sol == null) sol = new GameObject(a.astro == "luna" ? "Luna" : "Sol").AddComponent<Light>();
            sol.type = LightType.Directional;
            sol.name = a.astro == "luna" ? "Luna" : "Sol";
            if (a.direccion != null && a.direccion.Length == 3)
            {
                var hacia = new Vector3(a.direccion[0], a.direccion[1], a.direccion[2]);
                if (hacia.sqrMagnitude > 1e-6f) sol.transform.rotation = Quaternion.LookRotation(-hacia.normalized);
            }
            sol.color = Col(a.color, Color.white);
            sol.intensity = Mathf.Clamp(a.intensidad * 1.5f, 0.05f, 3f);
            RenderSettings.ambientMode = AmbientMode.Trilight;
            var k = Mathf.Clamp(a.ambiente_intensidad * 1.6f, 0.15f, 1.5f);
            RenderSettings.ambientSkyColor = Col(a.ambiente_cielo, Color.gray) * k;
            RenderSettings.ambientEquatorColor = Col(a.cielo_horizonte, Color.gray) * k;
            RenderSettings.ambientGroundColor = Col(a.ambiente_suelo, Color.gray) * k;
            RenderSettings.fog = a.niebla;
            if (a.niebla)
            {
                RenderSettings.fogColor = Col(a.niebla_color, Color.gray);
                if (a.niebla_densidad > 0)
                {
                    RenderSettings.fogMode = FogMode.ExponentialSquared;
                    RenderSettings.fogDensity = a.niebla_densidad;
                }
                else
                {
                    RenderSettings.fogMode = FogMode.Linear;
                    RenderSettings.fogStartDistance = a.niebla_cerca;
                    RenderSettings.fogEndDistance = a.niebla_lejos > a.niebla_cerca ? a.niebla_lejos : a.niebla_cerca + 100;
                }
            }
        }

        static void Escena(ManifiestoMC m, GameObject prefab, NewSceneMode modo)
        {
            Carpeta(m.carpeta, "Escenas");
            var antes = EditorSceneManager.GetActiveScene();
            var escena = EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, modo);
            if (modo == NewSceneMode.Additive) EditorSceneManager.SetActiveScene(escena); // el ambiente (RenderSettings) es de la escena activa
            Ambiente(m, escena);
            PrefabUtility.InstantiatePrefab(prefab, escena);
            EditorSceneManager.SaveScene(escena, m.carpeta + "/Escenas/" + m.nombre + ".unity");
            if (modo == NewSceneMode.Additive)
            {
                if (antes.IsValid() && antes.isLoaded) EditorSceneManager.SetActiveScene(antes);
                EditorSceneManager.CloseScene(escena, true);
            }
        }

        static void Rellenar(Material mat, MaterialMC mm)
        {
            var c = mm.color != null && mm.color.Length == 4 ? new Color(mm.color[0], mm.color[1], mm.color[2], mm.color[3]) : Color.white;
            PonerColor(mat, c, "_BaseColor", "_Color");
            var tex = string.IsNullOrEmpty(mm.textura) ? null : AssetDatabase.LoadAssetAtPath<Texture2D>(mm.textura);
            if (tex != null) PonerTextura(mat, tex, "_BaseMap", "_MainTex", "_BaseColorMap");
            var nor = string.IsNullOrEmpty(mm.normal) ? null : AssetDatabase.LoadAssetAtPath<Texture2D>(mm.normal);
            if (nor != null)
            {
                PonerTextura(mat, nor, "_BumpMap", "_NormalMap");
                mat.EnableKeyword("_NORMALMAP");
            }
            PonerNumero(mat, mm.metal, "_Metallic");
            PonerNumero(mat, mm.suavidad, "_Glossiness", "_Smoothness");
            if (mm.emision != null && mm.emision.Length == 3 && (mm.emision[0] + mm.emision[1] + mm.emision[2]) > 0)
            {
                PonerColor(mat, new Color(mm.emision[0], mm.emision[1], mm.emision[2]), "_EmissionColor", "_EmissiveColor");
                mat.EnableKeyword("_EMISSION");
            }
            if (mm.recorte)
            {
                PonerNumero(mat, 1, "_AlphaClip", "_AlphaCutoffEnable");
                PonerNumero(mat, 0.5f, "_Cutoff", "_AlphaCutoff");
                if (mat.HasProperty("_Mode")) mat.SetFloat("_Mode", 1);
                mat.EnableKeyword("_ALPHATEST_ON");
                mat.renderQueue = (int)RenderQueue.AlphaTest;
            }
            else if (mm.transparente)
            {
                if (mat.HasProperty("_Mode")) mat.SetFloat("_Mode", 2); // Standard: Fade
                PonerNumero(mat, 1, "_Surface", "_SurfaceType");
                if (mat.HasProperty("_SrcBlend")) mat.SetInt("_SrcBlend", (int)BlendMode.SrcAlpha);
                if (mat.HasProperty("_DstBlend")) mat.SetInt("_DstBlend", (int)BlendMode.OneMinusSrcAlpha);
                if (mat.HasProperty("_ZWrite")) mat.SetInt("_ZWrite", 0);
                mat.EnableKeyword("_ALPHABLEND_ON");
                mat.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
                mat.renderQueue = (int)RenderQueue.Transparent;
            }
        }

        static void PonerColor(Material m, Color c, params string[] props)
        {
            foreach (var p in props) if (m.HasProperty(p)) m.SetColor(p, c);
        }

        static void PonerTextura(Material m, Texture t, params string[] props)
        {
            foreach (var p in props) if (m.HasProperty(p)) m.SetTexture(p, t);
        }

        static void PonerNumero(Material m, float v, params string[] props)
        {
            foreach (var p in props) if (m.HasProperty(p)) m.SetFloat(p, v);
        }

        // Unity puede quitar el nodo raíz del FBX si es único: se prueba la ruta entera y sin su primer tramo.
        static Transform Buscar(Transform raiz, string ruta)
        {
            if (string.IsNullOrEmpty(ruta)) return raiz;
            var t = raiz.Find(ruta);
            if (t != null) return t;
            var corte = ruta.IndexOf('/');
            if (corte < 0) return raiz.name == ruta || raiz.childCount == 0 ? raiz : null;
            return raiz.Find(ruta.Substring(corte + 1));
        }

        static string Limpio(string s)
        {
            foreach (var c in Path.GetInvalidFileNameChars()) s = s.Replace(c, '_');
            return string.IsNullOrEmpty(s) ? "Objeto" : s;
        }

        static void Carpeta(string padre, string nombre)
        {
            if (!AssetDatabase.IsValidFolder(padre + "/" + nombre)) AssetDatabase.CreateFolder(padre, nombre);
        }
    }
}
#endif
