# Field Guide to Providence Cycling Website

Companion site for the zine. Rhode Island's bike network drawn over the highways that cut through it, in riso inks, with sticky notes anyone can leave.

## Stack

- **Basemap:** [MapLibre GL](https://maplibre.org) (WebGL) drawing free [OpenFreeMap](https://openfreemap.org) vector tiles. These provide streets, buildings, parks, water and place names. `risoStyle()` in `main.js` recolors the whole style into the riso inks. To change the look, edit that function or swap `BASEMAP_STYLE` in `config.js`.
- **Layers:** the bike network (`data/bike.geojson`) is a GeoJSON source drawn under the street labels. Notes are MapLibre markers, which are plain HTML, so `style.css` styles them.
- **Bike data:** the first time the page loads, it fetches every bike lane, protected lane, sharrow and path in greater Providence from OpenStreetMap. `serve.py` then saves the result into `data/bike.geojson`, so every load after that is instant. To refresh it, delete `"osm":true` from that file, or replace the file with the original starter, and reload.

## Files

| file | what |
| --- | --- |
| `index.html` | page shell, note form, legend |
| `style.css` | look, notes, legend. Inks at the top |
| `main.js` | basemap restyle, overlays, notes |
| `config.js` | Supabase keys, inks, basemap style URL |
| `serve.py` | local server and bike-data saver |
| `data/` | bike network |
| `supabase/schema.sql` | notes table + security policies |

## Credits

Data: RIDOT / RIGIS. OSM-derived lines © OpenStreetMap contributors (ODbL). The footer credit appears automatically once OSM data is present.

## Print export (hidden)

Frame the map, then press **P** (portrait 11×17") or **Shift+P** (landscape 17×11"). The page renders the map off-screen at 300 ppi and downloads:

- `plate-pink.png`: bike network
- `plate-black.png`: streets, highways, borders, labels
- `plate-fills.png`: parks, buildings, the grey outside RI (as gray tones)
- `plate-water.png`: sea, bay, rivers and ponds, solid black
- `preview-color.png`: everything together, for checking

The export covers a whole 11×17 sheet around the current center and zoom, so it shows more than the screen. Change size or resolution in `PRINT` in `main.js`. Convert the plates to grayscale TIFF before coloring them with spot swatches in InDesign.
