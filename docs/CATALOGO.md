# Inventario del catálogo de fábrica

Generado con `node editor/pruebas/prueba_catalogo_nav.mjs` (capturas de antes y después, mismo encuadre). «Piezas» cuenta cajas, cilindros y esferas
del modelo; «Tri.» son los triángulos que dibuja. Prioridad: **A** = muy usado y primitivo (rehecho), **B** = mejorado con acabados, **C** = ya estaba bien.

Versiones: los modelos v2 se eligen con `datos.mv = 2`. Lo ya colocado sigue en v1 hasta «Actualizar al modelo nuevo» (inspector) o «Actualizar todo el mapa»; misma huella y colisión.

## oficina

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `silla` | Silla de oficina | Detallada. | 18 → 18 | 1472 → 1472 | C | v2: cantos suaves |
| `mesa` | Mesa | Primitiva: cajas sin detalle. | 5 → 13 | 1580 → 216 | A | v2 nueva (piezas, cantos y PBR) |
| `escritorio` | Escritorio | Primitiva: cajas sin detalle. | 5 → 16 | 1664 → 408 | A | v2 nueva (piezas, cantos y PBR) |
| `computador` | Computador | Primitiva: cajas sin detalle. | 5 → 5 | 168 → 480 | B | v2: cantos suaves |
| `archivador` | Archivador metálico | Media. | 9 → 22 | 300 → 536 | A | v2 nueva (piezas, cantos y PBR) |
| `estanteria` | Estantería | Media. | 10 → 82 | 444 → 1104 | A | v2 nueva (piezas, cantos y PBR) |
| `sofa` | Sofá | Detallada. | 14 → 16 | 800 → 600 | A | v2 nueva (piezas, cantos y PBR) |
| `pizarra` | Pizarra | Primitiva: cajas sin detalle. | 3 → 3 | 836 → 636 | B | v2: cantos suaves |
| `dispensador` | Dispensador de agua | Primitiva: cajas sin detalle. | 5 → 5 | 940 → 740 | B | v2: cantos suaves |
| `planta_maceta` | Planta en maceta | Primitiva: cajas sin detalle. | 4 → 11 | 1556 → 2108 | A | v2 nueva (piezas, cantos y PBR) |
| `escritorio_pc` | Escritorio con monitores y teclado | Detallada. | 24 → 24 | 2244 → 596 | C | v2: cantos suaves |
| `monitor` | Monitor | Primitiva: cajas sin detalle. | 4 → 4 | 216 → 644 | B | v2: cantos suaves |
| `telefono` | Teléfono de escritorio | Primitiva: cajas sin detalle. | 4 → 4 | 264 → 692 | B | v2: cantos suaves |
| `taza` | Taza | Primitiva: cajas sin detalle. | 3 → 3 | 388 → 292 | B | v2: cantos suaves |
| `disco_duro` | Disco duro externo | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 436 → 316 | B | v2: cantos suaves |
| `impresora` | Impresora | Primitiva: cajas sin detalle. | 5 → 5 | 496 → 376 | B | v2: cantos suaves |
| `fotocopiadora` | Fotocopiadora multifunción | Media. | 9 → 9 | 604 → 484 | B | v2: cantos suaves |
| `armario` | Armario rodante con cajones | Media. | 6 → 13 | 664 → 412 | A | v2 nueva (piezas, cantos y PBR) |
| `reloj_pared` | Reloj de pared | Media. | 10 → 10 | 904 → 664 | B | v2: cantos suaves |
| `ventilador` | Ventilador de pie | Media. | 11 → 11 | 608 → 1104 | B | v2: cantos suaves |
| `split` | Aire acondicionado split (interior) | Media. | 8 → 8 | 704 → 1200 | B | v2: cantos suaves |
| `condensadora` | Aire acondicionado (unidad exterior) | Detallada. | 17 → 17 | 1084 → 1580 | C | v2: cantos suaves |

## exterior

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `banca` | Banca | Media. | 6 → 19 | 1628 → 2288 | A | v2 nueva (piezas, cantos y PBR) |
| `tacho` | Tacho de basura | MUY PRIMITIVA: una o dos formas. | 2 → 7 | 556 → 444 | A | v2 nueva (piezas, cantos y PBR) |
| `macetero` | Macetero | MUY PRIMITIVA: una o dos formas. | 2 → 6 | 820 → 1260 | A | v2 nueva (piezas, cantos y PBR) |
| `toldo` | Toldo | Primitiva: cajas sin detalle. | 5 → 37 | 1056 → 1092 | A | v2 nueva (piezas, cantos y PBR) |
| `caseta` | Caseta de guardia | Primitiva: cajas sin detalle. | 4 → 18 | 1104 → 380 | A | v2 nueva (piezas, cantos y PBR) |
| `reductor` | Reductor de velocidad | Media. | 7 → 7 | 252 → 684 | B | v2: cantos suaves |
| `poste_electrico` | Poste eléctrico de hormigón | Media. | 12 → 12 | 1632 → 1800 | B | v2: cantos suaves |
| `bolardo` | Bolardo | Primitiva: cajas sin detalle. | 5 → 5 | 2108 → 2276 | B | v2: cantos suaves |
| `contenedor_basura` | Contenedor de basura | Media. | 11 → 11 | 2460 → 2628 | B | v2: cantos suaves |
| `tachos_reciclaje` | Tachos de reciclaje (3) | Detallada. | 34 → 34 | 3792 → 3960 | C | v2: cantos suaves |
| `trailer_caja` | Tráiler de caja blanco | Detallada. | 16 → 16 | 4292 → 4460 | C | v2: cantos suaves |

