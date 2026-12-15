#!/usr/bin/env python3
"""Local dev server for the map.

    python3 serve.py          →  http://localhost:5173

Serves this folder, and accepts one write: POST /api/save-bike saves the bike
network the page fetched from OpenStreetMap into data/bike.geojson, so every
later page load is instant. Only listens on localhost.
"""
import http.server, json, os, pathlib, socketserver

ROOT = pathlib.Path(__file__).resolve().parent
PORT = int(os.environ.get("PORT", 5173))
HOST = os.environ.get("HOST", "127.0.0.1")   # HOST=0.0.0.0 to open it on your phone over the same Wi-Fi

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT), **kw)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_POST(self):
        if self.path != "/api/save-bike":
            return self.send_error(404)
        n = int(self.headers.get("Content-Length", 0))
        if n > 50_000_000:
            return self.send_error(413)
        try:
            fc = json.loads(self.rfile.read(n))
            assert fc.get("type") == "FeatureCollection"
            assert all(f["geometry"]["type"] == "LineString" for f in fc["features"])
        except Exception:
            return self.send_error(400, "Not a bike-network FeatureCollection")
        out = ROOT / "data" / "bike.geojson"
        out.write_text(json.dumps(fc, separators=(",", ":")))
        print(f"saved {len(fc['features'])} features → {out.relative_to(ROOT)}")
        self.send_response(204); self.end_headers()

class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True

if __name__ == "__main__":
    print(f"Map running at http://localhost:{PORT}  (Ctrl+C to stop)")
    Server((HOST, PORT), Handler).serve_forever()
