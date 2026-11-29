# Medición de datos propios — Fase 1 (ADR-012)

Corrida: 2026-11-29 19:55 UTC. Lugares aprobados leídos: 378; medidos: 378. Pedidos a Nominatim: 1126.
Umbrales: automático <= 50 m; revisión hasta 200 m; caja con punto ± 0.01°.

## Buckets por variante

| Bucket | Sin punto de Google | Con punto de Google |
|---|---:|---:|
| A | 208 | 208 |
| M | 161 | 161 |
| P | 9 | 9 |

## Motivos de revisión manual (M)

| Motivo | Sin punto | Con punto |
|---|---:|---:|
| distancia_50_200 | 7 | 7 |
| distancia_mayor_200 | 7 | 7 |
| nivel_calle | 55 | 55 |
| sin_match | 92 | 92 |

## Match de POI con y sin la coordenada de Google

- Sin punto: 21 de 378 (6%).
- Con punto: 15 de 378 (4%).
- En los dos: 15; solo sin punto: 6; solo con punto: 0.
- POI distinto entre variantes (los dos encontrados): 2.

## Distancia al punto guardado

| Distancia | POI sin punto | POI con punto | Dirección |
|---|---:|---:|---:|
| 0–10 m | 7 | 7 | 128 |
| 10–25 m | 4 | 4 | 74 |
| 25–50 m | 1 | 1 | 13 |
| 50–100 m | 0 | 0 | 8 |
| 100–200 m | 0 | 1 | 12 |
| 200–500 m | 0 | 0 | 6 |
| > 500 m | 9 | 2 | 41 |
| sin match | 357 | 363 | 96 |

## Bucket (sin punto) por país y fuente

| País | Fuente | P | A | M |
|---|---|---:|---:|---:|
| Argentina | google_places | 0 | 144 | 106 |
| Argentina | social | 0 | 11 | 7 |
| Uruguay | google_places | 3 | 36 | 42 |
| Uruguay | manual | 2 | 12 | 4 |
| Uruguay | social | 2 | 5 | 2 |
| Uruguay | user | 2 | 0 | 0 |


## Por país

| Grupo | n | P | A sin | M sin | A con | M con | match POI sin | match POI con | POI distinto |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Argentina | 268 | 0 | 155 | 113 | 155 | 113 | 11 (4%) | 5 (2%) | 1 |
| Uruguay | 110 | 9 | 53 | 48 | 53 | 48 | 10 (9%) | 10 (9%) | 1 |

## Uruguay por departamento

| Grupo | n | P | A sin | M sin | A con | M con | match POI sin | match POI con | POI distinto |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Montevideo | 51 | 5 | 35 | 11 | 35 | 11 | 8 (16%) | 8 (16%) | 1 |
| Maldonado | 14 | 0 | 1 | 13 | 1 | 13 | 1 (7%) | 1 (7%) | 0 |
| Salto | 8 | 0 | 5 | 3 | 5 | 3 | 0 (0%) | 0 (0%) | 0 |
| Río Negro | 7 | 4 | 2 | 1 | 2 | 1 | 0 (0%) | 0 (0%) | 0 |
| Soriano | 5 | 0 | 1 | 4 | 1 | 4 | 0 (0%) | 0 (0%) | 0 |
| Colonia | 4 | 0 | 1 | 3 | 1 | 3 | 1 (25%) | 1 (25%) | 0 |
| Paysandú | 4 | 0 | 3 | 1 | 3 | 1 | 0 (0%) | 0 (0%) | 0 |
| Canelones | 3 | 0 | 0 | 3 | 0 | 3 | 0 (0%) | 0 (0%) | 0 |
| Rocha | 3 | 0 | 1 | 2 | 1 | 2 | 0 (0%) | 0 (0%) | 0 |
| Cerro Largo | 2 | 0 | 1 | 1 | 1 | 1 | 0 (0%) | 0 (0%) | 0 |
| Lavalleja | 2 | 0 | 1 | 1 | 1 | 1 | 0 (0%) | 0 (0%) | 0 |
| Rivera | 2 | 0 | 1 | 1 | 1 | 1 | 0 (0%) | 0 (0%) | 0 |
| Tacuarembó | 2 | 0 | 0 | 2 | 0 | 2 | 0 (0%) | 0 (0%) | 0 |
| Artigas | 1 | 0 | 1 | 0 | 1 | 0 | 0 (0%) | 0 (0%) | 0 |
| Flores | 1 | 0 | 0 | 1 | 0 | 1 | 0 (0%) | 0 (0%) | 0 |
| Treinta y Tres | 1 | 0 | 0 | 1 | 0 | 1 | 0 (0%) | 0 (0%) | 0 |

## Por país: A sin punto por vía

- Argentina: {'direccion': 152, 'poi': 3}
- Uruguay: {'direccion': 44, 'poi': 9}

## Lectura de los resultados (2026-11-29)

**Cómo leer la distancia.** Mide el acuerdo con el punto que hoy está guardado (Google), no la exactitud: es la referencia
disponible.

**A sale casi entero de la dirección.** De los 208 lugares A, 196 se ubican por la dirección (152 en Argentina, 44 en
Uruguay) y solo 12 por un POI de OSM. La dirección consultada es el texto que hoy está guardado, que en los `google_places`
viene de Google. Para esos 196:
- la coordenada nueva es de OSM y de licencia compatible;
- la dirección y la identidad del negocio todavía necesitan una fuente propia (T10 / T10b) para cumplir ADR-012.

**OSM casi no tiene estos negocios como POI.** Hay match en 21 lugares sin el punto de Google (6 %) y en 15 con el punto
(4 %).
- La variante sin punto encuentra todo lo que encuentra la variante con punto, y 6 más.
- 9 de los matches sin punto quedan a más de 500 m: probablemente otra sucursal o un homónimo.
- Los buckets dan iguales en las dos variantes, porque la vía principal es la dirección.

Para T2: dejar de usar la coordenada de Google no baja la tasa de automáticos.

**M = 161.** Los motivos:
- 92 sin ningún match;
- 55 con la dirección encontrada solo a nivel de calle;
- 14 con la dirección encontrada pero lejos (7 entre 50 y 200 m, 7 a más de 200 m).

Las 41 direcciones a más de 500 m del punto actual son candidatas a «posible dirección distinta».

**Faltan en P.** Los lugares `source=social` con una dirección en un post atribuible a la cuenta oficial (fuente `negocio`,
decisión del 2026-11-29) no se midieron como P. T10 los suma.

Datos de ubicación: © colaboradores de OpenStreetMap (ODbL), vía Nominatim. Reporte por lugar: local, en
`db/checks/own-data/` (ignorado por git).
