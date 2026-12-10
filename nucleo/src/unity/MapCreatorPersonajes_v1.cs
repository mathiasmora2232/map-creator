// Map Creator: termina de importar un PERSONAJE exportado como .unitypackage (Unity 2021 LTS o más nuevo). Versión 1 del importador.
//
// Versionado: este archivo, su clase y sus tipos llevan «V1» y solo procesan los personaje.json con "importador": 1. Una versión
// nueva del exportador trae otro archivo (MapCreatorPersonajes_v2.cs) y los dos conviven: importar un paquete viejo nunca pisa el
// importador nuevo, y cada personaje lo termina la versión con la que se exportó. No toca los mapas (MapCreatorImportador.cs).
//
// Al importar el FBX del personaje (antes de que Unity lo procese):
//   - lo importa como Humanoid con el avatar creado desde el propio modelo (los 54 huesos tienen los nombres que Unity reconoce);
//   - marca el bucle (Loop Time) de las animaciones que lo llevan en personaje.json (quieto, caminar, correr, sentarse, saludar) y lo
//     quita de las de una vez (atacar, lanzar_hechizo, golpeado, morir). Caminar y correr van en el sitio (sin movimiento de raíz).
// Después, una sola vez (y cada vez que cambia personaje.json):
//   - materiales en Materiales/: el shader Lit del pipeline (Built-in, URP o HDRP) con la textura de color horneada; si la textura no
//     está y "colorDeVertices" es true, un shader que multiplica por el color de vértice (URP Particles/Lit o Built-in Particles/Standard
//     Surface), para que nunca se vea blanco;
//   - <Nombre>.controller: un estado por animación (quieto por defecto), parámetro «Velocidad» (quieto → caminar > 0,1 → correr > 2,5)
//     y un disparador por acción de una vez (Atacar, Lanzar_hechizo, Golpeado, Morir; morir se queda en el suelo);
//   - <Nombre>.prefab: el modelo con Animator (controlador y avatar) y MapCreatorPersonaje con el rol, la clase, la vida y el mapa de
//     animaciones (qué clip usa cada acción). Con LODs, Unity arma el LODGroup solo (mallas _LOD0, _LOD1, _LOD2).
// Menú: Tools > Map Creator > Volver a importar los personajes.
#if UNITY_EDITOR
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.Animations;
using UnityEngine;
using UnityEngine.Rendering;

namespace MapCreator
{
    [System.Serializable]
    public class PersonajeMaterialV1
    {
        public string nombre;
        public float[] color;
        public string textura;
        public bool colorDeVertices;
        public float metal;
        public float suavidad;
        public bool transparente;
    }

    [System.Serializable]
    public class PersonajeAnimacionV1
    {
        public string nombre;
        public float duracion;
        public bool bucle;
    }

    [System.Serializable]
    public class PersonajeJuegoV1
    {
        public string rol;
        public string clase;
        public float vida;
        public float altura;
    }

    [System.Serializable]
    public class PersonajeManifiestoV1
    {
        public string tipo;
        public int importador;
        public int version;
        public string nombre;
        public string carpeta;
        public string fbx;
        public string textura;
        public float altura;
        public int[] triangulos;
        public string[] mallas;
        public PersonajeMaterialV1[] materiales;
        public PersonajeAnimacionV1[] animaciones;
        public PersonajeJuegoV1 juego;
        public AccionAnimacion[] mapa_animaciones;
    }

    public class MapCreatorPersonajesV1 : AssetPostprocessor
    {
        const int VERSION = 1;
        const string Marca = ".mapcreator_personaje_v1";
        static readonly string[] UnaVez = { "atacar", "lanzar_hechizo", "golpeado", "morir" };

        static PersonajeManifiestoV1 Leer(string rutaManifiesto)
        {
            if (!File.Exists(rutaManifiesto)) return null;
            var m = JsonUtility.FromJson<PersonajeManifiestoV1>(File.ReadAllText(rutaManifiesto));
            return m != null && m.tipo == "personaje" && m.importador == VERSION && !string.IsNullOrEmpty(m.fbx) ? m : null;
        }

