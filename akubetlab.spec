# Gotowa paczka: python -m PyInstaller akubetlab.spec
# Windows: folder z dwoma exe (drugi bez okna, dla Harmonogramu zadan). Mac i Linux: jeden plik, zeby odblokowac go raz.
import sys
from PyInstaller.utils.hooks import collect_data_files

win = sys.platform == "win32"
a = Analysis(["start.py"], excludes=["numpy", "pandas", "scipy", "pytest", "tkinter", "backtest"],
             datas=[("web/dist", "web/dist"), ("BACKLOG.md", "."), ("harmonogram.ps1", "."), *collect_data_files("tzdata")])
pyz = PYZ(a.pure)
if win:
    both = [EXE(pyz, a.scripts, exclude_binaries=True, name=name, console=console, upx=False)
            for name, console in (("AkuBetLab", True), ("AkuBetLab automat", False))]
    COLLECT(*both, a.binaries, a.datas, name="AkuBetLab", upx=False)
else:
    EXE(pyz, a.scripts, a.binaries, a.datas, name="AkuBetLab", console=True, upx=False)
