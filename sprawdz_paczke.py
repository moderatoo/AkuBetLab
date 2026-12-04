"""Uruchamia gotowa paczke na pustych danych i sprawdza, czy odpowiada: python sprawdz_paczke.py "sciezka/AkuBetLab"."""
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request

exe, port = os.path.abspath(sys.argv[1]), "8798"
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as home:
    env = os.environ | dict(AKUBETLAB_PORT=port, AKUBETLAB_BEZ_PRZEGLADARKI="1", AKUBETLAB_DATA=os.path.join(home, "data"), HOME=home)
    if sys.platform == "win32":
        env["LOCALAPPDATA"] = home
    p = subprocess.Popen([exe], env=env, cwd=home)

    def get(path):
        with urllib.request.urlopen(f"http://127.0.0.1:{port}{path}", timeout=30) as r:
            return r.read().decode()
    try:
        for _ in range(60):
            try:
                assert json.loads(get("/api/status"))["matches"] == 0
                break
            except OSError:
                assert p.poll() is None, "program sie zamknal"
                time.sleep(1)
        else:
            sys.exit("program nie odpowiada")
        assert "AkuBetLab" in get("/") and json.loads(get("/api/changes")) and len(json.loads(get("/api/ai"))["providers"]) == 6
        assert "strategies" in json.loads(get("/api/automation"))
        assert subprocess.run([exe, "status"], env=env, cwd=home, timeout=120).returncode == 0
    finally:
        p.kill()
        p.wait()
print("Paczka dziala")