        // el personaje.json está junto al FBX (en el disco aunque Unity aún no lo haya importado)
        static PersonajeManifiestoV1 DelFbx(string rutaFbx)
        {
            var m = Leer(Path.GetDirectoryName(rutaFbx).Replace('\\', '/') + "/personaje.json");
            return m != null && m.fbx == rutaFbx ? m : null;
        }

        static bool Bucle(PersonajeManifiestoV1 m, string clip)
        {
            var a = (m.animaciones ?? new PersonajeAnimacionV1[0]).FirstOrDefault(x => x.nombre == clip);
            return a != null ? a.bucle : !UnaVez.Contains(clip);
        }

        void OnPreprocessModel()
        {
            var m = DelFbx(assetPath);
            var mi = assetImporter as ModelImporter;
            if (m == null || mi == null) return;
            mi.animationType = ModelImporterAnimationType.Human;
            mi.avatarSetup = ModelImporterAvatarSetup.CreateFromThisModel;
            mi.importAnimation = true;
            mi.importCameras = false;
            mi.importLights = false;
            mi.useFileScale = true;
            mi.globalScale = 1f;
        }

        void OnPreprocessAnimation()
        {
            var m = DelFbx(assetPath);
            var mi = assetImporter as ModelImporter;
            if (m == null || mi == null) return;
            var clips = mi.clipAnimations != null && mi.clipAnimations.Length > 0 ? mi.clipAnimations : mi.defaultClipAnimations;
            if (clips == null || clips.Length == 0) return;
            foreach (var c in clips)
            {
                var n = string.IsNullOrEmpty(c.takeName) ? c.name : c.takeName;
                if (n.Contains("|")) n = n.Substring(n.LastIndexOf('|') + 1);
                c.name = n;
                c.loopTime = Bucle(m, n);
                c.loopPose = c.loopTime;
                // en el sitio: el movimiento lo pone el juego
                c.lockRootRotation = true;
                c.lockRootHeightY = false;
                c.lockRootPositionXZ = true;
                c.keepOriginalOrientation = true;
                c.keepOriginalPositionY = true;
                c.keepOriginalPositionXZ = true;
            }
            mi.clipAnimations = clips;
        }

        static void OnPostprocessAllAssets(string[] importados, string[] borrados, string[] movidos, string[] desde)
        {
            if (importados.Any(r => r.EndsWith("/personaje.json") || r.EndsWith(".fbx")))
                EditorApplication.delayCall += Pendientes;
        }

        static void Pendientes()
        {
            foreach (var guid in AssetDatabase.FindAssets("personaje t:TextAsset"))
            {
                var ruta = AssetDatabase.GUIDToAssetPath(guid);
                if (ruta.EndsWith("/personaje.json")) Terminar(ruta, false);
            }
        }

        [MenuItem("Tools/Map Creator/Volver a importar los personajes")]
        static void VolverAImportar()
        {
            foreach (var guid in AssetDatabase.FindAssets("personaje t:TextAsset"))
            {
                var ruta = AssetDatabase.GUIDToAssetPath(guid);
                if (ruta.EndsWith("/personaje.json")) Terminar(ruta, true);
            }
        }

