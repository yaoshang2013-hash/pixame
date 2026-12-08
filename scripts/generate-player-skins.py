"""Generate Pixame's original 64x64 pixel-art player skins."""

import json
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
MODEL = json.loads((ROOT / "player.json").read_text(encoding="utf-8"))
PARTS = {part["part"]: part for part in MODEL["models"]}
SKINS = {
    "frost": {
        "skin": "#f0cbb6", "hair": "#e6f4f4", "eyes": "#317caa",
        "shirt": "#568fad", "light": "#c5e9ef", "dark": "#315571",
        "pants": "#3e5b72", "boots": "#243b52", "accent": "#ffffff",
    },
    "mechanic": {
        "skin": "#bc8161", "hair": "#3b2822", "eyes": "#332820",
        "shirt": "#784833", "light": "#dca650", "dark": "#4c3027",
        "pants": "#4b5360", "boots": "#302d30", "accent": "#f2c85b",
    },
    "ranger": {
        "skin": "#d8a47f", "hair": "#503429", "eyes": "#365844",
        "shirt": "#537c50", "light": "#a7bd78", "dark": "#304d36",
        "pants": "#66533a", "boots": "#3f3028", "accent": "#e1c66c",
    },
    "ember": {
        "skin": "#a96f54", "hair": "#29232d", "eyes": "#5b3435",
        "shirt": "#a34c3d", "light": "#ef9a56", "dark": "#642e34",
        "pants": "#4a414b", "boots": "#292830", "accent": "#f5cf77",
    },
}


def rectangles(part):
    box = PARTS[part]["boxes"][0]
    _, _, _, width, height, depth = box["coordinates"]
    u, v = box["textureOffset"]
    return [
        (u + depth + width, v + depth, depth, height),
        (u, v + depth, depth, height),
        (u + depth, v, width, depth),
        (u + depth + width, v, width, depth),
        (u + depth + width + depth, v + depth, width, height),
        (u + depth, v + depth, width, height),
    ]


def rect(draw, x, y, width, height, color):
    draw.rectangle((x, y, x + width - 1, y + height - 1), fill=color)


def make_skin(name, colors):
    image = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    for part in ("head", "body", "right_arm", "left_arm", "right_leg", "left_leg"):
        faces = rectangles(part)
        base = colors["skin"] if part == "head" else colors["shirt"] if part == "body" or part.endswith("_arm") else colors["pants"]
        for index, (x, y, width, height) in enumerate(faces):
            rect(draw, x, y, width, height, colors["dark"] if index == 3 else base)
            if part == "head":
                if index == 2:
                    rect(draw, x, y, width, height, colors["hair"])
                elif index != 3:
                    rect(draw, x, y, width, 2 if index == 5 else 3, colors["hair"])
            elif part.endswith("_arm") and index not in (2, 3):
                rect(draw, x, y + height - 3, width, 3, colors["skin"])
                rect(draw, x, y + height - 4, width, 1, colors["light"])
            elif part.endswith("_leg") and index not in (2, 3):
                rect(draw, x, y + height - 3, width, 3, colors["boots"])

    x, y, _, _ = rectangles("head")[5]
    draw.point((x + 2, y + 4), fill=colors["eyes"])
    draw.point((x + 5, y + 4), fill=colors["eyes"])
    rect(draw, x + 3, y + 6, 2, 1, colors["dark"])
    if name == "mechanic":
        rect(draw, x + 1, y + 2, 6, 1, colors["accent"])
        draw.point((x + 2, y + 3), fill=colors["accent"])
        draw.point((x + 5, y + 3), fill=colors["accent"])
    elif name == "frost":
        rect(draw, x, y + 1, 1, 5, colors["hair"])
        rect(draw, x + 7, y + 1, 1, 5, colors["hair"])

    x, y, _, _ = rectangles("body")[5]
    rect(draw, x, y + 1, 8, 2, colors["light"])
    rect(draw, x + 3, y + 3, 2, 5, colors["dark"])
    rect(draw, x, y + 8, 8, 2, colors["dark"])
    rect(draw, x + 3, y + 8, 2, 2, colors["accent"])
    if name == "frost":
        rect(draw, x + 1, y + 3, 2, 4, colors["light"])
    elif name == "mechanic":
        rect(draw, x + 5, y + 4, 2, 3, colors["accent"])
    elif name == "ranger":
        for step in range(5):
            draw.point((x + 1 + step, y + 2 + step), fill=colors["accent"])
    else:
        draw.point((x + 1, y + 5), fill=colors["accent"])
        draw.point((x + 6, y + 5), fill=colors["accent"])
    return image


destination = ROOT / "assets" / "skins"
destination.mkdir(parents=True, exist_ok=True)
for name, palette in SKINS.items():
    make_skin(name, palette).save(destination / f"{name}.png")
