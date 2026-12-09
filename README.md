# Ride Around It — Providence cycling map

Companion site for the zine. Rhode Island's bike network drawn over the highways that cut through it, in riso inks, with sticky notes anyone can leave.

## Run it

```
python3 serve.py      # or: npm run dev
```
Then open http://localhost:5173.

## How it's built

- **Basemap:** [MapLibre GL](https://maplibre.org) (WebGL) drawing free [OpenFreeMap](https://openfreemap.org) vector tiles, which need no API key. These provide streets, buildings, parks, water and place names. `risoStyle()` in `main.js` recolors the whole style into the riso inks. Highways go pink, water and parks blue, and streets, buildings and labels black at different opacities. To change the look, edit that function or swap `BASEMAP_STYLE` in `config.js`.
- **Your layers on top:** the bike network (`data/bike.geojson`) is a GeoJSON source drawn under the street labels. Notes are MapLibre markers, which are plain HTML, so `style.css` styles them.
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

## Shared notes

Without keys, notes save only in your own browser, which is fine for testing. To make them shared and live:

1. Create a free project at supabase.com.
2. In the SQL Editor, run `supabase/schema.sql`.
3. Go to Settings → API. Copy the Project URL and the `anon` public key into `config.js`.

The anon key is meant to be public, and the row-level-security policies limit it to reading and adding notes. To moderate, change `approved` to `default false` and approve rows in the table editor.

## Deploy

Push the folder to GitHub and turn on Pages, or drag it onto Netlify.

## Credits

Data: RIDOT / RIGIS. OSM-derived lines © OpenStreetMap contributors (ODbL). The footer credit appears automatically once OSM data is present.
