"""Formation templates. Coordinates are in stage percent, seen from the audience:
x 0-100 (audience left -> audience right), y 0-100 (upstage/back -> downstage/front, audience at y=100)."""
import math

SHAPES = {
    "v": "V shape: point at the front, wings opening to the back",
    "inverted_v": "Inverted V: point at the back, wings coming to the front",
    "lines": "Rows of lines across the stage",
    "staggered": "Staggered window rows so every dancer is visible",
    "diagonal": "One diagonal line from upstage left to downstage right",
    "circle": "Circle in the middle of the stage",
    "pyramid": "Pyramid: one in front, growing rows behind",
    "block": "Tight block / grid in the center",
    "two_groups": "Two groups, one on each side",
    "arc": "Arc / smile facing the audience",
}


def _rows_split(n: int, per_row: int) -> list[int]:
    rows, left = [], n
    while left > 0:
        take = min(per_row, left)
        rows.append(take)
        left -= take
    return rows


def _row(count: int, y: float, x0: float = 15, x1: float = 85, offset: float = 0.0):
    if count == 1:
        return [(50 + offset, y)]
    step = (x1 - x0) / (count - 1)
    return [(x0 + i * step + offset, y) for i in range(count)]


def generate(n: int, shape: str) -> list[tuple[float, float]]:
    if n < 1 or n > 40:
        raise ValueError("number of dancers must be between 1 and 40")
    shape = shape.lower().replace(" ", "_").replace("-", "_")
    if shape not in SHAPES:
        raise ValueError(f"unknown shape '{shape}'. Use one of: {', '.join(SHAPES)}")
    pts: list[tuple[float, float]] = []
    if shape in ("v", "inverted_v"):
        kmax = max(1, math.ceil((n - 1) / 2))
        sx, sy = min(8.0, 40 / kmax), min(9.0, 56 / kmax)
        pts.append((50, 78 if shape == "v" else 22))
        k = 1
        while len(pts) < n:
            dy = -sy * k if shape == "v" else sy * k
            for side in (-1, 1):
                if len(pts) < n:
                    pts.append((50 + side * sx * k, pts[0][1] + dy))
            k += 1
    elif shape == "lines":
        per = max(3, math.ceil(n / math.ceil(n / 7)))
        rs = _rows_split(n, per)
        ys = [30 + i * (40 / max(1, len(rs) - 1)) for i in range(len(rs))] if len(rs) > 1 else [55]
        for c, y in zip(rs, ys):
            pts += _row(c, y)
    elif shape == "staggered":
        per = 4 if n <= 10 else 5
        rs = _rows_split(n, per)
        for i, c in enumerate(rs):
            y = 30 + i * (45 / max(1, len(rs) - 1)) if len(rs) > 1 else 55
            width = 60 if i % 2 == 0 else 48
            pts += _row(c, y, 50 - width / 2, 50 + width / 2)
    elif shape == "diagonal":
        for i in range(n):
            t = i / max(1, n - 1)
            pts.append((15 + 70 * t, 18 + 64 * t))
    elif shape == "circle":
        r = min(32, 10 + 2.2 * n)
        for i in range(n):
            a = 2 * math.pi * i / n - math.pi / 2
            pts.append((50 + r * math.cos(a), 50 + r * 0.8 * math.sin(a)))
    elif shape == "pyramid":
        row, y = 1, 80
        while len(pts) < n:
            c = min(row, n - len(pts))
            width = min(70, 12 * (c - 1))
            pts += _row(c, y, 50 - width / 2, 50 + width / 2)
            row, y = row + 1, y - 13
    elif shape == "block":
        cols = math.ceil(math.sqrt(n))
        rs = _rows_split(n, cols)
        for i, c in enumerate(rs):
            width = 10 * (c - 1)
            pts += _row(c, 40 + i * 11, 50 - width / 2, 50 + width / 2)
    elif shape == "two_groups":
        left = math.ceil(n / 2)
        for g, cnt, cx in ((0, left, 25), (1, n - left, 75)):
            cols = 2 if cnt > 2 else cnt
            for i in range(cnt):
                pts.append((cx + (i % cols - (cols - 1) / 2) * 11, 40 + (i // cols) * 12))
    elif shape == "arc":
        for i in range(n):
            t = i / max(1, n - 1)
            a = math.pi * (0.15 + 0.7 * t)
            pts.append((50 - 38 * math.cos(a), 30 + 38 * math.sin(a)))
    return [(round(min(95, max(5, x)), 1), round(min(95, max(5, y)), 1)) for x, y in pts[:n]]


def describe(points: list[tuple[float, float]]) -> list[str]:
    def area(x, y):
        h = "left" if x < 38 else "right" if x > 62 else "center"
        v = "upstage" if y < 38 else "downstage" if y > 62 else "mid-stage"
        return f"{v} {h} (audience view)"
    return [f"Dancer {i + 1}: ({x}, {y}) - {area(x, y)}" for i, (x, y) in enumerate(points)]
