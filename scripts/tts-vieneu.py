#!/usr/bin/env python3
"""Tạo giọng đọc miền Tây cho một tập bằng VieNeu-TTS.

Chạy:
  .venv-tts/bin/python scripts/tts-vieneu.py tap-01
  .venv-tts/bin/python scripts/tts-vieneu.py tap-01 --voice "Mỹ Duyên" --speed 0.95
  .venv-tts/bin/python scripts/tts-vieneu.py --list-voices

Script đọc episodes/<id>/props.json, tạo file wav cho từng cảnh trong
public/audio/<id>/, rồi ghi lại props.json:
  - scene.voiceover = "audio/<id>/<cảnh>.wav"
  - scene.durationInSeconds được nới ra nếu giọng đọc dài hơn cảnh.
"""
import argparse
import json
import math
import sys
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EPISODES_DIR = ROOT / "episodes"
PUBLIC_DIR = ROOT / "public"

# Giọng miền Nam của VieNeu v3 Turbo. Thục Đoan đọc chậm, ấm, hợp kể chuyện.
DEFAULT_VOICE = "Thục Đoan"
SOUTH_VOICES = ["Thục Đoan", "Mỹ Duyên", "Kim Thanh", "Thái Sơn", "Minh Triết", "Đức Trí", "Thùy Dung", "Adam"]


def scene_text(scene: dict) -> str:
    kind = scene.get("type")
    if kind in ("hook", "title"):
        title = scene.get("title", "")
        subtitle = scene.get("subtitle", "").replace(" · ", ", ")
        return f"{title}. {subtitle}".strip()
    if kind in ("story", "dish"):
        return " ".join(scene.get("captions", [])).strip()
    if kind == "quote":
        return scene.get("text", "").strip()
    if kind == "outro":
        title = scene.get("title", "")
        message = scene.get("message", "")
        return f"{title}. {message}".strip()
    return ""


def wav_seconds(path: Path) -> float:
    with wave.open(str(path), "rb") as w:
        return w.getnframes() / float(w.getframerate())


def main() -> int:
    parser = argparse.ArgumentParser(description="Tạo giọng đọc VieNeu cho một tập.")
    parser.add_argument("episode", nargs="?", help="Mã tập, ví dụ tap-01")
    parser.add_argument("--voice", default=DEFAULT_VOICE, help=f"Tên giọng (mặc định: {DEFAULT_VOICE})")
    parser.add_argument("--speed", type=float, default=0.95, help="Tốc độ đọc (mặc định 0.95, chậm rãi)")
    parser.add_argument("--force", action="store_true", help="Tạo lại cả file đã có")
    parser.add_argument("--list-voices", action="store_true", help="In danh sách giọng có sẵn rồi thoát")
    args = parser.parse_args()

    from vieneu import Vieneu

    if args.list_voices:
        tts = Vieneu()
        for label, voice_id in tts.list_preset_voices():
            print(f"- {label} ({voice_id})")
        return 0

    if not args.episode:
        parser.error("Cần mã tập, ví dụ: tap-01")

    episode_id = args.episode
    props_path = EPISODES_DIR / episode_id / "props.json"
    if not props_path.exists():
        print(f"Không tìm thấy {props_path}", file=sys.stderr)
        return 1

    props = json.loads(props_path.read_text(encoding="utf-8"))
    episode = props.get("episode") or {}
    scenes = episode.get("scenes") or []
    if not scenes:
        print("props.json không có cảnh nào.", file=sys.stderr)
        return 1

    out_dir = PUBLIC_DIR / "audio" / episode_id
    out_dir.mkdir(parents=True, exist_ok=True)

    print(f"Đang tải VieNeu-TTS (lần đầu sẽ tải model, hơi lâu)...")
    tts = Vieneu()

    changed = False
    for index, scene in enumerate(scenes, start=1):
        text = scene_text(scene)
        if not text:
            continue
        name = f"{index:02d}-{scene.get('type', 'scene')}.wav"
        rel = f"audio/{episode_id}/{name}"
        target = PUBLIC_DIR / rel
        need_generate = args.force or not target.exists()

        if need_generate:
            print(f"[{index}/{len(scenes)}] Đọc: {text[:60]}...")
            audio = tts.infer(text, voice=args.voice, speed=args.speed)
            tts.save(audio, str(target))
        else:
            print(f"[{index}/{len(scenes)}] Đã có {rel}, bỏ qua (dùng --force để tạo lại).")

        seconds = wav_seconds(target)
        scene["voiceover"] = rel
        # Chừa 1 giây nghỉ sau giọng đọc để cảnh không bị cắt ngang.
        needed = math.ceil((seconds + 1.0) * 2) / 2
        old = float(scene.get("durationInSeconds") or 0)
        if needed > old:
            scene["durationInSeconds"] = needed
            print(f"    Giọng đọc {seconds:.1f}s -> nới cảnh từ {old}s lên {needed}s.")
        else:
            print(f"    Giọng đọc {seconds:.1f}s, vừa với cảnh {old}s.")
        changed = True

    if changed:
        props["episode"] = episode
        props_path.write_text(json.dumps(props, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"Đã cập nhật {props_path}")

    print("Xong. Giọng đọc:", args.voice)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