## comedor

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `mesa_marmol` | Mesa de mármol con bancas | Detallada. | 17 → 11 | 444 → 204 | A | v2 nueva (piezas, cantos y PBR) |
| `microondas` | Microondas | Media. | 9 → 9 | 1192 → 276 | B | v2: cantos suaves |
| `refrigeradora` | Refrigeradora | Media. | 7 → 11 | 252 → 496 | A | v2 nueva (piezas, cantos y PBR) |
| `meson_cocina` | Mesón de cocina con lavaplatos | Detallada. | 15 → 23 | 476 → 992 | A | v2 nueva (piezas, cantos y PBR) |
| `cafetera` | Cafetera | Media. | 6 → 6 | 636 → 824 | B | v2: cantos suaves |

## vehiculos

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `sedan` | Sedán | Media. | 11 → 34 | 1412 → 1032 | A | v2 nueva (piezas, cantos y PBR) |
| `suv` | SUV | Media. | 11 → 34 | 1720 → 1992 | A | v2 nueva (piezas, cantos y PBR) |
| `pickup` | Pickup | Media. | 12 → 38 | 488 → 2976 | A | v2 nueva (piezas, cantos y PBR) |
| `camion` | Camión | Media. | 12 → 49 | 896 → 4356 | A | v2 nueva (piezas, cantos y PBR) |
| `trailer` | Tráiler | Media. | 12 → 12 | 1304 → 4788 | C | sin cambios |
| `montacargas` | Montacargas | Detallada. | 26 → 26 | 2252 → 5760 | C | v2: cantos suaves |
| `hatchback` | Hatchback | Media. | 11 → 34 | 476 → 1604 | A | v2 nueva (piezas, cantos y PBR) |
| `camion_jabas` | Camión de jabas | Detallada. | 55 → 55 | 1400 → 2528 | C | v2: cantos suaves |

## industrial

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `contenedor20` | Contenedor 20 pies | Detallada. | 28 → 28 | 2588 → 504 | C | sin cambios |
| `contenedor40` | Contenedor 40 pies | Detallada. | 48 → 48 | 3164 → 1080 | C | sin cambios |
| `tarima` | Tarima (palé) | Detallada. | 17 → 22 | 3368 → 1344 | A | v2 nueva (piezas, cantos y PBR) |
| `barril` | Tambor metálico | Primitiva: cajas sin detalle. | 4 → 7 | 3592 → 1736 | A | v2 nueva (piezas, cantos y PBR) |
| `caja_madera` | Caja de madera | Primitiva: cajas sin detalle. | 3 → 15 | 204 → 1916 | A | v2 nueva (piezas, cantos y PBR) |
| `rack` | Estantería industrial (rack) | Detallada. | 19 → 19 | 432 → 2144 | C | v2: cantos suaves |
| `tanque` | Tanque | Media. | 6 → 20 | 592 → 824 | A | v2 nueva (piezas, cantos y PBR) |
| `pale_sacos` | Palé con sacos | Detallada. | 29 → 29 | 4040 → 4244 | C | v2: cantos suaves |
| `pale_cajas` | Palé con cajas embaladas | Detallada. | 34 → 34 | 576 → 4652 | C | v2: cantos suaves |
| `caja_carton` | Caja de cartón | Primitiva: cajas sin detalle. | 3 → 3 | 612 → 4688 | B | v2: cantos suaves |
| `transpaleta` | Transpaleta (estoca) | Media. | 10 → 10 | 952 → 5028 | B | v2: cantos suaves |
| `estanteria_metalica` | Estantería metálica | Detallada. | 14 → 14 | 1120 → 336 | C | v2: cantos suaves |
| `tambor_quimicos` | Tambor de químicos (220 L) | Media. | 8 → 8 | 528 → 696 | B | v2: cantos suaves |
| `ibc` | Contenedor IBC (1000 L) | Detallada. | 36 → 36 | 1048 → 1216 | C | v2: cantos suaves |

## senalizacion

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `cartel` | Cartel / texto | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 606 → 838 | C | sin cambios |
| `cartel_salida` | Señal de salida | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 618 → 182 | C | sin cambios |
| `cartel_extintor` | Señal de extintor | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 630 → 194 | C | sin cambios |
| `cartel_bano` | Letrero de baño (azul) | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 642 → 206 | C | sin cambios |
| `cartel_peligro` | Señal de peligro | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 654 → 218 | C | sin cambios |
| `cartel_flecha` | Flecha | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 194 → 230 | C | sin cambios |
| `cartel_pie` | Cartel de pie | Primitiva: cajas sin detalle. | 5 → 5 | 320 → 356 | C | sin cambios |
| `texto_suelto` | Letras sueltas en la pared | MUY PRIMITIVA: una o dos formas. | 1 → 1 | 318 → 354 | C | sin cambios |
| `letrero` | Letrero con texto | Primitiva: cajas sin detalle. | 4 → 4 | 442 → 294 | B | v2: cantos suaves |
| `senal_pare` | Señal de pare | Primitiva: cajas sin detalle. | 3 → 3 | 554 → 406 | B | v2: cantos suaves |
| `pluma` | Pluma de acceso | Media. | 7 → 7 | 336 → 768 | B | v2: cantos suaves |

