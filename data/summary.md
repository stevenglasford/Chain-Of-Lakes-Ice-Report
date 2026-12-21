# Minneapolis Frozen Lakes Report: data summary

Ice thickness measured by hand through drilled holes on the lakes, ponds, channels and lagoons of Minneapolis, Minnesota, USA, about weekly while the ice lasts. 1253 observations (1221 with a measured thickness) from 2024-12-26 to 2026-12-21, over 3 winters.

Public domain (CC0 1.0). These are spot measurements at single drilled holes. Ice thickness varies a great deal over short distances and changes from day to day; a measurement here does not mean the ice is safe anywhere, including at the same spot later. Nothing in this dataset is safety advice.

## Most recent measurements (2026-27 season, as of 2026-12-21)

For each place, its most recent day with a measurement. Thickness in millimetres, inches in brackets. Change is the difference in the mean from the previous measured day, in millimetres.

| Place | Measured on | Holes | Min | Max | Mean | Change | Notes |
|---|---|---|---|---|---|---|---|
| Powderhorn Lake | 2026-12-21 | 1 | 93 (3.7) | 93 (3.7) | 93 (3.7) |  |  |

## Seasons

| Season | Observations | Measurements | Places | Outing days | First measurement | Last measurement | Thickest, mm (in) |
|---|---|---|---|---|---|---|---|
| 2024-25 | 547 | 528 | 22 | 12 | 2024-12-26 | 2025-03-04 | 641 (25.2) |
| 2025-26 | 705 | 692 | 16 | 21 | 2025-11-28 | 2026-03-11 | 597 (23.5) |
| 2026-27 | 1 | 1 | 1 | 1 | 2026-12-21 | 2026-12-21 | 93 (3.7) |

## Places

| Place | Code | Observations | First | Last | Latitude | Longitude |
|---|---|---|---|---|---|---|
| Lake of the Isles | IS | 209 | 2024-12-31 | 2026-03-11 | 44.95446 | -93.3065 |
| Bde Maka Ska | BK | 191 | 2024-12-31 | 2026-03-11 | 44.94241 | -93.31124 |
| Lake Harriet | HA | 189 | 2024-12-31 | 2026-03-11 | 44.92278 | -93.30413 |
| Cedar Lake | CD | 181 | 2024-12-26 | 2026-03-11 | 44.96052 | -93.32099 |
| Lake Nokomis | NK | 99 | 2024-12-26 | 2026-03-11 | 44.9103 | -93.24074 |
| Loring Pond | PD | 96 | 2024-12-31 | 2026-03-11 | 44.96905 | -93.28442 |
| Lake Hiawatha | HW | 74 | 2024-12-26 | 2026-03-11 | 44.92107 | -93.23641 |
| Powderhorn Lake | PO | 1 | 2026-12-21 | 2026-12-21 | 44.94112 | -93.25538 |
| Cedar Lake Channel | CH | 30 | 2025-01-14 | 2026-03-11 | 44.95646 | -93.31837 |
| Lake Street Bridge | SB | 29 | 2025-01-07 | 2026-03-11 | 44.9493 | -93.30735 |
| Kenilworth Lagoon | KG | 27 | 2025-01-14 | 2026-03-11 | 44.95496 | -93.31424 |
| Kenilworth Channel | KC | 7 | 2024-12-31 | 2025-12-17 | 44.9548 | -93.31306 |
| Midtown Greenway Bridge | MG | 18 | 2025-01-14 | 2026-03-11 | 44.95053 | -93.30616 |
| Dean Parkway Bridge | DP | 17 | 2025-01-14 | 2026-03-11 | 44.95468 | -93.31207 |
| Brownie Lake | BR | 20 | 2024-12-26 | 2024-12-26 | 44.96757 | -93.32423 |
| Brownie Tunnel | BW | 10 | 2024-12-26 | 2024-12-26 | 44.96595 | -93.32416 |
| East Lake of the Isles Parkway Bridge | EP | 19 | 2024-12-31 | 2026-03-11 | 44.95126 | -93.30642 |
| Burnham Bridge | BN | 13 | 2025-01-14 | 2026-03-11 | 44.95619 | -93.31776 |
| LRT Bridge | RT | 10 | 2025-01-14 | 2026-03-11 | 44.95553 | -93.3167 |
| Spring Lake | SG | 7 | 2024-12-26 | 2024-12-26 | 44.97028 | -93.29689 |
| Lake Street Channel |  | 1 | 2025-01-28 | 2025-01-28 | 44.95089 | -93.30617 |
| Lake Street Lagoon |  | 1 | 2025-01-14 | 2025-01-14 | 44.95 | -93.30667 |
| Lake of the Isles Lagoon and Channel |  | 4 | 2024-12-31 | 2024-12-31 | 44.95092 | -93.30612 |

## Files

- [ice-thickness.csv](ice-thickness.csv): every observation, one row each
- [ice-thickness.json](ice-thickness.json), [ice-thickness.ndjson](ice-thickness.ndjson): the same as JSON
- [ice-thickness.geojson](ice-thickness.geojson): the observations that have a position, as map points
- [seasons/](seasons/): one CSV per winter
- [latest.json](latest.json): the table above, for programs
- [lakes.csv](lakes.csv), [seasons.csv](seasons.csv): the places and winters
- [README.md](README.md): what every column means
- [datapackage.json](datapackage.json): the same description, machine-readable
