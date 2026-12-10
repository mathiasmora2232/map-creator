// Map Creator: datos de un objeto del editor, para leerlos desde tus scripts:
//   var d = GetComponent<MapCreator.MapCreatorDatos>();
//   if (d.juego.rol == "enemigo") vida = d.juego.vida;          // datos de juego ya en campos
//   JsonUtility.FromJson<TuClase>(d.json);                      // todo lo del editor (comportamientos, propiedades…)
// posicion y giroY están en ejes de Unity; d.json (oo_doc.datos) sigue en los del editor (x de Unity = x del editor, z de Unity = −z del editor).
// Utilizables (armas, vehículos, herramientas, llaves, consumibles, recogibles):
//   var u = GetComponent<MapCreator.MapCreatorUtilizable>();
//   if (u != null && u.datos.clase == "arma") { dano = u.datos.dano; boca = u.disparo; }   // marcadores Agarre, Disparo, Asiento_1…
// Efectos (estelas, luces, partículas, decals, niebla, postprocesado): cada uno lleva MapCreatorEfecto con todos sus datos.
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

    [System.Serializable]
    public class PuntoMC
    {
        public float[] p;
    }

    [System.Serializable]
    public class RuedaMC
    {
        public float[] p;
        public float radio = 0.35f;
        public bool motriz;
        public bool gira;
    }

    // Todos los campos de todas las clases (docs/DISENO_UTILIZABLES_EFECTOS.md); cada clase usa los suyos. Puntos en ejes de Unity,
    // propios del objeto (desde su base, sin su giro).
    [System.Serializable]
    public class UtilizableMC
    {
        public string clase;               // arma, vehiculo, herramienta, llave, consumible, recogible
        public string tipo;                // arma: cuerpo, pistola, rifle…; vehículo: coche, moto…; recogible: moneda, gema…
        public float dano;
        public float cadencia;             // ataques por segundo
        public int municion = -1;          // −1: infinita
        public int cargador;
        public float recarga;
        public float alcance;
        public string proyectil;
        public float[] agarre;
        public float[] disparo;
        public bool estela;
        public float velocidad;            // km/h
        public float aceleracion;          // m/s²
        public PuntoMC[] asientos;         // el primero es el del conductor
        public PuntoMC[] entradas;
        public RuedaMC[] ruedas;
        public float[] camara;
        public float[] camara_mira;
        public string uso;                 // herramienta: abrir, cortar, cavar…
        public int durabilidad = -1;
        public int numero = -1;            // llave
        public string abre;
        public string efecto;              // consumible: vida, energia, municion…
        public float cantidad;
        public float duracion;
        public float valor;
        public bool apilable;
        public int max_pila = 1;
        public float peso;
        public bool recoger;
    }

    [System.Serializable]
    public class EfectoMC
    {
        public string clase;               // estela, luz, foco, area, particulas, decal, niebla, postpro
        public string nombre;
        public string ruta;                // objeto al que va pegado (componente)
        public bool componente;
        public float[] posicion;
        public float giroY;
        public float[] direccion;
        public float[] caja;
        public string color;
        public string color_fin;
        public float intensidad;
        public float alcance;
        public float angulo;
        public float inclinacion;
        public bool sombras;
        public bool doble;
        public float ancho_inicio;
        public float ancho_fin;
        public float duracion;
        public float brillo;
        public string preset;
        public float tasa;
        public float vida;
        public float velocidad;
        public float tamano;
        public float gravedad;
        public bool bucle;
        public string imagen;
        public float opacidad;
        public float densidad;
        public float suave;
        public bool @global;
        public float prioridad;
        public float bloom;
        public float bloom_umbral;
        public float exposicion;
        public float contraste;
        public float saturacion;
        public float temperatura;
        public string tinte;
        public float vineta;
        public float enfoque;
        public float desenfoque;
        public float oclusion;
    }

    public class MapCreatorUtilizable : MonoBehaviour
    {
        public UtilizableMC datos = new UtilizableMC();
        public Transform agarre;
        public Transform disparo;
        public Transform camara;
        public Transform camaraMira;
        public Transform[] asientos;
        public Transform[] entradas;
        public Transform[] ruedas;
    }

    public class MapCreatorEfecto : MonoBehaviour
    {
        public EfectoMC datos = new EfectoMC();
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