## seguridad

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `cono` | Cono de tránsito | Media. | 8 → 7 | 956 → 516 | A | v2 nueva (piezas, cantos y PBR) |
| `valla` | Barrera de concreto | Primitiva: cajas sin detalle. | 3 → 7 | 992 → 600 | A | v2 nueva (piezas, cantos y PBR) |
| `extintor` | Extintor con tablero | Detallada. | 21 → 21 | 776 → 640 | C | v2: cantos suaves |
| `gabinete_incendios` | Gabinete contra incendios | Media. | 8 → 8 | 862 → 726 | B | v2: cantos suaves |
| `botiquin` | Botiquín de primeros auxilios | Media. | 6 → 6 | 934 → 786 | B | v2: cantos suaves |
| `hidrante` | Hidrante (boca de incendio) | Media. | 10 → 10 | 1700 → 1540 | B | v2: cantos suaves |
| `caballete` | Caballete rayado | Media. | 11 → 11 | 1832 → 1672 | B | v2: cantos suaves |
| `barrera_rayada` | Barrera rayada | Detallada. | 13 → 13 | 1988 → 1828 | C | v2: cantos suaves |
| `piso_mojado` | Señal de piso mojado | Primitiva: cajas sin detalle. | 5 → 5 | 2038 → 374 | B | v2: cantos suaves |
| `camara_seguridad` | Cámara de seguridad | Primitiva: cajas sin detalle. | 5 → 5 | 272 → 476 | B | v2: cantos suaves |
| `luz_emergencia` | Luz de emergencia | Primitiva: cajas sin detalle. | 5 → 5 | 812 → 1016 | B | v2: cantos suaves |

## iluminacion

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `farola` | Farola | Primitiva: cajas sin detalle. | 4 → 4 | 712 → 1144 | C | sin cambios |
| `luz` | Luz | MUY PRIMITIVA: una o dos formas. | 1 → 1 | 420 → 396 | C | sin cambios |
| `reflector` | Reflector | Primitiva: cajas sin detalle. | 3 → 3 | 740 → 716 | B | v2: cantos suaves |

## naturaleza

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `arbol` | Árbol | MUY PRIMITIVA: una o dos formas. | 2 → 13 | 476 → 2440 | A | v2 nueva (piezas, cantos y PBR) |
| `palmera` | Palmera | Media. | 8 → 49 | 856 → 2088 | A | v2 nueva (piezas, cantos y PBR) |
| `arbusto` | Arbusto | MUY PRIMITIVA: una o dos formas. | 1 → 7 | 1108 → 3852 | A | v2 nueva (piezas, cantos y PBR) |
| `roca` | Roca | MUY PRIMITIVA: una o dos formas. | 1 → 3 | 420 → 900 | A | v2 nueva (piezas, cantos y PBR) |
| `proc_arbol_proc` | Árbol | Detallada. | 17 → 17 | 5624 → 3340 | C | v2: cantos suaves y follaje/corteza PBR |
| `proc_palmera_proc` | Palmera | Detallada. | 31 → 31 | 2092 → 2092 | C | v2: cantos suaves y follaje/corteza PBR |
| `proc_arbusto_proc` | Arbusto | Media. | 8 → 8 | 4108 → 4108 | B | v2: cantos suaves y follaje/corteza PBR |
| `proc_maceta_proc` | Maceta | Primitiva: cajas sin detalle. | 5 → 5 | 4780 → 4780 | B | v2: cantos suaves y follaje/corteza PBR |
| `proc_jardinera` | Jardinera | Media. | 9 → 9 | 5848 → 5848 | B | v2: cantos suaves |
| `proc_roca_proc` | Roca | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 6352 → 6352 | B | v2: cantos suaves y follaje/corteza PBR |
| `proc_tronco_proc` | Tronco | Primitiva: cajas sin detalle. | 5 → 5 | 6544 → 6544 | B | v2: cantos suaves y follaje/corteza PBR |

