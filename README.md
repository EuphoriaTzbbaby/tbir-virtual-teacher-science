# TBIR-Driven 3D Virtual Teacher for Elementary Science Education (*Three States of Water*)

An open-source, browser-native 3D virtual teacher classroom built with Three.js WebGL and a **Teaching Behavior Intermediate Representation (TBIR)** framework. Designed for fourth-grade elementary science (*Melting, Freezing, Vaporization, and Condensation*), the system decouples pedagogical planning from 3D embodied execution and supports deterministic offline playback alongside optional constrained local LLM paraphrasing.

## Key Features
- **TBIR 13-Field Intermediate Representation (`src/tbir.js`)**: Explicit JSON behavior plans with pre-render schema validation (`validateTBIR`) and 1-to-1 sentence-to-gesture binding.
- **Four-Channel Priority Conflict Resolution (`src/executor.js`)**: Deterministic preemption and `0.08 s` delay scheduling across `armL`, `armR`, `head`, `face`, and `torso` channels.
- **26 Parameterized Gestures & 7 Expressions (`src/gestures.js`)**: Includes eight domain-specific science gestures (`countThree`, `rise`, `surface`, `pour`, `spread`, `gather`, `heatIn`, `heatOut`) and anticipation envelopes.
- **Bilingual Dual-Gender Offline Classroom**: Pre-synthesized Chinese (Kokoro int8 / Edge-TTS) and English voice packs with synchronized subtitles, pinyin-driven visemes (55 ms smoothing), Canvas blackboard highlighting, and four interactive 3D phase-change experiments.
- **ZPD Scaffolding & Constrained Local LLM (`src/engine.js`, `src/llm.js`)**: Four-branch formative feedback (`praise`, `clarify`, `hint`, `reteach`) plus optional local Ollama (`Qwen2.5-1.5B-Instruct`) integration with length caps, ask-turn locking, LCS ≥ 3 semantic-drift checks, and automatic deterministic fallback.
- **Subject Mode & Reproducible Telemetry (`src/stats.js`)**: One-click CSV/JSON export of turns, response times, mastery estimates, validation logs, and conflict counts.

## Quick Start

```bash
# Requires Python 3.10+ (zero external dependencies for offline classroom)
python serve.py
```

Open Chrome or Edge and visit:
- Settings: `http://127.0.0.1:8777/settings.html`
- Classroom: `http://127.0.0.1:8777/index.html`

## Optional Constrained LLM Setup
To enable local constrained utterance rewriting and open-ended answer grading:
```bash
ollama pull qwen2.5:1.5b
ollama serve
```
The local proxy in `serve.py` automatically detects Ollama; when unavailable, the system seamlessly falls back to deterministic scripts.

## Reproducing Technical Verification
Run the automated Node.js verification suite (requires Node.js 18+):
```bash
node tech_eval.mjs
```

## Third-Party Assets & Licensing
- Core source code, TBIR validator, and lesson schemas are released under the MIT License.
- `vendor/` libraries (Three.js, `pinyin-pro`) retain their original open-source licenses.
- 3D avatar models exported via MetaPerson are subject to the terms in `local-avatars/MetaPerson-NOTICE.txt`. If redistributing publicly, replace or generate avatar GLB files using your own authorized MetaPerson credentials (`tools/generate_metaperson.py`).
