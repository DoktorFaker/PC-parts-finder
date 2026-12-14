"""Serve offers.json from this folder at http://localhost:8765/offers.json for the site's
"Sync Desktop Offers" button. Only this computer can reach it (it listens on 127.0.0.1).

    python scripts/serve-offers.py            # serves the current folder
    python scripts/serve-offers.py C:\\path\\to\\folder

The headers let the site's page (another origin) read the file; Chrome may also ask once
whether the site may reach devices on your local network: answer Allow.
"""
import functools
import http.server
import sys

SITE = "*"  # or "https://pc-parts-finder.22piter1.workers.dev" to allow only your site


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", SITE)
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.end_headers()


folder = sys.argv[1] if len(sys.argv) > 1 else "."
print(f"Serving {folder} on http://localhost:8765/ (Ctrl+C to stop)")
http.server.ThreadingHTTPServer(("127.0.0.1", 8765), functools.partial(Handler, directory=folder)).serve_forever()