## bar

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `botella_pilsener` | Botella de Pilsener (600 ml) | Media. | 8 → 8 | 868 → 568 | B | v2: cantos suaves |
| `botella_club` | Botella de Club (600 ml) | Media. | 8 → 8 | 1316 → 1040 | B | v2: cantos suaves |
| `botella_paulaner` | Botella de Paulaner (330 ml) | Media. | 8 → 8 | 1764 → 1488 | B | v2: cantos suaves |
| `lata_pilsener` | Lata de Pilsener (355 ml) | Primitiva: cajas sin detalle. | 4 → 4 | 1988 → 1712 | B | v2: cantos suaves |
| `lata_club` | Lata de Club (355 ml) | Primitiva: cajas sin detalle. | 4 → 4 | 2212 → 1936 | B | v2: cantos suaves |
| `lata_paulaner` | Lata de Paulaner (500 ml) | Primitiva: cajas sin detalle. | 4 → 4 | 2436 → 2184 | B | v2: cantos suaves |
| `sixpack_pilsener` | Six pack de Pilsener (latas) | Detallada. | 25 → 25 | 1524 → 3540 | C | v2: cantos suaves |
| `sixpack_club` | Six pack de Club (botellas) | Detallada. | 52 → 52 | 4260 → 6276 | C | v2: cantos suaves |
| `jaba_pilsener` | Jaba de Pilsener (12 × 600 ml) | Detallada. | 110 → 110 | 9804 → 5712 | C | v2: cantos suaves |
| `jaba_club` | Jaba de Club (12 × 600 ml) | Detallada. | 110 → 110 | 15348 → 11256 | C | v2: cantos suaves |
| `pila_jabas` | Pila de jabas vacías (5) | Detallada. | 70 → 70 | 16188 → 12096 | C | v2: cantos suaves |
| `barril_cerveza` | Barril de cerveza (50 L) | Media. | 8 → 8 | 16548 → 12456 | B | v2: cantos suaves |
| `nevera_bebidas` | Nevera de bebidas con puerta de vidrio | Detallada. | 148 → 148 | 23946 → 19854 | C | v2: cantos suaves |
| `cooler` | Cooler (hielera) | Media. | 7 → 7 | 24028 → 19936 | B | v2: cantos suaves |
| `mesa_bar` | Mesa alta de bar | Primitiva: cajas sin detalle. | 5 → 5 | 448 → 20216 | B | v2: cantos suaves |
| `taburete` | Taburete de bar | Primitiva: cajas sin detalle. | 5 → 5 | 728 → 704 | B | v2: cantos suaves |
| `barra_bar` | Barra de bar | Media. | 10 → 10 | 892 → 868 | B | v2: cantos suaves |
| `vaso_cerveza` | Vaso de cerveza | Primitiva: cajas sin detalle. | 3 → 3 | 1060 → 1036 | B | v2: cantos suaves |
| `bandeja_vasos` | Bandeja con vasos | Detallada. | 13 → 13 | 1744 → 1720 | C | v2: cantos suaves |
| `mesa_plastica` | Mesa plástica (Pilsener) | Media. | 7 → 7 | 1818 → 1794 | B | v2: cantos suaves |
| `silla_plastica` | Silla plástica | Media. | 8 → 8 | 1912 → 1888 | B | v2: cantos suaves |

## utilizables

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `utilizable_espada` | Espada | Primitiva: cajas sin detalle. | 4 → 4 | 1688 → 2816 | C | sin cambios |
| `utilizable_hacha` | Hacha | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 1756 → 2884 | C | sin cambios |
| `utilizable_pistola` | Pistola | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 1780 → 2908 | C | sin cambios |
| `utilizable_rifle` | Rifle | Primitiva: cajas sin detalle. | 4 → 4 | 1872 → 3000 | C | sin cambios |
| `utilizable_escopeta` | Escopeta | Primitiva: cajas sin detalle. | 4 → 4 | 1964 → 3092 | C | sin cambios |
| `utilizable_arco` | Arco | Primitiva: cajas sin detalle. | 4 → 4 | 2012 → 216 | C | sin cambios |
| `utilizable_baston_magico` | Bastón mágico | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 476 → 524 | C | sin cambios |
| `utilizable_martillo` | Martillo | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 544 → 592 | C | sin cambios |
| `utilizable_pico` | Pico | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 612 → 660 | C | sin cambios |
| `utilizable_linterna` | Linterna | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 724 → 772 | C | sin cambios |
| `utilizable_llave` | Llave | Primitiva: cajas sin detalle. | 3 → 3 | 804 → 852 | C | sin cambios |
| `utilizable_botiquin` | Botiquín | Primitiva: cajas sin detalle. | 3 → 3 | 852 → 888 | C | sin cambios |
| `utilizable_pocion` | Poción | Primitiva: cajas sin detalle. | 3 → 3 | 1228 → 532 | C | sin cambios |
| `utilizable_comida` | Comida | MUY PRIMITIVA: una o dos formas. | 1 → 1 | 1480 → 784 | C | sin cambios |
| `utilizable_municion` | Caja de munición | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 216 → 808 | C | sin cambios |
| `utilizable_moneda` | Moneda | MUY PRIMITIVA: una o dos formas. | 1 → 1 | 272 → 864 | C | sin cambios |
| `utilizable_gema` | Gema | MUY PRIMITIVA: una o dos formas. | 1 → 1 | 524 → 1116 | C | sin cambios |
| `utilizable_documento` | Documento | MUY PRIMITIVA: una o dos formas. | 1 → 1 | 536 → 1128 | C | sin cambios |
| `utilizable_coche` | Coche conducible | Media. | 11 → 11 | 844 → 1436 | C | sin cambios |
| `utilizable_moto` | Moto | Media. | 6 → 6 | 980 → 1596 | C | sin cambios |
| `utilizable_barca` | Barca | Media. | 6 → 6 | 1052 → 240 | C | sin cambios |

