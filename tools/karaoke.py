"""Local package authoring. Only Python 3.10+ and ffprobe are required."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import subprocess
import zipfile


def duration(path):
    return float(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "csv=p=0", str(path.absolute())
    ]))


def check(ok, msg):
    if not ok:
        raise ValueError(msg)


def number(x):
    return type(x) in (int, float) and math.isfinite(x)


def label(x):
    return isinstance(x, str) and 0 < len(x.strip()) and len(x) <= 150


def validate(path):
    check(path.stat().st_size <= 3_000_000, "Chart too large")
    s = json.loads(path.read_text(encoding="utf-8-sig"))
    check(s["format"] == "karaoke-song" and s["version"] == 1, "Use karaoke-song v1")
    check(label(s["title"]) and isinstance(s["artist"], str) and len(s["artist"]) <= 150, "Check title and artist")
    name = s["audio"]["backing"]
    check(label(name) and re.fullmatch(r"[^/\\:]+\.(mp3|wav|flac|m4a|ogg|opus|aac)", name, re.I) and ".." not in name, "Use a local audio filename")
    backing = path.parent / name
    check(backing.stat().st_size + path.stat().st_size < 95 * 1024**2, "Package too large")
    d = duration(backing)
    check(number(s["duration"]) and .1 <= s["duration"] <= 720 and abs(s["duration"] - d) <= .5, f"Audio duration is {d:.3f} s. Check song.json (12 minute limit)")
    sha = hashlib.sha256(backing.read_bytes()).hexdigest()
    check(s["audio"].get("sha256", sha) == sha, "Audio checksum differs. Verify timing and replace sha256.")
    s["audio"]["sha256"] = sha
    if "tempo" in s:
        check(20 <= s["tempo"]["bpm"] <= 400 and -10 <= s["tempo"]["firstBeat"] <= s["duration"], "Invalid tempo")
    beats = s.get("beats", [])
    check(all(number(b) and 0 <= b <= s["duration"] and (not i or b > beats[i-1]) for i, b in enumerate(beats)), "Check beat map")
    check(0 < len(s["lyrics"]) <= 20, "Check part count")
    seen = set()
    for p in s["lyrics"]:
        check(label(p["id"]) and p["id"] not in seen and label(p["label"]), "Check part id and label")
        seen.add(p["id"])
        check(0 < len(p["lines"]) <= 5000, "Check line count")
        prev = 0
        for i, line in enumerate(p["lines"]):
            prefix = f'{p["label"]}, line {i+1}'
            words, end = line["words"], line["end"]
            check(0 < len(words) <= 150 and number(end) and end <= s["duration"]+.05, prefix)
            check(isinstance(line.get("rhythm", False), bool) and all(isinstance(line.get(k,""),str) for k in ("section","aside")), prefix+" metadata")
            for j, word in enumerate(words):
                stop = words[j+1]["start"] if j+1 < len(words) else end
                check(isinstance(word["text"], str) and word["text"].strip() and len(word["text"])<=500 and number(word["start"]) and prev <= word["start"] < word.get("end", stop) <= stop, prefix+f", word {j+1}")
            prev = end
            last = max(0, words[0]["start"]-.001)
            for j, n in enumerate(line.get("notes", [])):
                check(last <= n["start"] < n["end"] <= end+.001 and 24 <= n["pitch"] <= 96 and type(n["word"]) is int and 0 <= n["word"] < len(words), prefix+f", note {j+1}")
                last = n["end"]
    return s, backing


def from_lrc(audio, path):
    d = duration(audio)
    data = path.read_text(encoding="utf-8-sig")
    offset = re.search(r"\[offset:([+-]?\d+)\]", data, re.I)
    def seconds(m, s):
        return max(0, int(m)*60+float(s)+(int(offset[1])/1000 if offset else 0))
    rows = []
    for row in data.splitlines():
        text = re.sub(r"\[[^\]]*\]", "", row).strip()
        if text:
            rows.extend((seconds(m,s), text) for m,s in re.findall(r"\[(\d+):(\d+(?:\.\d+)?)\]", row))
    rows.sort()
    lines = []
    for i,(start,text) in enumerate(rows):
        end = min(d, rows[i+1][0] if i+1<len(rows) else d, start+7)
        words = [dict(text=w.strip(), start=seconds(m,s)) for m,s,w in re.findall(r"<(\d+):(\d+(?:\.\d+)?)>([^<]*)", text) if w.strip()]
        if not words:
            tokens = text.split()
            words = [dict(text=w,start=round(start+(end-start)*j/len(tokens),3)) for j,w in enumerate(tokens)]
        lines.append(dict(words=words,end=end))
    return dict(format="karaoke-song",version=1,title=audio.stem,artist="",duration=d,audio=dict(backing=audio.name),lyrics=[dict(id="lead",label="Lead",lines=lines)])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    subs = parser.add_subparsers(dest="cmd", required=True)
    for cmd in ["validate","pack","lrc"]:
        sub = subs.add_parser(cmd)
        sub.add_argument("path", type=Path)
        if cmd != "validate":
            sub.add_argument("other",type=Path)
    args = parser.parse_args()
    try:
        if args.cmd == "lrc":
            song = from_lrc(args.path,args.other)
            with args.path.with_name("song.json").open("x",encoding="utf-8") as f:
                json.dump(song,f,indent=2,ensure_ascii=False)
            print("Created song.json beside the audio. Review estimated timings.")
            return
        s,backing = validate(args.path)
        if args.cmd == "pack":
            with zipfile.ZipFile(args.other,"x",zipfile.ZIP_DEFLATED) as z:
                z.writestr("song.json",json.dumps(s,ensure_ascii=False))
                z.write(backing,backing.name,compress_type=zipfile.ZIP_STORED)
            print("Created", args.other)
        print("Validated",s["title"],"with",len(s["lyrics"]),"part(s)")
    except (ValueError, KeyError, TypeError, OSError, subprocess.CalledProcessError) as e:
        parser.error(str(e))


if __name__ == "__main__":
    main()
