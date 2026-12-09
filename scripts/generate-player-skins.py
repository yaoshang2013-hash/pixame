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
    "bunny": {
        "skin": "#f0bfaa", "hair": "#704438", "eyes": "#413141",
        "shirt": "#edb4b8", "light": "#ffe1d9", "dark": "#a65f73",
        "pants": "#9f7d8c", "boots": "#725868", "accent": "#fff5e8",
    },
    "wayfarer": {
        "skin": "#c98f71", "hair": "#5c332a", "eyes": "#365552",
        "shirt": "#3e7880", "light": "#a8d1b4", "dark": "#284950",
        "pants": "#756449", "boots": "#493d35", "accent": "#e6bf71",
    },
    "nova": {
        "skin": "#b88772", "hair": "#29283d", "eyes": "#80f7ed",
        "shirt": "#424d70", "light": "#82d8dd", "dark": "#252d49",
        "pants": "#313b58", "boots": "#20273a", "accent": "#efba74",
    },
    "street": {
        "skin": "#d9a484", "hair": "#332b3e", "eyes": "#54354d",
        "shirt": "#8f72ae", "light": "#e0c9df", "dark": "#524365",
        "pants": "#495064", "boots": "#292f43", "accent": "#f5d894",
    },
    "grove": {
        "skin": "#b98268", "hair": "#392d2a", "eyes": "#335044",
        "shirt": "#5b8056", "light": "#c1d69b", "dark": "#354e3d",
        "pants": "#776b4d", "boots": "#4a3e34", "accent": "#f2cd7a",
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
                elif index == 4:
                    rect(draw, x, y, width, height, colors["hair"])
                elif index in (0, 1):
                    rect(draw, x, y, width, 3, colors["hair"])
                    rect(draw, x if index == 0 else x + width - 2, y + 3, 2, 4, colors["hair"])
                elif index != 3:
                    rect(draw, x, y, width, 2, colors["hair"])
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
    if name in ("bunny", "wayfarer", "nova", "street", "grove"):
        face_x, face_y, _, _ = rectangles("head")[5]
        rect(draw, face_x + 1, face_y + 3, 2, 2, "#fff9ec")
        rect(draw, face_x + 5, face_y + 3, 2, 2, "#fff9ec")
        draw.point((face_x + 2, face_y + 4), fill=colors["eyes"])
        draw.point((face_x + 5, face_y + 4), fill=colors["eyes"])
        draw.point((face_x + 3, face_y + 6), fill=colors["dark"])
        rect(draw, face_x, face_y + 1, 2, 3, colors["hair"])
        rect(draw, face_x + 5, face_y, 3, 2, colors["hair"])
        if name == "bunny":
            draw.point((face_x + 1, face_y + 5), fill="#e8959c")
            draw.point((face_x + 6, face_y + 5), fill="#e8959c")
            rect(draw, x, y, 8, 2, colors["light"])
            rect(draw, x + 1, y + 4, 6, 4, "#f7cbd0")
            rect(draw, x + 2, y + 5, 4, 2, colors["accent"])
            draw.point((x + 3, y + 6), fill=colors["dark"])
        elif name == "wayfarer":
            rect(draw, x, y + 1, 8, 2, "#e5aa68")
            rect(draw, x + 5, y + 2, 2, 5, "#e5aa68")
            for step in range(6):
                draw.point((x + 1 + min(step, 5), y + 3 + step), fill="#d5aa6b")
            rect(draw, x + 1, y + 8, 3, 3, "#9d7048")
            draw.point((x + 2, y + 9), fill=colors["accent"])
        elif name == "nova":
            rect(draw, face_x + 1, face_y + 3, 6, 2, "#245d70")
            rect(draw, face_x + 2, face_y + 3, 4, 1, colors["light"])
            rect(draw, x + 1, y + 2, 6, 6, colors["dark"])
            rect(draw, x + 3, y + 3, 2, 3, colors["light"])
            rect(draw, x, y + 9, 8, 1, colors["accent"])
        elif name == "street":
            rect(draw, x + 1, y + 1, 6, 3, colors["light"])
            rect(draw, x + 2, y + 2, 4, 1, colors["dark"])
            rect(draw, x + 2, y + 6, 4, 3, colors["dark"])
            rect(draw, x + 3, y + 7, 2, 1, colors["accent"])
        else:
            rect(draw, x, y + 1, 8, 2, colors["light"])
            for step in range(5):
                draw.point((x + 1 + step, y + 3 + step), fill=colors["accent"])
            rect(draw, x + 4, y + 7, 3, 3, "#81603e")
            draw.point((x + 5, y + 8), fill=colors["accent"])
        for arm in ("right_arm", "left_arm"):
            ax, ay, width, _ = rectangles(arm)[5]
            rect(draw, ax, ay + 2, width, 1, colors["dark"])
            rect(draw, ax, ay + 7, width, 1, colors["light"])
        for leg in ("right_leg", "left_leg"):
            lx, ly, width, _ = rectangles(leg)[5]
            rect(draw, lx, ly + 8, width, 1, colors["dark"])
            rect(draw, lx + 1, ly + 10, max(1, width - 2), 1, colors["light"])
        outer = rectangles("headwear")
        for index in (0, 1, 2, 4):
            hx, hy, width, height = outer[index]
            if index in (2, 4):
                rect(draw, hx, hy, width, height, colors["hair"])
            else:
                rect(draw, hx, hy, width, 3, colors["hair"])
                rect(draw, hx if index == 0 else hx + width - 2, hy + 3, 2, height - 3, colors["hair"])
        hx, hy, _, _ = outer[5]
        rect(draw, hx, hy, 8, 1, colors["hair"])
        if name == "bunny":
            rect(draw, hx, hy + 1, 2, 2, colors["hair"])
            rect(draw, hx + 5, hy + 1, 3, 1, colors["hair"])
            draw.point((hx + 6, hy + 1), fill=colors["accent"])
        elif name == "wayfarer":
            rect(draw, hx, hy + 1, 5, 1, colors["hair"])
            rect(draw, hx, hy + 2, 1, 2, colors["hair"])
            draw.point((hx + 6, hy), fill=colors["accent"])
        elif name == "nova":
            rect(draw, hx, hy + 1, 2, 3, colors["dark"])
            rect(draw, hx + 6, hy + 1, 2, 3, colors["dark"])
            rect(draw, hx + 2, hy, 4, 1, colors["light"])
        elif name == "street":
            rect(draw, hx + 1, hy + 1, 5, 1, colors["hair"])
            rect(draw, hx + 4, hy + 2, 2, 1, colors["hair"])
            draw.point((hx + 1, hy + 1), fill=colors["light"])
        else:
            rect(draw, hx, hy + 1, 2, 4, colors["hair"])
            rect(draw, hx + 6, hy + 1, 2, 4, colors["hair"])
            draw.point((hx + 1, hy + 1), fill=colors["accent"])
        jx, jy, _, _ = rectangles("jacket")[5]
        rect(draw, jx, jy + 8, 8, 1, colors["dark"])
        if name in ("wayfarer", "grove"):
            for step in range(5):
                draw.point((jx + 1 + step, jy + 2 + step), fill=colors["accent"])
        elif name == "nova":
            rect(draw, jx + 3, jy + 3, 2, 2, colors["light"])
    return image


if __name__ == "__main__":
    destination = ROOT / "assets" / "skins"
    destination.mkdir(parents=True, exist_ok=True)
    for name, palette in SKINS.items():
        make_skin(name, palette).save(destination / f"{name}.png")
