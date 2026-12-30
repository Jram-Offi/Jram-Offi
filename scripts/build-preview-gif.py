"""
Frames captured WebGL 3D Hologram renders inside the exact BIO.SCAN // LIVE chamfered HUD card
and encodes a crisp looping animated GIF (assets/hologram-preview.gif) for GitHub README.
"""

from __future__ import annotations

import argparse
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parent.parent


def chamfer_poly(x: int, y: int, w: int, h: int, c: int) -> list[tuple[int, int]]:
    return [
        (x + c, y),
        (x + w - c, y),
        (x + w, y + c),
        (x + w, y + h - c),
        (x + w - c, y + h),
        (x + c, y + h),
        (x, y + h - c),
        (x, y + c),
    ]


def build_hud_overlay(card_w: int = 324, card_h: int = 420) -> Image.Image:
    overlay = Image.new("RGBA", (card_w, card_h), (0, 0, 0, 0))

    # Outer chamfered panel frame on Midnight Black masking inner 300x396 viewport
    outer = Image.new("RGBA", (card_w, card_h), (8, 11, 18, 255))
    mask = Image.new("L", (card_w, card_h), 255)
    m_draw = ImageDraw.Draw(mask)
    m_draw.polygon(chamfer_poly(12, 12, card_w - 24, card_h - 24, 10), fill=0)
    outer.putalpha(mask)
    overlay = Image.alpha_composite(overlay, outer)
    draw = ImageDraw.Draw(overlay)

    # Card border + chamfer corner brackets (#00D9FF & #FFB547)
    draw.polygon(chamfer_poly(0, 0, card_w - 1, card_h - 1, 14), outline=(0, 163, 255, 115), width=1)
    cyan = (0, 217, 255, 255)
    gold = (255, 181, 71, 255)
    ln = 16
    draw.line([(0, ln), (0, 0), (ln, 0)], fill=cyan, width=2)
    draw.line([(card_w - 1 - ln, 0), (card_w - 1, 0), (card_w - 1, ln)], fill=gold, width=2)
    draw.line([(0, card_h - 1 - ln), (0, card_h - 1), (ln, card_h - 1)], fill=gold, width=2)
    draw.line([(card_w - 1 - ln, card_h - 1), (card_w - 1, card_h - 1), (card_w - 1, card_h - 1 - ln)], fill=cyan, width=2)

    # Bottom subtle scrim for legible JRAM footer inside card
    scrim = Image.new("RGBA", (card_w - 24, 72), (0, 0, 0, 0))
    s_draw = ImageDraw.Draw(scrim)
    for row in range(72):
        a = int((row / 71.0) ** 1.6 * 225)
        s_draw.line([(0, row), (card_w - 25, row)], fill=(8, 11, 18, a))
    overlay.alpha_composite(scrim, (12, card_h - 84))
    draw = ImageDraw.Draw(overlay)

    # Top-left BIO.SCAN // LIVE badge + interactive indicator top-right
    draw.polygon(chamfer_poly(22, 22, 134, 22, 5), fill=(8, 11, 18, 220), outline=(0, 217, 255, 175))
    draw.polygon(chamfer_poly(card_w - 88, 22, 66, 22, 5), fill=(8, 11, 18, 220), outline=(255, 181, 71, 175))

    try:
        font_bold = ImageFont.truetype("consolab.ttf", 14)
        font_sm = ImageFont.truetype("consola.ttf", 10)
        font_sub = ImageFont.truetype("consola.ttf", 11)
    except OSError:
        font_bold = ImageFont.load_default()
        font_sm = font_bold
        font_sub = font_bold

    draw.text((32, 27), "BIO.SCAN // LIVE", fill=(0, 217, 255, 255), font=font_sm)
    draw.text((card_w - 79, 27), "3D WEBGL", fill=(255, 181, 71, 255), font=font_sm)
    draw.text((26, card_h - 54), "JRAM", fill=(232, 237, 245, 255), font=font_bold)
    draw.text((26, card_h - 36), "Creating Beyond Limits.", fill=(255, 181, 71, 255), font=font_sub)

    return overlay


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--frames-dir", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=ROOT / "assets" / "hologram-preview.gif")
    parser.add_argument("--fps", type=int, default=11)
    args = parser.parse_args()

    frame_paths = sorted(args.frames_dir.glob("frame_*.png"))
    if not frame_paths:
        raise SystemExit(f"No frames found in {args.frames_dir}")

    card_w, card_h = 324, 420
    inner_w, inner_h = card_w - 24, card_h - 24
    hud_overlay = build_hud_overlay(card_w, card_h)
    composed_frames: list[Image.Image] = []

    for fp in frame_paths:
        raw = Image.open(fp).convert("RGBA")
        if raw.size != (inner_w, inner_h):
            raw = raw.resize((inner_w, inner_h), Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", (card_w, card_h), (8, 11, 18, 255))
        canvas.alpha_composite(raw, (12, 12))
        canvas = Image.alpha_composite(canvas, hud_overlay)
        # Quantize cleanly for crisp dark-mode GIF well under GitHub 5MB limit
        q = canvas.convert("RGB").quantize(colors=96, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG)
        composed_frames.append(q)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    duration_ms = int(round(1000 / args.fps))
    composed_frames[0].save(
        args.out,
        save_all=True,
        append_images=composed_frames[1:],
        duration=duration_ms,
        loop=0,
        optimize=True,
    )
    print(f"Saved animated 3D WebGL preview GIF ({len(composed_frames)} frames) -> {args.out} ({args.out.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