## estructura

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `proc_columna_cuadrada` | Columna cuadrada | Primitiva: cajas sin detalle. | 3 → 3 | 1088 → 276 | B | v2: cantos suaves |
| `proc_columna_redonda` | Columna redonda | Primitiva: cajas sin detalle. | 5 → 5 | 360 → 468 | B | v2: cantos suaves |
| `proc_viga` | Viga | MUY PRIMITIVA: una o dos formas. | 1 → 1 | 372 → 480 | B | v2: cantos suaves |
| `proc_losa` | Losa | MUY PRIMITIVA: una o dos formas. | 1 → 1 | 384 → 492 | B | v2: cantos suaves |
| `proc_marquesina` | Marquesina | Media. | 7 → 7 | 468 → 576 | B | v2: cantos suaves |
| `proc_balcon` | Balcón | Detallada. | 19 → 19 | 688 → 796 | C | v2: cantos suaves |
| `est_fundacion` | Fundación 4 × 4 m | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 1272 → 1272 | C | sin cambios |
| `est_fundacion_alta` | Fundación elevada 6 × 5 m | Media. | 6 → 6 | 1392 → 1392 | C | sin cambios |
| `est_plat_tarima` | Plataforma: tarima | Media. | 6 → 6 | 876 → 876 | C | sin cambios |
| `est_plat_terraza` | Plataforma: terraza | Detallada. | 21 → 21 | 768 → 924 | C | sin cambios |
| `est_plat_escenario` | Plataforma: escenario | Media. | 6 → 6 | 432 → 432 | C | sin cambios |
| `est_plat_muelle` | Plataforma: muelle de carga | Media. | 8 → 8 | 336 → 336 | C | sin cambios |
| `est_plat_anden` | Plataforma: andén | Media. | 7 → 7 | 288 → 288 | C | sin cambios |
| `est_plat_acera` | Plataforma: acera elevada | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 144 → 180 | C | sin cambios |
| `est_plat_bordillo` | Plataforma: bordillo | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 144 → 192 | C | sin cambios |
| `est_plat_industrial` | Plataforma: plataforma industrial (columnas) | Detallada. | 48 → 48 | 936 → 984 | C | sin cambios |
| `est_plat_pilotes` | Plataforma: plataforma sobre pilotes | Detallada. | 34 → 34 | 936 → 960 | C | sin cambios |
| `est_escalera` | Escalera recta (2,8 m) | MUY PRIMITIVA: una o dos formas. | 1 → 1 | 276 → 276 | C | sin cambios |
| `est_escalera_desc` | Escalera con descanso (3,2 m) | MUY PRIMITIVA: una o dos formas. | 1 → 1 | 292 → 316 | C | sin cambios |
| `est_escalera_l` | Escalera en L (2,8 m) | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 304 → 304 | C | sin cambios |
| `est_escalera_zanca` | Escalera metálica de zancas | Detallada. | 19 → 19 | 396 → 396 | C | sin cambios |
| `est_escalones` | Escalones (3 peldaños) | MUY PRIMITIVA: una o dos formas. | 1 → 1 | 424 → 424 | C | sin cambios |
| `est_rampa` | Rampa accesible (8 %) | Detallada. | 19 → 19 | 620 → 620 | C | sin cambios |
| `est_rampa_carga` | Rampa de carga (12 %) | Primitiva: cajas sin detalle. | 3 → 3 | 620 → 620 | C | sin cambios |
| `est_baranda_tubos` | Baranda de tubos | Media. | 6 → 6 | 660 → 660 | C | sin cambios |
| `est_baranda_vidrio` | Baranda de vidrio | Primitiva: cajas sin detalle. | 5 → 5 | 720 → 720 | C | sin cambios |
| `est_baranda_barrotes` | Baranda de barrotes | Detallada. | 29 → 29 | 1068 → 1068 | C | sin cambios |
| `est_baranda_reja` | Reja baja | Detallada. | 41 → 41 | 2088 → 1188 | C | sin cambios |
| `est_baranda_pretil` | Pretil de obra | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 1212 → 1212 | C | sin cambios |

## urbanismo

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `proc_carretera_recta` | Carretera recta | Primitiva: cajas sin detalle. | 5 → 5 | 732 → 840 | B | v2: cantos suaves |
| `proc_carretera_curva` | Carretera en curva | Primitiva: cajas sin detalle. | 5 → 5 | 1200 → 708 | B | v2: cantos suaves |
| `proc_interseccion` | Intersección | Detallada. | 41 → 41 | 1248 → 744 | C | v2: cantos suaves |
| `proc_acera` | Acera con bordillo | Media. | 8 → 8 | 264 → 840 | B | v2: cantos suaves |
| `proc_parqueo` | Plazas de parqueo | Detallada. | 17 → 17 | 458 → 1046 | C | v2: cantos suaves |
| `proc_flecha_vial` | Flecha vial | MUY PRIMITIVA: una o dos formas. | 1 → 1 | 468 → 1056 | B | v2: cantos suaves |
| `proc_senal_vial` | Señal vial | Primitiva: cajas sin detalle. | 3 → 3 | 530 → 1106 | B | v2: cantos suaves |
| `proc_semaforo` | Semáforo | Media. | 9 → 9 | 1416 → 1992 | B | v2: cantos suaves |
| `proc_tope_vial` | Tope (reductor) | Primitiva: cajas sin detalle. | 4 → 4 | 1640 → 2216 | B | v2: cantos suaves |
| `proc_cuneta` | Cuneta | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 1676 → 428 | B | v2: cantos suaves |
| `proc_alcantarilla` | Alcantarilla (tapa) | Media. | 8 → 8 | 1924 → 676 | B | v2: cantos suaves |
| `proc_rejilla_drenaje` | Rejilla de drenaje | Detallada. | 16 → 16 | 632 → 868 | C | v2: cantos suaves |
| `proc_poste_luz` | Poste eléctrico | Media. | 11 → 11 | 1216 → 1440 | B | v2: cantos suaves |
| `proc_luminaria` | Luminaria | Media. | 7 → 7 | 1660 → 1896 | B | v2: cantos suaves |

