"""Refresh only synthetic Noida points. Never send passenger records."""

import os, json, time, subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[1]
source = os.getenv("OSRM_BASE_URL", "https://router.project-osrm.org")
centres = [
    (77.348, 28.574),
    (77.335, 28.599),
    (77.349, 28.596),
    (77.358, 28.584),
    (77.365, 28.569),
    (77.338, 28.555),
    (77.338, 28.566),
    (77.324, 28.571),
    (77.313, 28.583),
]
ids = [-1]
points = centres[:1]
for i, n in enumerate([5, 5, 6, 4, 5, 4, 5, 4]):
    for j, (x, y) in enumerate(
        [(0, 0), (6, 3), (-4, 5), (3, -4), (-5, -3), (0, 7)][:n]
    ):
        ids.append(i * 100 + j)
        points.append(
            [
                round(centres[i + 1][0] + x * 0.001, 5),
                round(centres[i + 1][1] + y * 0.001, 5),
            ]
        )


def request(kind, idx, opts):
    time.sleep(1.3)
    coords = ";".join(f"{points[k][0]},{points[k][1]}" for k in idx)
    url = f"{source}/{kind}/v1/driving/{coords}?{opts}"
    raw = subprocess.check_output(
        [
            "curl",
            "--retry",
            "2",
            "-fsSL",
            "-A",
            "EcoRoute-hackathon/1.0 (github.com/adityaraj3532/EcoPath)",
            url,
        ]
    )
    return json.loads(raw)


if __name__ == "__main__":
    res = request("table", range(len(ids)), "annotations=duration,distance")
    matrix = dict(ids=ids, points=points, d=res["distances"], t=res["durations"])
    assert all(
        v is not None for name in ["d", "t"] for row in matrix[name] for v in row
    )
    (root / "data/roads.json").write_text(json.dumps(matrix))
    print([int(p["distance"]) for p in res["sources"]])
