# Frames the raw app captures (capture-screenshots.mjs) for the App Store:
# 1290x2796, CGA ground color, an orange eyebrow + headline caption, and the
# real screen below it. Output: ios-app/store/screenshots/appstore/*.png
# Run: python3 ios-app/store/compose-screenshots.py
from PIL import Image, ImageDraw, ImageFont
import os
HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "screenshots", "raw")
OUT = os.path.join(HERE, "screenshots", "appstore")
os.makedirs(OUT, exist_ok=True)
FONT = "/usr/share/fonts/opentype/inter/Inter-{}.otf"
eyebrow_font = ImageFont.truetype(FONT.format("Bold"), 44)
head_font = ImageFont.truetype(FONT.format("ExtraBold"), 96)
INK, BRAND, GROUND, LINE = (245, 247, 250), (253, 77, 1), (11, 13, 16), (68, 80, 100)
SHOTS = [
    ("01-recommendation.png", "PERSONALIZED", "One program,\nmatched to you"),
    ("02-workout.png", "SIMPLE BY DESIGN", "Your week,\nalready planned"),
    ("03-personal-trainer.png", "CGA PULSE", "A personal trainer\nthat adapts"),
    ("04-exercise-tracking.png", "EVERY EXERCISE", "Demonstrated\nand tracked"),
    ("05-readiness.png", "READINESS", "Train to how\nyou feel today"),
    ("06-progress.png", "PROGRESS", "See your\nstrength build"),
    ("07-free-week.png", "STRENGTH FOR LIFE", "Start with a\nfree week"),
]
W, H = 1290, 2796
for name, eyebrow, headline in SHOTS:
    canvas = Image.new("RGB", (W, H), GROUND)
    d = ImageDraw.Draw(canvas)
    d.rectangle((0, 0, W, 10), fill=BRAND)
    d.text((96, 150), eyebrow, font=eyebrow_font, fill=BRAND)
    d.multiline_text((96, 220), headline, font=head_font, fill=INK, spacing=14)
    shot = Image.open(os.path.join(RAW, name)).convert("RGB")
    top = 560
    scale = (H - top - 60) / shot.height
    sw, sh = int(shot.width * scale), int(shot.height * scale)
    shot = shot.resize((sw, sh), Image.LANCZOS)
    x = (W - sw) // 2
    mask = Image.new("L", (sw, sh), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, sw - 1, sh - 1), radius=56, fill=255)
    d.rounded_rectangle((x - 4, top - 4, x + sw + 3, top + sh + 3), radius=60, outline=LINE, width=4)
    canvas.paste(shot, (x, top), mask)
    canvas.save(os.path.join(OUT, name))
    print("wrote", name)
