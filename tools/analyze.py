# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy==2.2.6", "scipy==1.15.3", "praat-parselmouth==0.4.6"]
# ///
"""Draft monophonic pitch from local vocals or matching mixes. Always review."""
import argparse
import json
from pathlib import Path
import subprocess
import numpy as np
from scipy.signal import correlate
import parselmouth
from karaoke import validate

RATE = 16000


def decode(path):
    raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", str(path.absolute()),
                                   "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"])
    return np.frombuffer(raw, dtype="<f4").astype(float)


def isolate(back, mix):
    n = min(len(back), len(mix))
    span = min(4*RATE, n//4)
    lag = min(RATE, n//10)
    offsets = []
    for center in [int(n*.25), n//2, int(n*.75)]:
        start = center-span//2
        a = back[start:start+span]
        b = mix[start-lag:start+span+lag]
        corr = correlate(b, a, mode="valid", method="fft")
        k = int(np.argmax(corr))
        quality = corr[k]/(np.linalg.norm(a)*np.linalg.norm(b[k:k+span])+1e-10)
        print(f"At {center/RATE:.2f}s mix delay {(k-lag)/16:.2f} ms, correlation {quality:.2f}")
        if quality > .35:
            offsets.append(k-lag)
    if len(offsets)<2 or np.ptp(offsets)>32:
        raise ValueError("Unstable alignment. Inspect edits, drift, source and gain before continuing.")
    offset = int(np.median(offsets))
    aligned = np.pad(mix, (max(0,-offset),len(back)))[max(0,offset):][:len(back)]
    gain = np.dot(aligned,back)/(np.dot(back,back)+1e-10)
    return aligned-back*gain


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("chart",type=Path)
    p.add_argument("output",type=Path)
    p.add_argument("--part",type=int,default=0)
    group=p.add_mutually_exclusive_group(required=True)
    group.add_argument("--mix",type=Path)
    group.add_argument("--lead",type=Path)
    args=p.parse_args()
    song,back=validate(args.chart)
    signal=decode(args.lead) if args.lead else isolate(decode(back),decode(args.mix))
    pitch=parselmouth.Sound(signal,RATE).to_pitch(time_step=.01,pitch_floor=70,pitch_ceiling=900)
    times=pitch.xs()
    freq=pitch.selected_array["frequency"]
    midi=69+12*np.log2(np.maximum(freq,1)/440)
    for line in song["lyrics"][args.part]["lines"]:
        if line.get("rhythm"):
            continue
        notes=[]
        words=line["words"]
        for i,w in enumerate(words):
            end=w.get("end",words[i+1]["start"] if i+1<len(words) else line["end"])
            j,k=np.searchsorted(times,[w["start"],end])
            start=len(notes)
            while j<k:
                if freq[j]==0:
                    j+=1
                    continue
                a=j
                j+=1
                while j<k and freq[j]>0 and abs(midi[j]-np.median(midi[max(a,j-10):j]))<.85:
                    j+=1
                if j-a>=6:
                    notes.append(dict(start=round(float(times[a]),3),end=min(end,round(float(times[j-1]+.01),3)),pitch=round(float(np.median(midi[a:j]))),word=i))
            if len(notes)==start:
                print(f'Review unpitched word at {w["start"]:.3f}s')
        line["notes"]=notes
    with args.output.open("x",encoding="utf-8") as f:
        json.dump(song,f,indent=2,ensure_ascii=False)


if __name__=="__main__":
    main()