## equipos

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `proc_contenedor_maritimo` | Contenedor marítimo | Detallada. | 28 → 28 | 1996 → 2232 | C | v2: cantos suaves |
| `proc_tanque_ind` | Tanque industrial | Detallada. | 32 → 32 | 2972 → 3208 | C | v2: cantos suaves |
| `proc_generador` | Generador eléctrico | Detallada. | 19 → 19 | 3278 → 474 | C | v2: cantos suaves |
| `proc_transformador` | Transformador | Media. | 6 → 6 | 3338 → 534 | B | v2: cantos suaves |
| `proc_tuberia` | Tubería | Media. | 7 → 7 | 444 → 748 | B | v2: cantos suaves |
| `proc_conducto` | Conducto de ventilación | Detallada. | 15 → 15 | 888 → 1192 | C | v2: cantos suaves |
| `proc_aire_split` | Aire acondicionado split | Detallada. | 28 → 28 | 1532 → 1836 | C | v2: cantos suaves |
| `proc_camara_cctv` | Cámara de seguridad | Primitiva: cajas sin detalle. | 5 → 5 | 1680 → 1984 | B | v2: cantos suaves |
| `proc_reflector_ind` | Torre de reflectores | Media. | 9 → 9 | 2332 → 2636 | B | v2: cantos suaves |
| `proc_cerca_perimetral` | Cerca perimetral | Media. | 8 → 8 | 2452 → 2756 | B | v2: cantos suaves |

## primitivas

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `proc_cubo` | Cubo | Primitiva a propósito. | 1 → 1 | 6556 → 6556 | C | v2: cantos suaves |
| `proc_prisma` | Prisma | Primitiva a propósito. | 1 → 1 | 6576 → 200 | C | v2: cantos suaves |
| `proc_cilindro` | Cilindro | Primitiva a propósito. | 1 → 1 | 224 → 236 | C | v2: cantos suaves |
| `proc_esfera` | Esfera | Primitiva a propósito. | 1 → 1 | 476 → 488 | C | v2: cantos suaves |
| `proc_cono_prim` | Cono | Primitiva a propósito. | 25 → 25 | 760 → 772 | C | v2: cantos suaves |
| `proc_plano` | Plano | Primitiva a propósito. | 1 → 1 | 488 → 500 | C | v2: cantos suaves |
| `proc_tubo_prim` | Tubo | Primitiva a propósito. | 1 → 1 | 776 → 456 | C | v2: cantos suaves |
| `proc_arco` | Arco | Primitiva a propósito. | 1 → 1 | 608 → 288 | C | v2: cantos suaves |
| `proc_escalon` | Escalón | Primitiva a propósito. | 1 → 1 | 524 → 180 | C | v2: cantos suaves |
| `proc_cuna` | Cuña | Primitiva a propósito. | 1 → 1 | 200 → 188 | C | v2: cantos suaves |
| `proc_poligono_ext` | Polígono extruido | Primitiva a propósito. | 1 → 1 | 208 → 196 | C | v2: cantos suaves |
| `proc_perfil_puntos` | Geometría por puntos | Primitiva a propósito. | 1 → 1 | 208 → 196 | C | v2: cantos suaves |

## edificios

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `kit_caseta` | Caseta / garita | Detallada. | 85 → 109 | 1768 → 2056 | C | sin cambios |
| `kit_oficina_modular` | Oficina modular | Detallada. | 108 → 132 | 2400 → 2712 | C | sin cambios |
| `kit_contenedor_oficina` | Contenedor-oficina | Detallada. | 86 → 104 | 2292 → 2508 | C | sin cambios |
| `kit_bodega` | Bodega / galpón | Detallada. | 299 → 347 | 6148 → 6724 | C | sin cambios |
| `kit_bano_publico` | Baño público | Detallada. | 84 → 96 | 3396 → 3540 | C | sin cambios |
| `kit_casa_pequena` | Casa pequeña | Detallada. | 168 → 204 | 3884 → 4316 | C | sin cambios |
| `kit_casa_dos_plantas` | Casa de dos plantas | Detallada. | 227 → 305 | 4948 → 6256 | C | sin cambios |
| `kit_local_comercial` | Local comercial | Detallada. | 119 → 131 | 2934 → 3438 | C | sin cambios |

## techos

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `techo_plano` | Cubierta plano | Faldones con listones grises; sin textura de teja ni chapa. | 10 → 10 | 360 → 360 | A | tejas/chapa con textura del motor |
| `techo_una_pendiente` | Cubierta una pendiente | Faldones con listones grises; sin textura de teja ni chapa. | 22 → 22 | 604 → 604 | A | tejas/chapa con textura del motor |
| `techo_dos_aguas` | Cubierta dos aguas | Faldones con listones grises; sin textura de teja ni chapa. | 32 → 32 | 832 → 808 | A | tejas/chapa con textura del motor |
| `techo_cuatro_aguas` | Cubierta cuatro aguas | Faldones con listones grises; sin textura de teja ni chapa. | 54 → 54 | 1204 → 1180 | A | tejas/chapa con textura del motor |
| `techo_galpon` | Cubierta galpon | Faldones con listones grises; sin textura de teja ni chapa. | 48 → 48 | 1240 → 1204 | A | tejas/chapa con textura del motor |
| `techo_industrial` | Cubierta industrial | Faldones con listones grises; sin textura de teja ni chapa. | 50 → 50 | 1368 → 1284 | A | tejas/chapa con textura del motor |
| `techo_pergola` | Cubierta pergola | Faldones con listones grises; sin textura de teja ni chapa. | 29 → 29 | 1164 → 1032 | A | tejas/chapa con textura del motor |
| `techo_toldo` | Cubierta toldo | Faldones con listones grises; sin textura de teja ni chapa. | 32 → 32 | 1200 → 1068 | A | tejas/chapa con textura del motor |
| `techo_cobertizo` | Cubierta cobertizo | Faldones con listones grises; sin textura de teja ni chapa. | 24 → 24 | 1104 → 972 | A | tejas/chapa con textura del motor |

