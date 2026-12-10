// Map Creator: datos de un objeto del editor, para leerlos desde tus scripts:
//   var d = GetComponent<MapCreator.MapCreatorDatos>();
//   if (d.juego.rol == "enemigo") vida = d.juego.vida;          // datos de juego ya en campos
//   JsonUtility.FromJson<TuClase>(d.json);                      // todo lo del editor (comportamientos, propiedades…)
// posicion y giroY están en ejes de Unity; d.json (oo_doc.datos) sigue en los del editor (x de Unity = −x del editor).
using UnityEngine;

namespace MapCreator
{
    [System.Serializable]
    public class JuegoMC
    {
        // enemigo, jefe, llave, puerta, cofre, inicio, objetivo_final, portal, aparicion_enemigos (vacío: no es de juego)
        public string rol;
        public string clase;
        public float vida = -1;            // −1: no se sabe
        public string comportamiento;      // patrulla, guardia, persigue, quieto
        public int llave = -1;             // número de la llave que es
        public int requiere_llave = -1;    // llave que hace falta para abrirlo
        public int activa_con_llave = -1;  // llave que lo activa o lo suelta al tomarla
        public string apertura;            // puertas: abierta, llave, tecla, auto, evento
        public bool abierta;
    }

    public class MapCreatorDatos : MonoBehaviour
    {
        public string nombreCompleto;
        public Vector3 posicion;
        public float giroY;
        [Tooltip("Pendiente del terreno debajo (grados); −1 si no está sobre el terreno")]
        public float pendiente = -1;
        public bool conJuego;
        public JuegoMC juego = new JuegoMC();
        [TextArea(2, 12)]
        public string json;
    }
}
