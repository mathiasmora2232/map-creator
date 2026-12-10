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
