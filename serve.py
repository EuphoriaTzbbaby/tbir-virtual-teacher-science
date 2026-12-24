#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""本地课堂服务器：双击 start.bat 或运行 python serve.py

本机模型接口：
  GET  /api/llm/health   -> 探测本机 Ollama 是否可用、有哪些模型
  POST /api/llm          -> 转发到 Ollama /api/chat（JSON 直通）
  POST /api/qa           -> 自由问答使用智谱 glm-4-flash
  POST /api/tts          -> 用当前课堂音色合成回答
"""
import http.server
import json
import os
import sys
import threading
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path

from classroom_speech import VOICE_IDS, synthesize

PORT = int(os.environ.get("VT_PORT", "8777"))
ROOT = os.path.dirname(os.path.abspath(__file__))
OLLAMA = os.environ.get("VT_OLLAMA", "http://127.0.0.1:11434")
BIGMODEL_URL = "https://open.bigmodel.cn/api/paas/v4/chat/completions"
BIGMODEL_KEY_FILE = Path(os.environ.get("LOCALAPPDATA") or Path.home() / ".config") / "virtual-teacher" / "bigmodel-api-key"


class Handler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    # ---------- 通用 ----------
    def _json(self, code, obj):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def end_headers(self):
        # 本地开发服务器：一律不缓存，避免改完代码浏览器还跑旧文件
        try:
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
            self.send_header("Pragma", "no-cache")
            self.send_header("Expires", "0")
        except Exception:
            pass
        super().end_headers()

    def log_message(self, fmt, *args):
        if args and str(args[0]).startswith(("4", "5")):
            sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    # ---------- LLM 代理 ----------
    def do_GET(self):
        if self.path.startswith("/api/llm/health"):
            return self._llm_health()
        if self.path == "/api/llm/models":
            return self._llm_models()
        return super().do_GET()

    def _llm_health(self):
        try:
            with urllib.request.urlopen(f"{OLLAMA}/api/tags", timeout=3) as r:
                tags = json.loads(r.read().decode("utf-8"))
            models = [m.get("name") for m in tags.get("models", [])]
            self._json(200, {"ok": True, "models": models, "endpoint": OLLAMA})
        except Exception as e:
            self._json(200, {"ok": False, "models": [], "error": str(e), "endpoint": OLLAMA})

    def _llm_models(self):
        self._llm_health()

    def do_POST(self):
        if self.path == "/api/qa":
            return self._qa_chat()
        if self.path == "/api/tts":
            return self._classroom_speech()
        if self.path.startswith("/api/llm"):
            return self._llm_chat()
        self._json(404, {"error": "not found"})

    def _classroom_speech(self):
        host = self.headers.get("Host", "").split(":", 1)[0].lower()
        if host not in ("127.0.0.1", "localhost") or self.headers.get_content_type() != "application/json":
            self.close_connection = True
            return self._json(400, {"error": "请通过本机课堂发送语音请求"})
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= 4096:
                raise ValueError("无效的请求长度")
            payload = json.loads(self.rfile.read(length))
            voice = payload["voice"]
            text = payload["text"].strip()
            if voice not in VOICE_IDS or not 0 < len(text) <= 280:
                raise ValueError("无效的音色或讲解文字")
        except (KeyError, AttributeError, TypeError, ValueError):
            self.close_connection = True
            return self._json(400, {"error": "语音请求格式无效"})

        try:
            content_type, data = synthesize(voice, text)
        except Exception as error:
            print(f"Classroom speech ({voice}): {type(error).__name__}", file=sys.stderr, flush=True)
            return self._json(503, {"error": "所选声音暂时不可用"})
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _llm_chat(self):
        try:
            length = int(self.headers.get("Content-Length", 0))
            payload = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
        except Exception as e:
            return self._json(400, {"error": f"bad request: {e}"})

        payload.setdefault("stream", False)
        if not payload.get("model"):
            payload["model"] = os.environ.get("VT_MODEL", "")
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(
            f"{OLLAMA}/api/chat",
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                data = r.read()
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)
        except urllib.error.URLError as e:
            self._json(502, {"error": f"Ollama 连接失败: {e}"})
        except Exception as e:
            self._json(500, {"error": str(e)})

    def _qa_chat(self):
        host = self.headers.get("Host", "").split(":", 1)[0].lower()
        if host not in ("127.0.0.1", "localhost"):
            self.close_connection = True
            return self._json(403, {"error": "请通过本机地址使用答疑"})
        if self.headers.get_content_type() != "application/json":
            self.close_connection = True
            return self._json(415, {"error": "请发送 JSON 请求"})

        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= 65536:
                raise ValueError("无效的请求长度")
            payload = json.loads(self.rfile.read(length))
            system, user = payload["system"], payload["user"]
            if not all(isinstance(text, str) and text.strip() for text in (system, user)):
                raise ValueError("无效的答疑内容")
        except (KeyError, TypeError, ValueError):
            self.close_connection = True
            return self._json(400, {"error": "答疑请求格式无效"})

        key = os.environ.get("BIGMODEL_API_KEY", "").strip()
        if not key:
            try:
                key = BIGMODEL_KEY_FILE.read_text(encoding="utf-8-sig").strip()
            except (OSError, UnicodeError):
                pass
        if not key:
            return self._json(503, {"error": "尚未配置智谱 API Key"})

        request = urllib.request.Request(
            BIGMODEL_URL,
            data=json.dumps({
                "model": "glm-4-flash",
                "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
                "stream": False,
                "temperature": 0.4,
                "max_tokens": 160,
            }).encode("utf-8"),
            headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(request, timeout=15) as response:
                content = json.load(response)["choices"][0]["message"]["content"].strip()
        except urllib.error.HTTPError as error:
            with error:
                return self._json(502, {"error": f"智谱 API 调用失败（HTTP {error.code}）"})
        except (urllib.error.URLError, TimeoutError):
            return self._json(502, {"error": "无法连接智谱 API"})
        except (AttributeError, IndexError, KeyError, TypeError, ValueError):
            content = ""
        if not content:
            return self._json(502, {"error": "智谱 API 未返回答复"})
        return self._json(200, {"content": content})


def open_browser():
    webbrowser.open(f"http://127.0.0.1:{PORT}/index.html")


if __name__ == "__main__":
    http.server.ThreadingHTTPServer.allow_reuse_address = True
    try:
        httpd = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        print(f"端口 {PORT} 已在使用中（服务可能已在运行），直接打开浏览器。")
        open_browser()
        raise SystemExit(0)
    with httpd:
        httpd.daemon_threads = True
        print("=" * 58)
        print("  AI 虚拟教师 · 具身教学行为生成系统")
        print(f"  地址: http://127.0.0.1:{PORT}/index.html")
        print(f"  本地大模型: {OLLAMA}（可用则自动启用）")
        print("  关闭此窗口即停止服务 (Ctrl+C)")
        print("=" * 58)
        if os.environ.get("VT_NO_BROWSER") != "1":
            threading.Timer(0.9, open_browser).start()
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n已停止。")
