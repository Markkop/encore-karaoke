# /// script
# requires-python = ">=3.10"
# dependencies = ["mido==1.3.3"]
# ///
"""Map one MIDI channel to an already timed karaoke-song v1 part."""
import argparse
import json
from pathlib import Path
import mido
from karaoke import validate


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("chart", type=Path)
    parser.add_argument("melody", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--channel", type=int, default=1, choices=range(1,17))
    parser.add_argument("--offset", type=float, default=0, help="Seconds to add to the MIDI times")
    parser.add_argument("--part", type=int, default=0)
    args = parser.parse_args()
    song, _ = validate(args.chart)
    notes = []
    t = args.offset
    active = None
    for msg in mido.MidiFile(args.melody):
        t += msg.time
        if msg.type not in ("note_on", "note_off") or msg.channel != args.channel-1:
            continue
        if msg.type == "note_on" and msg.velocity:
            if active:
                parser.error(f"Overlapping MIDI at {t:.3f}s. Select a monophonic lead channel.")
            active = (t,msg.note)
        elif active and msg.note == active[1]:
            notes.append((active[0],t,msg.note))
            active = None
    if not notes or active:
        parser.error("Missing melody or incomplete MIDI notes.")
    matched = 0
    for line in song["lyrics"][args.part]["lines"]:
        if line.get("rhythm"):
            continue
        words = line["words"]
        line["notes"] = []
        for i, w in enumerate(words):
            stop = w.get("end",words[i+1]["start"] if i+1<len(words) else line["end"])
            for a,b,n in notes:
                start, end = max(w["start"],round(a,3)), min(stop,round(b,3))
                if end-start >= .01:
                    matched += 1
                    line["notes"].append(dict(start=start,end=end,pitch=n,word=i))
    if not matched:
        parser.error("No notes overlap lyric words. Check the offset.")
    with args.output.open("x",encoding="utf-8") as f:
        json.dump(song,f,indent=2,ensure_ascii=False)
    print("Review",matched,"segments. Check pickups, rests and octave.")


if __name__ == "__main__":
    main()
