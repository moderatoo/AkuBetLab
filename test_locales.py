import json
import re
from pathlib import Path

LOCALES = Path(__file__).parent / "web" / "src" / "locales"


def keys(d, prefix=""):
    """Klucze tekstow; formy liczby mnogiej (_one, _few...) licza sie jako jeden klucz."""
    out = set()
    for k, v in d.items():
        k = re.sub(r"_(zero|one|two|few|many|other)$", "", k)
        out |= keys(v, f"{prefix}{k}.") if isinstance(v, dict) else {prefix + k}
    return out


def test_every_language_has_every_text():
    pl, *rest = [json.loads((LOCALES / f"{x}.json").read_text("utf-8")) for x in ("pl", "en", "uk")]
    for other in rest:
        assert keys(other) == keys(pl)
    # listy w Pomocy musza miec tyle samo pozycji
    for other in rest:
        for k, v in pl["help"].items():
            if isinstance(v, list):
                assert len(other["help"][k]) == len(v), k

