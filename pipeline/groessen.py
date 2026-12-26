"""Schreibt auf, wie groß die Dateien sind (für einen echten Ladebalken) und welche Bodenbild-Pakete es gibt."""
import json
from gebiet import WEB

if __name__ == "__main__":
    groessen = {p.name: p.stat().st_size for p in sorted(WEB.iterdir()) if p.is_file() and p.name != "liste.json"}
    pakete = sorted(p.stem for p in (WEB / "boden").glob("*.bin"))
    (WEB / "liste.json").write_text(json.dumps({"groessen": groessen, "pakete": pakete}, indent=1) + "\n")
    print("Startpaket: %.1f MB, dazu %d Bodenbild-Pakete mit %.1f MB" % (
        sum(g for n, g in groessen.items() if n != "uebersicht_klein.webp") / 1e6, len(pakete), sum(p.stat().st_size for p in (WEB / "boden").glob("*.bin")) / 1e6))
