"""시상식 느낌의 배경음을 코드로 합성해 highlight.mp4 에 넣는다. (파이썬 기본 기능 + ffmpeg, AI 생성 없음)
실행: python make_highlight.py 다음에 python make_music.py
"""
import math
import os
import random
import subprocess
import wave
from array import array

from make_highlight import FADE, HERE, SCENES, TOTAL

SR = 44100
LEN = round(TOTAL * SR)
L, R = [0.0] * LEN, [0.0] * LEN
random.seed(2026)

# 사진이 바뀌는 한가운데가 각 마디의 첫 박. 한 마디 = 한 장면
DOWN = [s[0] + FADE / 2 for s in SCENES[1:]]     # 사진 1~7, 마지막 화면
BAR = DOWN[1] - DOWN[0]
BEAT = BAR / 4
INTRO = DOWN[0] - BAR

NOTE = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def hz(n):
    return 440 * 2 ** ((NOTE[n[0]] + 12 * (int(n[1]) + 1) - 69) / 12)


def table(harmonics):
    size = 2048
    t = [sum(a * math.sin(2 * math.pi * k * i / size) for k, a in harmonics) for i in range(size)]
    top = max(map(abs, t))
    return [v / top for v in t]


BRASS = table([(k, 1 / k ** 1.25) for k in range(1, 11)])
PLUCK = table([(1, 1), (2, .5), (3, .25), (4, .12)])
BELL = table([(1, 1), (3, .25), (5, .12)])
BASS = table([(1, 1), (2, .35), (3, .1)])


def play(tab, n, at, dur, vol, pan=0.0, attack=.006, decay=0.0, release=.06, detune=0.0):
    """decay 가 있으면 점점 사라지는 소리(튕김·종), 없으면 이어지는 소리(금관)."""
    start, count = round(at * SR), round((dur + release) * SR)
    gl, gr = vol * math.sqrt((1 - pan) / 2), vol * math.sqrt((1 + pan) / 2)
    for d in ((-detune, detune) if detune else (0,)):
        step, ph = hz(n) * (1 + d) * 2048 / SR, 0.0
        for i in range(min(count, LEN - start)):
            s = i / SR
            env = min(1, s / attack)
            if decay:
                env *= math.exp(-s / decay)
            if s > dur:
                env *= max(0, 1 - (s - dur) / release)
            v = tab[int(ph) & 2047] * env
            ph += step
            L[start + i] += v * gl
            R[start + i] += v * gr


def noise(at, dur, vol, decay, bright=True, pan=0.0):
    start, last = round(at * SR), 0.0
    for i in range(min(round(dur * SR), LEN - start)):
        x = random.uniform(-1, 1)
        v = (x - last if bright else (x + last) / 2) * vol * math.exp(-i / SR / decay)
        last = x
        L[start + i] += v * (1 - pan)
        R[start + i] += v * (1 + pan)


def kick(at, vol=.5):
    start, ph = round(at * SR), 0.0
    for i in range(min(round(.22 * SR), LEN - start)):
        s = i / SR
        ph += 2 * math.pi * (48 + 90 * math.exp(-s / .03)) / SR
        v = math.sin(ph) * vol * math.exp(-s / .08)
        L[start + i] += v
        R[start + i] += v


def brass(notes, at, dur, vol=.13):
    for k, n in enumerate(notes):
        play(BRASS, n, at, dur, vol, pan=(-.4, 0, .4, .2)[k % 4], attack=.03, release=.12, detune=.0025)


def bells(notes, at, gap=.07, vol=.12, decay=.5):
    for k, n in enumerate(notes):
        play(BELL, n, at + k * gap, 1.4, vol, pan=-.4 + .8 * k / len(notes), decay=decay)


# 제목: 팡파르 "빠밤빠 빠-암"
third = BEAT / 3
for k in range(3):
    brass(["G4", "C5", "E5"], INTRO + k * third, third * .7, .12)
brass(["C4", "G4", "C5", "E5"], INTRO + BEAT, BEAT * 1.6, .13)
brass(["D4", "G4", "B4", "G5"], INTRO + BEAT * 3, BEAT * .85, .13)
kick(INTRO + BEAT)
noise(INTRO + BEAT, 1.2, .07, .35)

