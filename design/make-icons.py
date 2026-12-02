"""用 Segoe UI Semibold 的 π 生成图标：Seven Station Control 浅底、客户端深底、托盘单独一张、
Android 各密度一套。

改字体或改留白，重跑这个脚本就行，不要手改 png/ico。
"""

import os

from PIL import Image, ImageDraw, ImageFont

GLYPH = "π"
FONT_PATH = r"C:\Windows\Fonts\segoeuib.ttf" # Segoe UI Semibold
FONT_INDEX = 0

INK = (26, 26, 29)
PAPER = (247, 247, 249)

CANVAS = 256
INSET = 8
RADIUS = 0.22 # 圆角占边长比例
OUTLINE = 0.048 # 浅底那圈的描边粗细占边长比例
GLYPH_RATIO = 0.60 # 字形最长边占方块内边的比例

ANDROID_RES = r"E:\Dev\SevenStation\src\SevenStation.Android\app\src\main\res"
DENSITIES = (("mdpi", 1.0), ("hdpi", 1.5), ("xhdpi", 2.0), ("xxhdpi", 3.0), ("xxxhdpi", 4.0))
ADAPTIVE_DP = 108 # adaptive icon canvas
GLYPH_IN_ADAPTIVE = 0.44 # glyph size relative to the canvas; keeps it inside the 72dp safe zone
LEGACY_DP = 48 # legacy launcher icon base size


def glyph_layer(size, color):
    """把 π 画成一张透明的 layer，按包围盒居中。"""
    probe = ImageFont.truetype(FONT_PATH, 400, index=FONT_INDEX)
    left, top, right, bottom = probe.getbbox(GLYPH)
    scale = size / max(right - left, bottom - top)
    font = ImageFont.truetype(FONT_PATH, int(400 * scale), index=FONT_INDEX)

    left, top, right, bottom = font.getbbox(GLYPH)
    width, height = right - left, bottom - top

    layer = Image.new("RGBA", (int(width) + 8, int(height) + 8), (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    draw.text((4 - left, 4 - top), GLYPH, font=font, fill=color)
    return layer


def build(dark):
    """dark=True 给客户端（深底白 π），False 给 Seven Station Control（浅底深 π）。"""
    image = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    box = (INSET, INSET, CANVAS - INSET, CANVAS - INSET)
    radius = int(CANVAS * RADIUS)

    if dark:
        draw.rounded_rectangle(box, radius=radius, fill=(*INK, 255))
        ink = (255, 255, 255, 255)
    else:
        draw.rounded_rectangle(
            box,
            radius=radius,
            fill=(*PAPER, 255),
            outline=(*INK, 255),
            width=int(CANVAS * OUTLINE),
        )
        ink = (*INK, 255)

    inner = int((CANVAS - INSET * 2) * GLYPH_RATIO)
    layer = glyph_layer(inner, ink)
    image.alpha_composite(
        layer,
        (
            (CANVAS - layer.width) // 2,
            (CANVAS - layer.height) // 2,
        ),
    )
    return image


def android_icons():
    """Android launcher icons from the same glyph: adaptive foreground plus legacy square and round."""
    client = build(dark=True)
    for name, scale in DENSITIES:
        folder = os.path.join(ANDROID_RES, "mipmap-" + name)
        os.makedirs(folder, exist_ok=True)

        canvas_size = int(ADAPTIVE_DP * scale)
        layer = glyph_layer(int(canvas_size * GLYPH_IN_ADAPTIVE), (255, 255, 255, 255))
        canvas = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
        canvas.alpha_composite(layer, ((canvas_size - layer.width) // 2, (canvas_size - layer.height) // 2))
        canvas.save(os.path.join(folder, "ic_launcher_foreground.png"))

        legacy = int(LEGACY_DP * scale)
        square = client.resize((legacy, legacy), Image.LANCZOS)
        square.save(os.path.join(folder, "ic_launcher.png"))

        mask = Image.new("L", (legacy, legacy), 0)
        ImageDraw.Draw(mask).ellipse((0, 0, legacy - 1, legacy - 1), fill=255)
        round_icon = square.copy()
        round_icon.putalpha(mask)
        round_icon.save(os.path.join(folder, "ic_launcher_round.png"))


def main():
    console = build(dark=False)
    client = build(dark=True)

    console.save(r"E:\Dev\SevenStation\src\SevenStation.Control\icons\icon.ico",
                 sizes=[(16, 16), (20, 20), (24, 24), (32, 32), (40, 40), (48, 48), (64, 64), (128, 128), (256, 256)])

    # Tray gets its own file: start at 64 so it does not blur when the taskbar scales
    tray = console.resize((64, 64), Image.LANCZOS)
    tray.save(r"E:\Dev\SevenStation\src\SevenStation.Control\icons\tray.png")


    client.save(r"E:\Dev\SevenStation\src\SevenStation.Desktop\icons\icon.ico",
                sizes=[(16, 16), (20, 20), (24, 24), (32, 32), (40, 40), (48, 48), (64, 64), (128, 128), (256, 256)])

    # The mark in the Core web UI empty state: dark background for the light theme, light for the dark theme, one file per theme
    webroot = r"E:\Dev\SevenStation\src\SevenStation.Core\wwwroot"
    client.resize((128, 128), Image.LANCZOS).save(webroot + r"\mark-light.png")
    console.resize((128, 128), Image.LANCZOS).save(webroot + r"\mark-dark.png")

    # Preview: several sizes on one sheet, glance at it after changes
    sizes = (128, 64, 48, 32, 24, 16)
    row_height = 150
    preview = Image.new("RGB", (620, row_height * 2 + 20), (255, 255, 255))
    for row, image in enumerate((console, client)):
        x = 20
        for size in sizes:
            scaled = image.resize((size, size), Image.LANCZOS)
            preview.paste(scaled, (x, 20 + row * row_height + (128 - size) // 2), scaled)
            x += size + 16
    preview.save(r"E:\Dev\SevenStation\design\shots\control-icons-final.png")

    android_icons()
    print("生成 Seven Station Control icon.ico / tray.png、客户端 icon.ico、预览图、Android 各密度图标")


if __name__ == "__main__":
    main()
