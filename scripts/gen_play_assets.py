"""Google Play listing graphics (A11), built from files already in the repo. Writes docs/legal/play/.

    python scripts/gen_play_assets.py      (from the repo root; needs Pillow and Chrome or Edge)

- icono-512.png: the site's maskable icon (scripts/gen_favicons.py), the same artwork as the Android launcher icon.
  Play asks for a 512 x 512 32-bit PNG up to 1 MB and rounds the corners itself.
- grafico-funciones-1024x500.png: grafico-funciones.html rendered by a headless browser, saved without alpha
  (Play: JPEG or 24-bit PNG).
- capturas/: real Galaxy A03 captures from db/checks/app-qa/ and, for the two sheets, the release 1.0.0 in
  db/checks/app-play/ (none shows the person's location), with Android's status
  bar and navigation bar cut off, since Play asks for no notifications in the status bar. 720 x 1465: Play accepts
  2 to 8 phone screenshots with sides from 320 to 3840 px and the long side at most 2.3 times the short one.
"""
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

OUT = Path("docs/legal/play")
ICON_SOURCE = Path("assets/icons/icon-maskable-512.png")
FEATURE_HTML = OUT / "grafico-funciones.html"
STATUS_BAR = 45
NAV_BAR = 90
SCREENSHOTS = {
    "01-mapa-uruguay.png": "db/checks/app-qa/01-mapa-encuadre-uruguay.png",
    "02-lista.png": "db/checks/app-qa/02-lista.png",
    "03-ficha-espacio-100.png": "db/checks/app-play/03-ficha-uruguay-release-1.0.0.png",
    "04-ficha-opciones.png": "db/checks/app-play/04-ficha-uruguay-opciones-release-1.0.0.png",
    "05-sugerir.png": "db/checks/app-qa/09-sin-conexion-sugerir.png",
}
BROWSERS = [
    Path("C:/Program Files/Google/Chrome/Application/chrome.exe"),
    Path("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"),
]


def icon() -> None:
    image = Image.open(ICON_SOURCE).convert("RGBA")
    assert image.size == (512, 512)
    image.save(OUT / "icono-512.png", optimize=True)


def feature_graphic() -> None:
    browser = next((b for b in BROWSERS if b.exists()), None)
    if browser is None:
        sys.exit("No Chrome or Edge found to render grafico-funciones.html")
    with tempfile.TemporaryDirectory() as tmp:
        shot = Path(tmp) / "feature.png"
        subprocess.run([
            str(browser), "--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files",
            "--force-device-scale-factor=1", "--window-size=1024,500", "--virtual-time-budget=3000",
            f"--screenshot={shot}", FEATURE_HTML.resolve().as_uri(),
        ], check=True, capture_output=True)
        image = Image.open(shot).convert("RGB")
    assert image.size == (1024, 500), image.size
    image.save(OUT / "grafico-funciones-1024x500.png", optimize=True)


def screenshots() -> None:
    folder = OUT / "capturas"
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    for name, source in SCREENSHOTS.items():
        image = Image.open(source).convert("RGB")
        width, height = image.size
        assert (width, height) == (720, 1600), (source, image.size)
        image.crop((0, STATUS_BAR, width, height - NAV_BAR)).save(folder / name, optimize=True)


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    icon()
    feature_graphic()
    screenshots()
    print("Wrote", ", ".join(sorted(str(p.relative_to(OUT)) for p in OUT.rglob("*.png"))))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
