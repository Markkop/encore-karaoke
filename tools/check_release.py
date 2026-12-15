"""Check the Git index and built site for accidental inclusion of personal assets."""
from pathlib import Path
import re
import subprocess

files = [Path(p) for p in subprocess.check_output(["git","ls-files","-z"]).decode().split("\0") if p]
files.extend(p for p in Path("dist").rglob("*") if p.is_file())
blocked = set(".wav .flac .mp3 .mp4 .mkv .mov .webm .m4a .aac .opus .ogg .mid .midi .onnx .zip .karaoke .lrc .srt .vtt .npy .bin .pem".split())
for p in files:
    if p.name in ("song.json","chart.json") or p.name.startswith(".env") or p.suffix.lower() in blocked:
        raise SystemExit(f"Private or unexpected asset {p}")
    if p.stat().st_size > 1_500_000:
        raise SystemExit(f"Large file {p}")
    if re.search(rb"data:(?:audio|video)/|-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[a-zA-Z0-9]{30,}",p.read_bytes()):
        raise SystemExit(f"Check {p} for embedded media or secrets")
print("Checked",len(files),"source and build files")
