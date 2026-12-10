# Afterdark — Tuen Mun

A single-player Three.js driving game. The default world is a **1,000 m × 1,000 m** square centred on Tuen Mun Town Hall (22.3917° N, 113.9769° E). Follow the amber marker to make deliveries, or park and explore on foot. The original Port Sable arcade is available from the pause menu.

## Run

Use Node.js 22.12 or newer.

```sh
npm install
npm run dev
```

Open the local address printed by Vite. `npm run build` makes a production build in `dist/`; `npm run preview` serves it locally. Both serve the included map files; gameplay needs no API key or external tile service.

## Controls

| Action                                        | Input              |
| --------------------------------------------- | ------------------ |
| Drive or walk                                 | WASD or arrow keys |
| Handbrake / jump on foot                      | Space              |
| Enter or exit a nearby vehicle                | F                  |
| Sprint on foot                                | Shift              |
| Look and aim together on foot                 | Move the mouse; no button held |
| Use the pulse / horn                          | Click or J         |
| Stow / equip the pulse                        | Q or 1 / 2         |
| Orbit the car camera                          | Drag the view      |
| Change camera / toggle car radio              | C / R              |
| City map / pause / controls                   | M / Esc / ?        |

On desktop, **F** to exit the car and **2** to equip the pulse. Mouse movement turns the over-the-shoulder view; the pulse points at the fixed centre reticle. **Esc** releases the mouse. Click the scene to capture it again if needed. On touchscreens, swipe to turn the view and tap the Pulse action (or tap the scene) to use it. In Tuen Mun the pulse is a light effect. The stunner, fights and wanted system are part of Port Sable.

The map supports custom waypoints; **G** marks the repair stop. Cash, contract progress and audio preferences are saved in the browser.

## Tuen Mun map files

The local [Cesium tileset](public/tuen-mun/tileset.json) references **1,877 original textured `.b3dm` tiles (1.02 GiB)** from the Lands Department’s [3D Visualisation Map (Tile-based models)](https://portal.csdi.gov.hk/geoportal/?datasetId=landsd_rcd_1671677054006_62261). The six intersecting sheets are **6-SW-6A, 6-SW-6B, 6-SW-6C, 6-SW-6D, 6-SW-11A and 6-SW-11B**. The download keeps the intersecting tile groups through **L19**; nearby streets use the finer tiles while distant buildings can render at a coarser level. Sheet margins are clipped to the play boundary.

The georeferenced tileset is served at `/tuen-mun/tileset.json`. For the publisher’s full-resolution ZIPs, the [CSDI sheet query](https://portal.csdi.gov.hk/server/rest/services/common/landsd_rcd_1671677054006_62261/FeatureServer/0/query?where=1%3D1&geometry=113.97204,22.38718,113.98176,22.39622&geometryType=esriGeometryEnvelope&inSR=4326&outFields=SHEETNO,Format_3D_Tiles&returnGeometry=false&f=pjson) returns one `Format_3D_Tiles` download link per sheet.

`ground.i16` (heights in centimetres), `walls.bin` (half-metre wall and ceiling cells) and `atlas.jpg` are baked from the mesh. Walking, vehicle collision, camera clearance and waypoint routing use this local data even before the visible tiles finish loading. The renderer uses mipmaps and anisotropic filtering for roads viewed at shallow angles. This is exterior aerial photogrammetry: detail under cover is limited by the original images. Street names come from the Lands Department’s [Road Centreline](https://portal.csdi.gov.hk/geoportal/?datasetId=landsd_rcd_1637310758814_80061) dataset.

To **re-download and rebuild** the included assets, run the following from the repository root after `npm install`. On Windows, stop the dev server first so the old tileset can be replaced. The downloader needs Python 3.10+ and queries the CSDI sheet index for the published Cesium ZIP URLs. It fetches the required members with HTTP ranges and checks their ZIP CRCs; an interrupted download can be resumed with the same command.

```sh
python scripts/download-tuen-mun.py
node scripts/bake-tuen-mun.mjs
```

On Windows the Python launcher is also available as `py`. Map data and derived imagery: **© The Government of the Hong Kong Special Administrative Region, Lands Department**, via the Common Spatial Data Infrastructure Portal.

## Assets

The Port Sable city, vehicles, characters and interface artwork were created for this game. Engine sounds, effects and Dusk FM music are synthesized with Web Audio. Three.js, 3D Tiles Renderer and font notices are included in [public/third-party-licenses.txt](public/third-party-licenses.txt).
