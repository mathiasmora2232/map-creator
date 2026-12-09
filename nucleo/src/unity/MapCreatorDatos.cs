// Map Creator: datos de un objeto del editor (comportamientos y propiedades, en JSON), para leerlos desde tus scripts:
//   var datos = GetComponent<MapCreator.MapCreatorDatos>(); JsonUtility.FromJson<TuClase>(datos.json);
using UnityEngine;

namespace MapCreator
{
    public class MapCreatorDatos : MonoBehaviour
    {
        [TextArea(2, 12)]
        public string json;
    }
}
