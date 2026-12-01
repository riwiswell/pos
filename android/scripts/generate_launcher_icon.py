import base64
import io
import re
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SVG_PATH = ROOT / "public" / "pos-logo.svg"
svg = SVG_PATH.read_text(encoding="utf-8")
match = re.search(r"data:image/webp;base64,([^\"]+)", svg)
if not match:
    raise SystemExit("No se encontró el logo WebP incrustado en public/pos-logo.svg")

raw = base64.b64decode(match.group(1))
mark = Image.open(io.BytesIO(raw)).convert("RGBA")
bounds = mark.getchannel("A").getbbox()
if bounds:
    mark = mark.crop(bounds)

# Compose the uploaded brand mark on POS's dark navy background.
canvas = Image.new("RGBA", (512, 512), (8, 13, 24, 255))
mark.thumbnail((390, 390), Image.Resampling.LANCZOS)
canvas.alpha_composite(mark, ((512 - mark.width) // 2, (512 - mark.height) // 2))

sizes = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
for density, size in sizes.items():
    destination = ROOT / "android" / "app" / "src" / "main" / "res" / f"mipmap-{density}" / "ic_launcher.png"
    destination.parent.mkdir(parents=True, exist_ok=True)
    canvas.resize((size, size), Image.Resampling.LANCZOS).save(destination, optimize=True)
    print(f"Generated {destination.relative_to(ROOT)} ({size}x{size})")