        public static void Terminar(string rutaManifiesto, bool forzar)
        {
            var m = Leer(rutaManifiesto);
            if (m == null || string.IsNullOrEmpty(m.carpeta)) return;
            var texto = File.ReadAllText(rutaManifiesto);
            var marca = Path.Combine(m.carpeta, Marca);
            if (!forzar && File.Exists(marca) && File.ReadAllText(marca) == texto) return;
            var mi = AssetImporter.GetAtPath(m.fbx) as ModelImporter;
            if (mi == null || AssetDatabase.LoadAssetAtPath<GameObject>(m.fbx) == null) return; // el FBX aún no está: en la próxima carga

            // 0. Si el FBX se importó antes que este script (o con otra configuración), se vuelve a importar como Humanoid con bucles
            if (mi.animationType != ModelImporterAnimationType.Human || forzar)
            {
                mi.animationType = ModelImporterAnimationType.Human;
                mi.avatarSetup = ModelImporterAvatarSetup.CreateFromThisModel;
                mi.SaveAndReimport();
            }

            // 1. Textura de color horneada: sin mipmaps (cada par de triángulos tiene su trocito) y sin repetir
            var tex = string.IsNullOrEmpty(m.textura) ? null : AssetDatabase.LoadAssetAtPath<Texture2D>(m.textura);
            var ti = string.IsNullOrEmpty(m.textura) ? null : AssetImporter.GetAtPath(m.textura) as TextureImporter;
            if (ti != null && (ti.mipmapEnabled || ti.wrapMode != TextureWrapMode.Clamp))
            {
                ti.mipmapEnabled = false;
                ti.wrapMode = TextureWrapMode.Clamp;
                ti.sRGBTexture = true;
                ti.SaveAndReimport();
                tex = AssetDatabase.LoadAssetAtPath<Texture2D>(m.textura);
            }

            // 2. Materiales
            Carpeta(m.carpeta, "Materiales");
            foreach (var mm in m.materiales ?? new PersonajeMaterialV1[0])
            {
                var ruta = m.carpeta + "/Materiales/" + mm.nombre + ".mat";
                var shader = ShaderPara(tex != null, mm.colorDeVertices);
                var mat = AssetDatabase.LoadAssetAtPath<Material>(ruta);
                if (mat == null)
                {
                    mat = new Material(shader);
                    AssetDatabase.CreateAsset(mat, ruta);
                }
                else mat.shader = shader;
                var c = mm.color != null && mm.color.Length == 4 ? new Color(mm.color[0], mm.color[1], mm.color[2], mm.color[3]) : Color.white;
                foreach (var p in new[] { "_BaseColor", "_Color" }) if (mat.HasProperty(p)) mat.SetColor(p, c);
                if (tex != null) foreach (var p in new[] { "_BaseMap", "_MainTex", "_BaseColorMap" }) if (mat.HasProperty(p)) mat.SetTexture(p, tex);
                if (mat.HasProperty("_Metallic")) mat.SetFloat("_Metallic", mm.metal);
                foreach (var p in new[] { "_Glossiness", "_Smoothness" }) if (mat.HasProperty(p)) mat.SetFloat(p, mm.suavidad);
                if (mat.HasProperty("_ColorMode")) mat.SetFloat("_ColorMode", 0); // partículas: multiplicar por el color de vértice
                EditorUtility.SetDirty(mat);
                mi.AddRemap(new AssetImporter.SourceAssetIdentifier(typeof(Material), mm.nombre), mat);
            }
            AssetDatabase.SaveAssets();
            mi.SaveAndReimport();

            // 3. Controlador de animaciones
            var objetos = AssetDatabase.LoadAllAssetsAtPath(m.fbx);
            var clips = objetos.OfType<AnimationClip>().Where(a => !a.name.StartsWith("__preview__")).ToList();
            var avatar = objetos.OfType<Avatar>().FirstOrDefault();
            var rutaCtl = m.carpeta + "/" + m.nombre + ".controller";
            AssetDatabase.DeleteAsset(rutaCtl);
            var ctl = AnimatorController.CreateAnimatorControllerAtPath(rutaCtl);
            ctl.AddParameter("Velocidad", AnimatorControllerParameterType.Float);
            var sm = ctl.layers[0].stateMachine;
            var estados = new Dictionary<string, AnimatorState>();
            foreach (var clip in clips)
            {
                var st = sm.AddState(clip.name);
                st.motion = clip;
                estados[clip.name] = st;
            }
            string ClipDe(string accion)
            {
                var a = (m.mapa_animaciones ?? new AccionAnimacion[0]).FirstOrDefault(x => x.accion == accion);
                return a != null ? a.clip : accion;
            }
            AnimatorState E(string accion) { estados.TryGetValue(ClipDe(accion), out var s); return s; }
            var quieto = E("quieto");
            if (quieto != null) sm.defaultState = quieto;
            void Paso(AnimatorState a, AnimatorState b, AnimatorConditionMode modo, float umbral)
            {
                if (a == null || b == null) return;
                var t = a.AddTransition(b);
                t.hasExitTime = false;
                t.duration = 0.15f;
                t.AddCondition(modo, umbral, "Velocidad");
            }
            Paso(quieto, E("caminar"), AnimatorConditionMode.Greater, 0.1f);
            Paso(E("caminar"), quieto, AnimatorConditionMode.Less, 0.1f);
            Paso(E("caminar"), E("correr"), AnimatorConditionMode.Greater, 2.5f);
            Paso(E("correr"), E("caminar"), AnimatorConditionMode.Less, 2.5f);
            foreach (var accion in UnaVez)
            {
                var st = E(accion);
                if (st == null) continue;
                var disparador = char.ToUpper(accion[0]) + accion.Substring(1);
                if (ctl.parameters.All(p => p.name != disparador)) ctl.AddParameter(disparador, AnimatorControllerParameterType.Trigger);
                var t = sm.AddAnyStateTransition(st);
                t.hasExitTime = false;
                t.duration = 0.1f;
                t.canTransitionToSelf = false;
                t.AddCondition(AnimatorConditionMode.If, 0, disparador);
                if (accion != "morir" && quieto != null)
                {
                    var vuelta = st.AddTransition(quieto);
                    vuelta.hasExitTime = true;
                    vuelta.exitTime = 0.9f;
                    vuelta.duration = 0.15f;
                }
            }
            EditorUtility.SetDirty(ctl);

            // 4. Prefab con Animator y los datos de juego
            var modelo = AssetDatabase.LoadAssetAtPath<GameObject>(m.fbx);
            var inst = (GameObject)PrefabUtility.InstantiatePrefab(modelo);
            PrefabUtility.UnpackPrefabInstance(inst, PrefabUnpackMode.Completely, InteractionMode.AutomatedAction);
            inst.name = m.nombre;
            var an = inst.GetComponent<Animator>();
            if (an == null) an = inst.AddComponent<Animator>(); // sin «??»: Unity devuelve nulos falsos
            an.runtimeAnimatorController = ctl;
            if (avatar != null) an.avatar = avatar;
            an.applyRootMotion = false;
            var datos = inst.GetComponent<MapCreatorPersonaje>();
            if (datos == null) datos = inst.AddComponent<MapCreatorPersonaje>();
            var j = m.juego ?? new PersonajeJuegoV1();
            datos.rol = string.IsNullOrEmpty(j.rol) ? "npc" : j.rol;
            datos.clase = j.clase;
            datos.vidaMaxima = j.vida > 0 ? j.vida : 100;
            datos.vida = datos.vidaMaxima;
            datos.altura = m.altura;
            datos.animaciones = m.mapa_animaciones ?? new AccionAnimacion[0];
            Carpeta(m.carpeta, "Prefabs");
            PrefabUtility.SaveAsPrefabAsset(inst, m.carpeta + "/Prefabs/" + m.nombre + ".prefab");
            Object.DestroyImmediate(inst);

            File.WriteAllText(marca, texto);
            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();
            var t0 = m.triangulos != null && m.triangulos.Length > 0 ? m.triangulos[0] : 0;
            Debug.Log("Map Creator: personaje «" + m.nombre + "» listo (" + t0 + " triángulos, " + clips.Count + " animaciones) en " + m.carpeta + "/Prefabs.");
        }

        // Lit del pipeline con la textura; sin textura y con color de vértice, uno que lo multiplique (nunca blanco)
        static Shader ShaderPara(bool hayTextura, bool colorDeVertices)
        {
            var rp = GraphicsSettings.currentRenderPipeline;
            var lit = rp != null && rp.defaultShader != null ? rp.defaultShader : Shader.Find("Standard");
            if (hayTextura || !colorDeVertices) return lit;
            var nombre = rp == null ? "Particles/Standard Surface" : rp.GetType().Name.Contains("Universal") ? "Universal Render Pipeline/Particles/Lit" : null;
            var s = nombre != null ? Shader.Find(nombre) : null;
            return s != null ? s : lit;
        }

        static void Carpeta(string padre, string nombre)
        {
            if (!AssetDatabase.IsValidFolder(padre + "/" + nombre)) AssetDatabase.CreateFolder(padre, nombre);
        }
    }
}
#endif
