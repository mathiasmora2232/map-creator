// Map Creator: datos de juego de un personaje exportado (rol, clase, vida, altura y qué animación usa cada acción).
// Lo pone MapCreatorPersonajes_vN.cs en el prefab del personaje. Entre versiones solo se le añaden campos (nunca se quitan ni se
// renombran): así un prefab de un paquete viejo sigue funcionando con este archivo nuevo.
using UnityEngine;

namespace MapCreator
{
    /// <summary>Una acción del juego («atacar») y el clip que la hace («lanzar_hechizo»).</summary>
    [System.Serializable]
    public class AccionAnimacion
    {
        public string accion;
        public string clip;
    }

    public class MapCreatorPersonaje : MonoBehaviour
    {
        [Tooltip("npc, enemigo, jefe, aliado o jugador")]
        public string rol = "npc";
        public string clase;
        public float vida = 100;
        public float vidaMaxima = 100;
        [Tooltip("Altura en metros (pies en y = 0)")]
        public float altura;
        public AccionAnimacion[] animaciones = new AccionAnimacion[0];

        /// <summary>Clip de una acción (quieto, caminar, correr, atacar, golpeado, morir…), o la misma acción si no está en el mapa.</summary>
        public string Clip(string accion)
        {
            foreach (var a in animaciones)
                if (a != null && a.accion == accion) return a.clip;
            return accion;
        }

        /// <summary>Pasa a la animación de esa acción (estado del Animator con el nombre del clip).</summary>
        public void Reproducir(string accion, float transicion = 0.1f)
        {
            var an = GetComponent<Animator>();
            if (an != null) an.CrossFadeInFixedTime(Clip(accion), transicion);
        }

        /// <summary>Resta vida; reproduce «golpeado» o «morir». Devuelve true si murió.</summary>
        public bool RecibirDano(float dano)
        {
            if (vida <= 0) return true;
            vida = Mathf.Max(0, vida - dano);
            Reproducir(vida <= 0 ? "morir" : "golpeado");
            return vida <= 0;
        }
    }
}