## puertas

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `puerta_metal_oficina` | Puerta metal oficina | Básica: hoja o vidrio con pocos perfiles. | 33 → 33 | 1408 → 1276 | B | acabados PBR y cantos |
| `puerta_madera` | Puerta madera | Básica: hoja o vidrio con pocos perfiles. | 32 → 32 | 1940 → 1808 | B | acabados PBR y cantos |
| `puerta_paneles` | Puerta paneles | Básica: hoja o vidrio con pocos perfiles. | 36 → 36 | 2520 → 1132 | B | acabados PBR y cantos |
| `puerta_doble` | Puerta doble | Básica: hoja o vidrio con pocos perfiles. | 25 → 25 | 2748 → 1492 | B | acabados PBR y cantos |
| `puerta_simple` | Puerta simple | Básica: hoja o vidrio con pocos perfiles. | 14 → 28 | 2844 → 1976 | B | acabados PBR y cantos + tableros/hoja |
| `puerta_vidrio_aluminio` | Puerta vidrio aluminio | Básica: hoja o vidrio con pocos perfiles. | 16 → 16 | 732 → 2096 | B | acabados PBR y cantos |
| `puerta_vidrio` | Puerta vidrio | Básica: hoja o vidrio con pocos perfiles. | 11 → 11 | 828 → 2192 | B | acabados PBR y cantos |
| `puerta_bano_gris` | Puerta bano gris | Básica: hoja o vidrio con pocos perfiles. | 25 → 25 | 1854 → 3194 | B | acabados PBR y cantos |
| `puerta_corrediza` | Puerta corrediza | Básica: hoja o vidrio con pocos perfiles. | 19 → 19 | 2116 → 3432 | B | acabados PBR y cantos |
| `puerta_granero` | Puerta granero | Básica: hoja o vidrio con pocos perfiles. | 18 → 18 | 2344 → 528 | B | acabados PBR y cantos |
| `puerta_bolsillo` | Puerta bolsillo | Básica: hoja o vidrio con pocos perfiles. | 11 → 11 | 2452 → 672 | B | acabados PBR y cantos |
| `puerta_persiana` | Puerta persiana | Básica: hoja o vidrio con pocos perfiles. | 44 → 44 | 3028 → 1212 | B | acabados PBR y cantos |
| `puerta_seccional` | Puerta seccional | Básica: hoja o vidrio con pocos perfiles. | 21 → 21 | 3256 → 1476 | B | acabados PBR y cantos |
| `puerta_basculante` | Puerta basculante | Básica: hoja o vidrio con pocos perfiles. | 15 → 15 | 756 → 1668 | B | acabados PBR y cantos |
| `puerta_reja` | Puerta reja | Básica: hoja o vidrio con pocos perfiles. | 23 → 23 | 1044 → 1956 | B | acabados PBR y cantos |
| `puerta_medieval` | Puerta medieval | Detallada (nivel de referencia). | 76 → 76 | 5832 → 6744 | C | acabados PBR y cantos |
| `puerta_porton_castillo` | Puerta porton castillo | Detallada (nivel de referencia). | 187 → 187 | 23712 → 24624 | C | acabados PBR y cantos |
| `puerta_moderna` | Puerta moderna | Detallada (nivel de referencia). | 30 → 30 | 24348 → 18816 | C | acabados PBR y cantos |

## ventanas

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `ventana_clasica` | Ventana clásica | Básica: hoja o vidrio con pocos perfiles. | 12 → 18 | 24504 → 19044 | B | acabados PBR y cantos + tableros/hoja |
| `ventana_fija` | Ventana fija | Básica: hoja o vidrio con pocos perfiles. | 11 → 15 | 24648 → 19236 | B | acabados PBR y cantos + tableros/hoja |
| `ventana_dos_hojas` | Ventana dos_hojas | Básica: hoja o vidrio con pocos perfiles. | 18 → 18 | 24924 → 19464 | B | acabados PBR y cantos |
| `ventana_corredera` | Ventana corredera | Básica: hoja o vidrio con pocos perfiles. | 16 → 16 | 780 → 19620 | B | acabados PBR y cantos |
| `ventana_guillotina` | Ventana guillotina | Básica: hoja o vidrio con pocos perfiles. | 13 → 18 | 948 → 19896 | B | acabados PBR y cantos + tableros/hoja |
| `ventana_cuadricula` | Ventana cuadricula | Básica: hoja o vidrio con pocos perfiles. | 16 → 16 | 1152 → 504 | B | acabados PBR y cantos |
| `ventana_contraventanas` | Ventana contraventanas | Básica: hoja o vidrio con pocos perfiles. | 46 → 46 | 1716 → 1032 | B | acabados PBR y cantos |
| `ventana_arco` | Ventana arco | Detallada (nivel de referencia). | 78 → 78 | 2664 → 2016 | C | acabados PBR y cantos |
| `ventana_medieval` | Ventana medieval | Detallada (nivel de referencia). | 94 → 94 | 3804 → 3156 | C | acabados PBR y cantos |
| `ventana_aspillera` | Ventana aspillera | Detallada (nivel de referencia). | 14 → 14 | 3984 → 3336 | C | acabados PBR y cantos |

