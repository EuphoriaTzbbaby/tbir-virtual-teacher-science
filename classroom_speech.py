"""Synthesize new classroom lines with the voices used by the existing recordings."""
import asyncio
from functools import lru_cache
import io
import os
from pathlib import Path
import sys
import threading
import wave

SPEECH_DIR = Path(os.environ.get("LOCALAPPDATA") or Path.home() / ".config") / "virtual-teacher" / "speech"
PRESETS = {
    "calm": ("zh-CN-YunyangNeural", "-7%", "-4Hz"),
    "english-female": ("en-US-MichelleNeural", "-5%", "+0Hz"),
    "english-male": ("en-US-GuyNeural", "-5%", "+0Hz"),
}
VOICE_IDS = {"teacher", "gentle", *PRESETS}
KOKORO_SPEAKER = 8
KOKORO_SPEED = 1.03
_teacher_lock = threading.Lock()
_classroom_lock = threading.Lock()

if (SPEECH_DIR / "python").is_dir():
    sys.path.append(str(SPEECH_DIR / "python"))


@lru_cache(maxsize=1)
def _teacher_voice():
    import sherpa_onnx as sherpa

    model = SPEECH_DIR / "sherpa-onnx-zipvoice-distill-int8-zh-en-emilia"
    voice = sherpa.OfflineTtsZipvoiceModelConfig(
        encoder=str(model / "encoder.int8.onnx"), decoder=str(model / "decoder.int8.onnx"),
        tokens=str(model / "tokens.txt"), lexicon=str(model / "lexicon.txt"),
        vocoder=str(SPEECH_DIR / "vocos_24khz.onnx"),
    )
    config = sherpa.OfflineTtsConfig(model=sherpa.OfflineTtsModelConfig(zipvoice=voice, num_threads=4, provider="cpu"))
    if not config.validate():
        raise RuntimeError("ZipVoice model files are unavailable")

    generation = sherpa.GenerationConfig()
    with wave.open(str(SPEECH_DIR / "teacher-reference.wav"), "rb") as source:
        samples = memoryview(source.readframes(source.getnframes())).cast("h")
        generation.reference_audio = [sample / 32768 for sample in samples]
        generation.reference_sample_rate = source.getframerate()
    generation.reference_text = "同学们好，欢迎来到今天的智慧课堂。"
    generation.num_steps = 4
    generation.speed = 0.96
    generation.extra = {"min_char_in_sentence": "38"}
    return sherpa.OfflineTts(config), generation


@lru_cache(maxsize=1)
def _classroom_voice():
    import sherpa_onnx as sherpa

    model = SPEECH_DIR / "kokoro-int8-multi-lang-v1_1"
    voice = sherpa.OfflineTtsKokoroModelConfig(
        model=str(model / "model.int8.onnx"), voices=str(model / "voices.bin"),
        tokens=str(model / "tokens.txt"), lexicon=str(model / "lexicon-zh.txt"),
    )
    config = sherpa.OfflineTtsConfig(
        model=sherpa.OfflineTtsModelConfig(kokoro=voice, num_threads=2, provider="cpu"),
        rule_fsts=",".join(str(model / f"{kind}-zh.fst") for kind in ("phone", "date", "number")),
    )
    if not config.validate():
        raise RuntimeError("Kokoro model files are unavailable")
    return sherpa.OfflineTts(config)


def _wave_bytes(audio):
    from array import array

    samples = audio.samples
    peak = max((abs(sample) for sample in samples), default=0)
    if peak < 0.01 or not audio.sample_rate:
        raise RuntimeError("Speech engine returned empty audio")
    gain = 32767 * min(1, 0.92 / peak)
    pcm = array("h", (round(sample * gain) for sample in samples))
    if sys.byteorder != "little":
        pcm.byteswap()
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as output:
        output.setparams((1, 2, audio.sample_rate, 0, "NONE", "not compressed"))
        output.writeframes(pcm.tobytes())
    return buffer.getvalue()


def _speak_as_teacher(text):
    with _teacher_lock:
        engine, generation = _teacher_voice()
        audio = engine.generate(text, generation)
    return _wave_bytes(audio)


async def _speak_with_preset(text, voice):
    from edge_tts import Communicate

    name, rate, pitch = PRESETS[voice]
    speech = Communicate(text, voice=name, rate=rate, pitch=pitch, connect_timeout=5, receive_timeout=10)
    data = bytearray()
    async for part in speech.stream():
        if part["type"] == "audio":
            data.extend(part["data"])
    if not data:
        raise RuntimeError("Neural voice returned empty audio")
    return bytes(data)


async def _preset_with_timeout(text, voice):
    return await asyncio.wait_for(_speak_with_preset(text, voice), timeout=14)


@lru_cache(maxsize=32)
def synthesize(voice, text):
    if voice == "teacher":
        return "audio/wav", _speak_as_teacher(text)
    if voice == "gentle":
        with _classroom_lock:
            audio = _classroom_voice().generate(text, sid=KOKORO_SPEAKER, speed=KOKORO_SPEED)
        return "audio/wav", _wave_bytes(audio)
    return "audio/mpeg", asyncio.run(_preset_with_timeout(text, voice))
