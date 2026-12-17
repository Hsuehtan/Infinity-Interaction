"""Rebuild this fictional exhibition's original foley and two wordless performances."""
from array import array
from math import exp, pi, sin
from pathlib import Path
from random import Random
from sys import byteorder
import wave

SAMPLE_RATE = 24000
TAU = 2 * pi
OUT = Path(__file__).parent / "audio"


def write(name, samples):
    pcm = array("h", (round(max(-0.98, min(0.98, s)) * 32767) for s in samples))
    if byteorder != "little":
        pcm.byteswap()
    with wave.open(str(OUT / (name + ".wav")), "wb") as fh:
        fh.setparams((1, 2, SAMPLE_RATE, 0, "NONE", ""))
        fh.writeframes(pcm.tobytes())


def fade(t, length, attack, release):
    return max(0, min(1, t / attack, (length - t) / release))


def vocal(name, score, formants, archival):
    rng = Random(71 if archival else 72)
    length = sum(seconds for _, seconds in score)
    phase = 0.0
    total = 0
    frames = []
    for pitch, seconds in score:
        weights = []
        for h in range(1, 15):
            hz = h * pitch
            resonance = sum(g * exp(-0.5 * ((hz - f) / width) ** 2) for f, width, g in formants)
            weights.append((0.32 + resonance) / h ** 1.05)
        for i in range(round(seconds * SAMPLE_RATE)):
            t = i / SAMPLE_RATE
            clock = total / SAMPLE_RATE
            flutter = 0.005 * sin(TAU * (5.2 if archival else 4.4) * clock)
            slide = 0.018 * exp(-t * 9)
            phase = (phase + TAU * pitch * (1 - slide + flutter) / SAMPLE_RATE) % TAU
            vowel = sum(w * sin(phase * h) for h, w in enumerate(weights, 1))
            phrase = fade(clock, length, 0.16, 0.38)
            weight = fade(t, seconds, 0.05, 0.10) * (0.88 + 0.12 * sin(TAU * clock * 0.7))
            noise = rng.uniform(-1, 1) * (0.017 if archival else 0.008)
            frames.append(phrase * (0.40 * vowel * weight + noise))
            total += 1
    # Reflection on the record is short. The live voice has the longer tail of the empty hall.
    delay, level = (653, 0.09) if archival else (3161, 0.17)
    dry = frames + [0.0] * delay
    write(name, (s + (level * dry[i-delay] if i >= delay else 0) for i, s in enumerate(dry)))


def foley(name, length, kind, seed):
    rng = Random(seed)
    low = 0
    frames = []
    for i in range(round(SAMPLE_RATE * length)):
        t = i / SAMPLE_RATE
        n = rng.uniform(-1, 1)
        low = low * 0.85 + n * 0.15
        if kind == "bell":
            value = sum(g * exp(-d*t) * sin(TAU * f*t) for f, g, d in
                        [(391, .32, 1.7), (590, .15, 2.1), (1033, .09, 3.4)])
        elif kind in ("knock", "step"):
            hz = 118 if kind == "knock" else 76
            value = .48 * exp(-16*t) * sin(TAU*hz*t) + low * exp(-7*t)
        elif kind == "breath":
            value = (n*.06 + low*.65) * sin(pi*t/length)**1.2
        elif kind == "chair":
            value = (low*.75 + .14*sin(TAU*(192*t+16*t*t))) * sin(pi*t/length)**2
        elif kind == "room":
            value = .055 * sin(TAU*61*t) + .024 * sin(TAU*123*t+.1) + low*.017
        else:
            value = (low*.88+n*.09) * (.6+.4*sin(TAU*3*t)) * sin(pi*t/length)
        frames.append(value * fade(t,length,.012,.07))
    write(name, frames)


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    for seed, (name, length) in enumerate([("bell",2.4),("cloth",.76),("knock",.40),
                                          ("breath",1.15),("step",.56),("chair",1.33),("room",23.0)]):
        foley(name,length,name,seed)
    vocal("archiveVocal", [(330,.57),(392,.80),(440,1.01),(392,.72),(349,1.8)],
          [(740,130,2),(1410,210,1.9),(2420,270,1.2)], True)
    vocal("liveVocal", [(153,.45),(164.8,3.70)], [(470,115,2.1),(1150,170,1.7),(2120,215,.8)], False)