# 사진 1~6: (화음, 베이스, 멜로디 8분음표, 상 이름이 뜰 때 울리는 종)
BARS = [
    (["C4", "E4", "G4"], "C3", ["G4", 0, "C5", "D5", "E5", 0, "G5", 0], ["C6", "E6", "G6"]),
    (["A3", "C4", "E4"], "A2", ["E5", 0, "C5", "B4", "A4", 0, "C5", 0], ["A5", "C6", "E6"]),
    (["F3", "A3", "C4"], "F2", ["A4", 0, "C5", "F5", "A5", 0, "G5", "F5"], ["F5", "A5", "C6"]),
    (["G3", "B3", "D4"], "G2", ["D5", 0, "G5", "F5", "D5", 0, "B4", 0], ["G5", "B5", "D6"]),
    (["C4", "E4", "G4"], "C3", ["C5", 0, "E5", "G5", "E5", 0, "C5", 0], ["C6", "E6", "G6"]),
    (["F3", "A3", "C4"], "F2", ["F5", 0, "A5", 0, "G5", 0, "B5", 0], ["F5", "A5", "C6", "F6"]),
]
for b, (chord, low, tune, chime) in enumerate(BARS):
    t0, grand = DOWN[b], b == 5
    bells(chime, t0 + .12)
    for q in range(4):
        t = t0 + q * BEAT
        up = grand and q >= 2                     # 대상 장면은 뒤 두 박에서 G 화음으로
        now = ["G3", "B3", "D4"] if up else chord
        play(BASS, "G2" if up else low, t, BEAT * .7, .26, decay=.4)
        for k, n in enumerate(now):
            play(PLUCK, n, t + BEAT / 2, BEAT * .4, .1, pan=(-.5, 0, .5)[k], decay=.14)
        kick(t, .42 if q % 2 == 0 else .2)
        if q % 2:
            noise(t, .15, .1, .04, bright=False)
        noise(t + BEAT / 2, .05, .035, .015, pan=.3)
    for e, n in enumerate(tune):
        if n:
            play(PLUCK, n, t0 + e * BEAT / 2, BEAT * .8, .17, pan=.1, decay=.28)
    if grand:                                     # 영예의 대상: 금관과 심벌
        brass(["F4", "A4", "C5", "F5"], t0, BEAT * 1.8, .13)
        brass(["G4", "B4", "D5", "G5"], t0 + BEAT * 2, BEAT * 1.7, .13)
        noise(t0, 1.8, .13, .5)
# 대상 발표 직전 두 박: 점점 커지는 드럼롤
steps = 22
for k in range(steps):
    noise(DOWN[4] + BEAT * 2 + k * BEAT * 2 / steps, .07, .03 + .11 * k / steps, .03, bright=False)

# 케이크: 오르골만 조용히, 마지막 화면: 느려지며 마무리
for k, n in enumerate(["A5", "E5", "C5", "E5", "G5", "D5", "B4", "D5"]):
    play(BELL, n, DOWN[6] + k * BEAT / 2, 1.2, .16, pan=-.2 + .05 * k, decay=.55)
for n, at in (("A3", 0), ("G3", 2)):
    play(PLUCK, n, DOWN[6] + at * BEAT, BEAT * 1.9, .13, decay=.8)
for n, at in (("E5", 0), ("G5", .3), ("C6", .66)):
    play(BELL, n, DOWN[7] + at, 2, .17, decay=.8)
for n in ("C3", "G3", "E4"):
    play(PLUCK, n, DOWN[7] + .66, 1.8, .1, decay=.9)

# 마지막 0.6초는 화면과 함께 서서히 줄인다
for i in range(round(.6 * SR)):
    g = i / (.6 * SR)
    L[LEN - 1 - i] *= g
    R[LEN - 1 - i] *= g

top = max(max(map(abs, L)), max(map(abs, R)))
pcm = array("h", (round(v / top * 26000) for pair in zip(L, R) for v in pair))
wav, video, tmp = HERE / "_music.wav", HERE / "highlight.mp4", HERE / "_with_music.mp4"
with wave.open(str(wav), "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())
# 약한 울림을 더하고 휴대폰에서 듣기 좋은 크기로 맞춘다. 화면은 다시 압축하지 않는다
subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(video), "-i", str(wav),
                "-map", "0:v", "-map", "1:a", "-c:v", "copy",
                "-af", f"aecho=0.9:0.8:45|85|130:0.18|0.12|0.07,loudnorm=I=-16:TP=-1.5:LRA=11,"
                       f"aresample={SR},atrim=0:{TOTAL}",
                "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(tmp)], check=True)
os.replace(tmp, video)
wav.unlink()
print("완료: 음악을 넣었어요")
