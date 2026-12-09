// Map Creator: termina de importar un mapa exportado como .unitypackage (Unity 2021 LTS o más nuevo).
// Al importar el paquete (y cada vez que cambia su mapcreator.json) crea, una sola vez:
//   - los materiales con el shader del pipeline del proyecto (Built-in, URP o HDRP), con color, texturas, metal y suavidad;
//   - un prefab del mapa entero (con colisiones de malla si se pidieron) y uno por cada objeto con comportamientos o propiedades
//     y por cada objeto nuevo (Prefabs/ y Prefabs/Objetos/); los muros y piezas de la plantilla quedan en el prefab del mapa;
//   - una escena con el mapa (Escenas/). Si hay una escena sin guardar abierta, la escena se crea luego desde
//     Tools > Map Creator > Crear la escena del mapa.
// Los datos del editor (comportamientos y propiedades) quedan en el componente MapCreatorDatos de cada objeto.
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
    }

    [System.Serializable]
    public class ObjetoMC
    {
        public string ruta;
        public string nombre;
        public string datos;
        public bool prefab;
    }

    [System.Serializable]
    public class ManifiestoMC
    {
        public int version;
        public string nombre;
        public string carpeta;
        public string fbx;
        public bool colisiones;
        public string[] normales;
        public MaterialMC[] materiales;
        public ObjetoMC[] objetos;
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

        public static void Importar(string rutaManifiesto, bool forzar)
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
            Carpeta(m.carpeta + "/Prefabs", "Objetos");
            var inst = (GameObject)PrefabUtility.InstantiatePrefab(modelo);
            PrefabUtility.UnpackPrefabInstance(inst, PrefabUnpackMode.Completely, InteractionMode.AutomatedAction);
            inst.name = m.nombre;
            if (m.colisiones)
                foreach (var mf in inst.GetComponentsInChildren<MeshFilter>(true))
                    if (mf.GetComponent<Collider>() == null) mf.gameObject.AddComponent<MeshCollider>();
            var usados = new HashSet<string>();
            var objetos = new List<KeyValuePair<Transform, string>>();
            foreach (var o in m.objetos ?? new ObjetoMC[0])
            {
                var t = Buscar(inst.transform, o.ruta);
                if (t == null) continue;
                if (!string.IsNullOrEmpty(o.datos)) t.gameObject.AddComponent<MapCreatorDatos>().json = o.datos;
                if (!o.prefab) continue;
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

        static void Escena(ManifiestoMC m, GameObject prefab, NewSceneMode modo)
        {
            Carpeta(m.carpeta, "Escenas");
            var escena = EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, modo);
            PrefabUtility.InstantiatePrefab(prefab, escena);
            EditorSceneManager.SaveScene(escena, m.carpeta + "/Escenas/" + m.nombre + ".unity");
            if (modo == NewSceneMode.Additive) EditorSceneManager.CloseScene(escena, true);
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
