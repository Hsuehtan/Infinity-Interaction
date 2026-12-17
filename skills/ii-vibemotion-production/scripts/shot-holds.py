"""Locate nearly unchanged picture intervals in a region of an encoded film."""
import argparse
import hashlib
import json
import math
import os
import subprocess
from pathlib import Path


def scan(source, bounds, fps, minimum):
    left, top, right, bottom = bounds
    if not 0 <= left < right <= 1 or not 0 <= top < bottom <= 1:
        raise ValueError("crop coordinates must enclose a rectangle inside the picture")
    crop = f"crop=iw*{right-left}:ih*{bottom-top}:iw*{left}:ih*{top}"
    filters = ",".join([
        f"fps={fps}", crop, "scale=240:120", "format=yuv444p",
        "tblend=all_mode=difference", "lut=y='if(gt(val,6),255,0)'",
        "signalstats", "metadata=mode=print:key=lavfi.signalstats.YAVG:file=-",
    ])
    command = [
        os.environ.get("VM_FFMPEG", "ffmpeg"), "-hide_banner", "-loglevel", "error",
        "-i", str(source), "-map", "0:v:0", "-an", "-vf", filters, "-f", "null", "-",
    ]
    decoded = subprocess.run(command, check=True, stdout=subprocess.PIPE, text=True)
    key = "lavfi.signalstats.YAVG="
    # The binary luma plane averages to 255 times the fraction of changed pixels.
    values = [float(line[len(key):]) for line in decoded.stdout.splitlines() if line.startswith(key)]
    if not values:
        raise ValueError(f"No adjacent sampled frames in {source}")
    windows = []
    first = None
    for index in range(len(values) + 1):
        quiet = index < len(values) and values[index] < 255 * 0.0015
        if quiet and first is None:
            first = index
        elif not quiet and first is not None:
            if (index - first) / fps >= minimum:
                windows.append([round(first / fps, 3), round(index / fps, 3)])
            first = None
    digest = hashlib.sha256()
    with source.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)
    return {"file": source.name, "sha256": digest.hexdigest(), "crop": bounds, "sampleFps": fps,
            "intervalsCompared": len(values), "nearlyStillSeconds": windows}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("film", type=Path)
    parser.add_argument("--crop", type=float, nargs=4, default=[0, 0, 1, 1],
                        metavar=("LEFT", "TOP", "RIGHT", "BOTTOM"))
    parser.add_argument("--fps", type=int, choices=range(1, 25), default=4, metavar="1..24")
    parser.add_argument("--minimum", type=float, default=2, help="shortest reported hold, in seconds")
    args = parser.parse_args()
    if not math.isfinite(args.minimum) or args.minimum <= 0:
        parser.error("--minimum must be positive and finite")
    try:
        print(json.dumps(scan(args.film, args.crop, args.fps, args.minimum), ensure_ascii=False))
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"{error}\n")
