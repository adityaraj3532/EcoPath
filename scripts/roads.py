"""Refresh only synthetic Kalyan points. Never send passenger records."""

import os, json, time, subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[1]
source = os.getenv("OSRM_BASE_URL", "https://router.project-osrm.org")
# Synthetic boarding points in longitude, latitude order
routes = [
[(73.123,19.254),(73.127,19.255),(73.131,19.254),(73.134,19.252)],
[(73.136,19.261),(73.14,19.259),(73.142,19.256),(73.134,19.256)],
[(73.125,19.244),(73.128,19.246),(73.131,19.247),(73.135,19.248)],
[(73.129,19.237),(73.133,19.239),(73.135,19.242),(73.138,19.245)],
[(73.13,19.231),(73.134,19.233),(73.138,19.236),(73.141,19.238)],
[(73.15,19.233),(73.148,19.236),(73.146,19.24),(73.145,19.243)],
[(73.161,19.252),(73.158,19.25),(73.155,19.248),(73.152,19.246)],
[(73.154,19.26),(73.15,19.257),(73.148,19.255),(73.15,19.251)],
[(73.119,19.246),(73.122,19.249),(73.125,19.251)],
[(73.137,19.252),(73.14,19.251),(73.143,19.25)]]
ids=[-1]+[100*i+j for i,r in enumerate(routes) for j in range(len(r))]
points=[(73.1461,19.2489)]+[xy for r in routes for xy in r]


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