## paredes

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `pared_pintura` | Pared de pintura | Caja gris plana sin textura (solo el color del material). | 1 → 1 | 24 → 1224 | A | textura del motor + relieve; zócalo y remate |
| `pared_bloque` | Pared de bloque | Caja gris plana sin textura (solo el color del material). | 1 → 1 | 84 → 1272 | A | textura del motor + relieve; zócalo y remate |
| `pared_ladrillo` | Pared de ladrillo | Caja gris plana sin textura (solo el color del material). | 1 → 1 | 120 → 180 | A | textura del motor + relieve; zócalo y remate |
| `pared_concreto` | Pared de concreto | Caja gris plana sin textura (solo el color del material). | 1 → 1 | 156 → 204 | A | textura del motor + relieve; zócalo y remate |
| `pared_madera` | Pared de madera | Caja gris plana sin textura (solo el color del material). | 1 → 1 | 144 → 228 | A | textura del motor + relieve; zócalo y remate |
| `pared_chapa` | Pared de chapa | Caja gris plana sin textura (solo el color del material). | 1 → 1 | 180 → 180 | A | textura del motor + relieve; zócalo y remate |
| `pared_metal` | Pared de metal | Caja gris plana sin textura (solo el color del material). | 1 → 1 | 180 → 204 | A | textura del motor + relieve; zócalo y remate |
| `pared_vidrio` | Pared de vidrio | Caja gris plana sin textura (solo el color del material). | 1 → 1 | 180 → 228 | A | textura del motor + relieve; zócalo y remate |
| `muro_exterior` | Muro tipo exterior | Media. | 12 → 12 | 324 → 372 | B | textura del motor + relieve; zócalo y remate |
| `muro_tabique` | Muro tipo tabique | Primitiva: cajas sin detalle. | 3 → 3 | 180 → 432 | B | textura del motor + relieve; zócalo y remate |
| `muro_bloque` | Muro tipo bloque | MUY PRIMITIVA: una o dos formas. | 1 → 1 | 192 → 420 | B | textura del motor + relieve; zócalo y remate |
| `muro_bajo` | Muro tipo bajo | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 216 → 444 | B | textura del motor + relieve; zócalo y remate |
| `muro_malla` | Muro tipo malla | Primitiva: cajas sin detalle. | 5 → 5 | 204 → 504 | B | textura del motor + relieve; zócalo y remate |
| `muro_reja` | Muro tipo reja | Detallada. | 54 → 54 | 876 → 816 | C | textura del motor + relieve; zócalo y remate |
| `esquina_paredes` | Esquina de dos paredes | MUY PRIMITIVA: una o dos formas. | 2 → 2 | 204 → 204 | C | sin cambios |

## suelos

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `suelo_baldosa` | Suelo de baldosa | Ya tenía textura del motor. | 1 → 1 | 204 → 312 | C | sin cambios |
| `suelo_madera` | Suelo de madera | Ya tenía textura del motor. | 1 → 1 | 132 → 288 | C | sin cambios |
| `suelo_concreto` | Suelo de concreto | Ya tenía textura del motor. | 1 → 1 | 60 → 264 | C | sin cambios |
| `suelo_adoquin` | Suelo de adoquin | Ya tenía textura del motor. | 1 → 1 | 84 → 240 | C | sin cambios |
| `suelo_piedra` | Suelo de piedra | Ya tenía textura del motor. | 1 → 1 | 108 → 216 | C | sin cambios |
| `suelo_cesped` | Suelo de cesped | Ya tenía textura del motor. | 1 → 1 | 108 → 192 | C | sin cambios |
| `suelo_tierra` | Suelo de tierra | Ya tenía textura del motor. | 1 → 1 | 84 → 132 | C | sin cambios |
| `suelo_asfalto` | Suelo de asfalto | Ya tenía textura del motor. | 1 → 1 | 108 → 132 | C | sin cambios |

## escaleras

| id | nombre | calidad antes | piezas antes → después | tri. antes → después | prioridad | qué cambió |
|---|---|---|---|---|---|---|
| `escalera_madera` | Escalera madera | Correcta (escaleras v2). | 134 → 134 | 1720 → 1744 | C | sin cambios |
| `escalera_flotante` | Escalera flotante | Correcta (escaleras v2). | 31 → 31 | 2084 → 2084 | C | sin cambios |
| `escalera_industrial` | Escalera industrial | Correcta (escaleras v2). | 128 → 128 | 3568 → 3568 | C | sin cambios |
| `escalera_concreto` | Escalera concreto | Correcta (escaleras v2). | 71 → 71 | 1252 → 4660 | C | sin cambios |
| `escalera_caracol` | Escalera caracol | Correcta (escaleras v2). | 48 → 48 | 1652 → 5060 | C | sin cambios |
| `escalera_castillo` | Escalera castillo | Correcta (escaleras v2). | 13 → 13 | 1672 → 5080 | C | sin cambios |
| `escalera_oficina` | Escalera oficina | Correcta (escaleras v2). | 87 → 87 | 2416 → 5824 | C | sin cambios |
| `escalera_jardin` | Escalera jardin | Correcta (escaleras v2). | 100 → 100 | 3628 → 7036 | C | sin cambios |

## Resumen

- 279 elementos: 47 de prioridad A, 99 B y 133 C.
- Los más primitivos antes eran: paredes (caja plana), árbol, arbusto, roca y palmera (una o dos formas), vehículos (cajas), muebles de oficina y cocina (cajas planas), utilizables (armas y objetos de juego).
- Pendiente: los utilizables (`utilizable:*`) siguen como estaban; tienen su propio catálogo (catalogo_juego.ts) y se hará aparte.
