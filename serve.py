#!/usr/bin/env python3
"""Local dev server for the prototype.

- Serves this folder on all network interfaces (so the tablet can reach it over Wi-Fi).
- Disables caching, so the tablet always gets the latest code after a refresh.
- Prints the URL to open on the tablet.

Usage: python3 serve.py [port]
"""
import http.server
import os
import socket
import subprocess
import sys

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
os.chdir(os.path.dirname(os.path.abspath(__file__)))


def local_version():
    # Current commit hash, "+dirty" if there are uncommitted changes.
    try:
        sha = subprocess.check_output(["git", "rev-parse", "--short=7", "HEAD"], text=True).strip()
        dirty = subprocess.check_output(["git", "status", "--porcelain"], text=True).strip()
        return sha + ("+dirty" if dirty else "")
    except Exception:
        return "dev"


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        # Serve the local commit hash as the game version (shown next to FPS).
        if self.path.split("?")[0] == "/js/version.js":
            body = f"export const VERSION = '{local_version()}';\n".encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/javascript")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def lan_ip():
    # Finds the IP of the network interface used for the local network.
    # (UDP "connect" sends no packets.)
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return None
    finally:
        s.close()


if __name__ == "__main__":
    ip = lan_ip()
    print(f"On this Mac:    http://localhost:{PORT}")
    if ip:
        print(f"On the tablet:  http://{ip}:{PORT}   (same Wi-Fi)")
    print("Ctrl+C to stop.", flush=True)
    with http.server.ThreadingHTTPServer(("0.0.0.0", PORT), NoCacheHandler) as httpd:
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
