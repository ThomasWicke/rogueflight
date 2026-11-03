"""Cut the separate sprites out of a generated sheet on flat #FF00FF (suns, clouds, crowd members, set pieces).

Usage: python cut_sheet.py sheet.png out-prefix [--min=1500] [--gap=10] [--pad=6] [--height=N] [--quality=Q] [--one]
Run with a Python that has numpy, scipy and Pillow (e.g. the ComfyUI venv). The magenta is keyed out (soft edges, pink
fringe removed, as in key_layer.py), the sprites are found as connected shapes (pieces closer than --gap px count as one,
so a pennant held a little apart stays with its holder; specks under --min px are dropped), sorted in reading order (rows
top to bottom, then left to right) and saved as out-prefix-1.webp, -2 ... cropped with --pad px of transparent margin.
--height scales every sprite by the same factor so the tallest is N px high (sizes stay comparable within a sheet).
--one keeps the whole keyed picture as a single sprite (a set piece that isn't a sheet), cropped to its content.
Prints each sprite's file, size and its box in the sheet.
"""
import sys
import numpy as np
from PIL import Image
from scipy import ndimage

args = [x for x in sys.argv[1:] if not x.startswith('--')]
opts = dict(x[2:].split('=', 1) if '=' in x else (x[2:], '1') for x in sys.argv[1:] if x.startswith('--'))
src, prefix = args[0], args[1]
MIN, GAP, PAD, Q = int(opts.get('min', 1500)), int(opts.get('gap', 10)), int(opts.get('pad', 6)), int(opts.get('quality', 86))


def key(path):
    a = np.asarray(Image.open(path).convert('RGB')).astype(np.float32) / 255
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mag = np.clip(np.minimum(r, b) - g, 0, 1)                     # how magenta: red and blue high, green low
    alpha = 1 - np.clip((mag - 0.18) / (0.55 - 0.18), 0, 1)       # soft ramp between surely sprite and surely magenta
    spill = np.clip(np.minimum(r, b) - g, 0, None)                # despill the pink fringe on soft edges
    edge = alpha < 0.999
    r2 = np.where(edge, r - spill * 0.9, r); b2 = np.where(edge, b - spill * 0.9, b)
    return np.dstack([np.clip(r2, 0, 1), g, np.clip(b2, 0, 1), alpha])


a = key(src)
solid = a[..., 3] > 0.5
if 'one' in opts:
    ys, xs = np.where(solid)
    boxes = [(ys.min(), xs.min(), ys.max() + 1, xs.max() + 1)]
else:
    lab, n = ndimage.label(ndimage.binary_dilation(solid, iterations=GAP))
    boxes = []
    for i, sl in enumerate(ndimage.find_objects(lab), 1):
        part = solid[sl] & (lab[sl] == i)
        if part.sum() < MIN:
            continue
        ys, xs = np.where(part)
        boxes.append((sl[0].start + ys.min(), sl[1].start + xs.min(), sl[0].start + ys.max() + 1, sl[1].start + xs.max() + 1))
    # reading order: a sprite starts a new row when its top is below the middle of the row's first sprite
    boxes.sort(key=lambda b: b[0])
    rows = []
    for b in boxes:
        if rows and b[0] < (rows[-1][0][0] + rows[-1][0][2]) / 2:
            rows[-1].append(b)
        else:
            rows.append([b])
    boxes = [b for row in rows for b in sorted(row, key=lambda b: b[1])]

scale = 1.0
if 'height' in opts:
    scale = int(opts['height']) / max(y1 - y0 for y0, _, y1, _ in boxes)
H, W = solid.shape
for i, (y0, x0, y1, x1) in enumerate(boxes, 1):
    y0, x0, y1, x1 = max(0, y0 - PAD), max(0, x0 - PAD), min(H, y1 + PAD), min(W, x1 + PAD)
    im = Image.fromarray((a[y0:y1, x0:x1] * 255).round().astype(np.uint8), 'RGBA')
    if scale != 1.0:
        im = im.resize((max(1, round(im.width * scale)), max(1, round(im.height * scale))), Image.LANCZOS)
    out = f'{prefix}-{i}.webp' if len(boxes) > 1 or 'one' not in opts else f'{prefix}.webp'
    im.save(out, quality=Q, method=6)
    print(out, im.size, tuple(int(v) for v in (x0, y0, x1, y1)))
