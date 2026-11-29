"""Measure matched H.264 ladders on a local reference clip without publishing it."""

import argparse
import hashlib
import json
import re
import subprocess
import tempfile
from pathlib import Path

WIDTH, HEIGHT, FPS = 640, 360, 24
SEGMENT_SECONDS = 4
RUNGS = ((256, 90, 30), (426, 195, 26), (640, 350, 23))


def run(*args, cwd=None):
    try:
        return subprocess.run(
            ["ffmpeg", "-nostdin", "-hide_banner", "-y", "-filter_threads", "2",
             "-filter_complex_threads", "2", *map(str, args)],
            cwd=cwd, capture_output=True, text=True, check=True,
        ).stderr
    except subprocess.CalledProcessError as error:
        raise SystemExit(error.stderr.strip()) from error


def measure(source, start, seconds, vmaf):
    with tempfile.TemporaryDirectory(prefix="streamiq-benchmark-") as directory:
        work = Path(directory)
        reference = work / "reference.mkv"
        normalize = (f"fps={FPS},scale={WIDTH}:{HEIGHT}:force_original_aspect_ratio=decrease:"
                     f"force_divisible_by=2,pad={WIDTH}:{HEIGHT}:(ow-iw)/2:(oh-ih)/2,setsar=1")
        run("-ss", start, "-i", source, "-map", "0:v:0", "-an", "-vf", normalize,
            "-t", seconds, "-pix_fmt", "yuv420p", "-c:v", "ffv1", "-threads", "2", reference)
        count = subprocess.check_output([
            "ffprobe", "-v", "error", "-select_streams", "v:0", "-count_packets",
            "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", str(reference),
        ], text=True).strip()
        if count != str(seconds * FPS):
            raise SystemExit(f"{source.name} does not contain {seconds} full seconds at offset {start}.")

        ladders = {"iq": [], "hls": []}
        for mode, variants in ladders.items():
            for width, rate, crf in RUNGS:
                name = f"{mode}-{width}"
                encoding = ("-crf", crf) if mode == "iq" else ("-b:v", f"{rate}k")
                run("-i", reference, "-an", "-vf", f"scale={width}:-2",
                    "-c:v", "libx264", "-threads", 2, "-preset", "fast", *encoding,
                    "-maxrate", f"{rate}k", "-bufsize", f"{rate}k", "-pix_fmt", "yuv420p",
                    "-g", FPS * SEGMENT_SECONDS, "-keyint_min", FPS * SEGMENT_SECONDS, "-sc_threshold", 0,
                    "-f", "hls", "-hls_time", SEGMENT_SECONDS, "-hls_playlist_type", "vod",
                    "-hls_segment_type", "fmp4", "-hls_fmp4_init_filename", f"{name}-init.mp4",
                    "-hls_segment_filename", work / f"{name}-%d.m4s", work / f"{name}.m3u8")
                init = (work / f"{name}-init.mp4").read_bytes()
                segments = []
                for index in range(seconds // SEGMENT_SECONDS):
                    segment = (work / f"{name}-{index}.m4s").read_bytes()
                    joined = work / "segment.mp4"
                    joined.write_bytes(init + segment)
                    inputs = ("-i", joined, "-ss", index * SEGMENT_SECONDS, "-i", reference,
                              "-t", SEGMENT_SECONDS)
                    align = (f"[0:v]scale={WIDTH}:{HEIGHT},setsar=1,setpts=PTS-STARTPTS[dist];"
                             "[1:v]setpts=PTS-STARTPTS[ref];[dist][ref]")
                    log = run(*inputs, "-lavfi", align + "ssim=shortest=1", "-f", "null", "-")
                    match = re.search(r"All:([0-9.]+)", log)
                    if match is None:
                        raise SystemExit(f"No SSIM result for {source.name}, {name}, segment {index}.")
                    measured = {"bytes": len(segment), "quality": round(float(match[1]) * 100, 4)}
                    if vmaf:
                        run(*inputs, "-lavfi", align + "libvmaf=shortest=1:log_fmt=json:log_path=vmaf.json:n_threads=2",
                            "-f", "null", "-", cwd=work)
                        measured["vmaf"] = round(json.loads((work / "vmaf.json").read_text())["pooled_metrics"]["vmaf"]["mean"], 4)
                    segments.append(measured)
                variants.append({"rate": rate, "initBytes": len(init), "segments": segments})
        return ladders


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("clip", type=Path)
    parser.add_argument("--start", type=float, default=0)
    parser.add_argument("--seconds", type=int, default=12)
    parser.add_argument("--vmaf", action="store_true", help="Also measure VMAF with an FFmpeg libvmaf build")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.start < 0 or args.seconds < SEGMENT_SECONDS or args.seconds % SEGMENT_SECONDS:
        parser.error("Use a non-negative start and a duration divisible by four seconds.")
    filters = subprocess.check_output(["ffmpeg", "-hide_banner", "-filters"], text=True)
    if args.vmaf and not re.search(r"\blibvmaf\b", filters):
        parser.error("--vmaf requires an FFmpeg build with the libvmaf filter.")
    source = args.clip.resolve()
    with source.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    result = {
        "clip": source.stem,
        "sourceSha256": digest,
        "ffmpeg": subprocess.check_output(["ffmpeg", "-version"], text=True).splitlines()[0],
        "startSeconds": args.start,
        "durationSeconds": args.seconds,
        "segmentSeconds": SEGMENT_SECONDS,
        "ladders": measure(source, args.start, args.seconds, args.vmaf),
    }
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
