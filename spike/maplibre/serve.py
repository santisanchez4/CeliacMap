"""Local static server for the MapLibre spike, with HTTP Range support (PMTiles reads byte ranges).

Run from the repo root: python spike/maplibre/serve.py [port]. Binds to 127.0.0.1 only; the emulator reaches it as
10.0.2.2 and a borrowed phone through `adb reverse`. Never exposed on the network.
"""
from __future__ import annotations

import gzip
import io
import os
import re
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

RANGE_RE = re.compile(r"bytes=(\d*)-(\d*)$")
GZIP_TYPES = {".js", ".mjs", ".css", ".json", ".html", ".pbf"}


class RangeHandler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".mjs": "text/javascript",
                      ".pbf": "application/x-protobuf", ".pmtiles": "application/octet-stream"}

    def end_headers(self):
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_head(self):
        match = RANGE_RE.match(self.headers.get("Range", "").strip())
        path = self.translate_path(self.path)
        self._remaining = None
        if (not match and os.path.isfile(path) and os.path.splitext(path)[1] in GZIP_TYPES
                and "gzip" in self.headers.get("Accept-Encoding", "")):
            # Like GitHub Pages / a CDN: text assets go gzip-compressed, so the transfer sizes are realistic.
            body = gzip.compress(open(path, "rb").read(), compresslevel=6)
            self.send_response(200)
            self.send_header("Content-Type", self.guess_type(path))
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            return io.BytesIO(body)
        if not match or not os.path.isfile(path):
            return super().send_head()
        size = os.path.getsize(path)
        first, last = match.groups()
        if first == "":
            start, end = max(0, size - int(last)), size - 1
        else:
            start, end = int(first), min(int(last) if last else size - 1, size - 1)
        if start > end or start >= size:
            self.send_error(416)
            return None
        handle = open(path, "rb")
        handle.seek(start)
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(end - start + 1))
        self.end_headers()
        self._remaining = end - start + 1
        return handle

    def copyfile(self, source, outputfile):
        remaining = getattr(self, "_remaining", None)
        if remaining is None:
            return super().copyfile(source, outputfile)
        self._remaining = None
        while remaining > 0:
            chunk = source.read(min(65536, remaining))
            if not chunk:
                break
            outputfile.write(chunk)
            remaining -= len(chunk)

    def log_message(self, *args):
        pass


def main() -> int:
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
    server = ThreadingHTTPServer(("127.0.0.1", port), partial(RangeHandler, directory=root))
    print(f"serving {root} on http://127.0.0.1:{port}/spike/maplibre/", flush=True)
    server.serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
