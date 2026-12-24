"""Generate a MetaPerson 2.1 teacher and save the classroom GLB."""

import argparse
import base64
import getpass
import io
import json
import os
from pathlib import Path
import struct
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zipfile


API = "https://api.avatarsdk.com"
PIPELINE = "metaperson_2.1"
OUTPUT = Path(__file__).resolve().parents[1] / "local-avatars" / "metaperson.glb"


def request(path, authorization, body=None, content_type=None):
    req = urllib.request.Request(API + path, data=body)
    req.add_unredirected_header("Authorization", authorization)
    if content_type:
        req.add_header("Content-Type", content_type)
    try:
        with urllib.request.urlopen(req, timeout=60) as response:
            return response.read()
    except urllib.error.HTTPError as error:
        raise RuntimeError(f"MetaPerson API 返回 HTTP {error.code} · {urllib.parse.urlsplit(path).path}") from None


def multipart(fields, photo):
    boundary = uuid.uuid4().hex
    data = bytearray()
    for name, value in fields.items():
        data.extend(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())
    if photo.startswith(b"\xff\xd8\xff"):
        extension, mime = "jpg", "image/jpeg"
    elif photo.startswith(b"\x89PNG\r\n\x1a\n"):
        extension, mime = "png", "image/png"
    else:
        raise ValueError("需要 JPG 或 PNG 照片")
    data.extend(
        f'--{boundary}\r\nContent-Disposition: form-data; name="photo"; filename="teacher.{extension}"'
        f'\r\nContent-Type: {mime}\r\n\r\n'.encode()
    )
    data.extend(photo)
    data.extend(f"\r\n--{boundary}--\r\n".encode())
    return bytes(data), f"multipart/form-data; boundary={boundary}"


def create_avatar(photo, subtype, authorization):
    query = urllib.parse.urlencode({"pipeline_subtype": subtype})
    assets = json.loads(request(f"/export_parameters/available/{PIPELINE}/?{query}", authorization))
    outfits = assets["outfits"]["list"]
    outfit = "LORI" if "LORI" in outfits else outfits[0]
    haircuts = assets["haircuts"]["list"]
    haircut = "HaircutGenerated" if "HaircutGenerated" in haircuts else haircuts[0]
    export = {
        "format": "glb",
        "lod": "LOD1",
        "embed": True,
        "finalize": True,
        "textures": {
            "list": ["Color", "Normal", "GltfMetallicRoughness", "BodyVisibilityMask", "HeadVisibilityMask"],
            "embed": True,
            "profile": "2K.png",
        },
        "blendshapes": {"list": ["mobile_51", "visemes_15"]},
        "haircuts": {"list": [haircut]},
        "outfits": {"list": [outfit]},
    }
    fields = {
        "name": "网页课堂教师",
        "pipeline": PIPELINE,
        "pipeline_subtype": subtype,
        "parameters": json.dumps({"avatar_modifications": {"remove_smile": True}}),
        "export_parameters": json.dumps(export),
    }
    body, kind = multipart(fields, photo)
    return uuid.UUID(json.loads(request("/avatars/", authorization, body, kind))["code"])


def download_avatar(avatar, authorization):
    path = f"/avatars/{avatar}/"
    deadline = time.monotonic() + 300
    while time.monotonic() < deadline:
        avatar_data = json.loads(request(path, authorization))
        status = avatar_data["status"]
        if status == "Failed":
            raise RuntimeError("MetaPerson 生成失败，请在服务商控制台查看该任务")
        if status == "Completed":
            exports = json.loads(request(path + "exports/", authorization))
            for export in exports:
                if export["status"] == "Completed":
                    export_id = uuid.UUID(export["code"])
                    return request(f"{path}exports/{export_id}/files/avatar/file/", authorization)
            if exports and all(item["status"] == "Failed" for item in exports):
                raise RuntimeError("MetaPerson GLB 导出失败")
        time.sleep(5)
    raise RuntimeError(f"等待 MetaPerson 导出超时，可用 --avatar-id {avatar} 继续下载")


def save_glb(payload, output):
    if payload.startswith(b"PK\x03\x04"):
        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
            models = [item for item in archive.infolist() if item.filename.lower().endswith(".glb")]
            if len(models) != 1:
                raise ValueError("MetaPerson 导出包应包含一个 GLB 模型")
            payload = archive.read(models[0])
    if len(payload) < 20 or struct.unpack_from("<4sII", payload) != (b"glTF", 2, len(payload)):
        raise ValueError("MetaPerson 返回的数据不是有效的 GLB")
    length, chunk_type = struct.unpack_from("<II", payload, 12)
    if chunk_type != 0x4E4F534A:
        raise ValueError("GLB 缺少 JSON 模型数据")
    model = json.loads(payload[20:20 + length])
    names = {node.get("name") for node in model.get("nodes", [])}
    targets = {name for mesh in model.get("meshes", []) for name in mesh.get("extras", {}).get("targetNames", [])}
    if not model.get("skins") or not {"Hips", "Head", "LeftFoot", "RightHand"} <= names:
        raise ValueError("MetaPerson 模型缺少全身骨骼")
    if not {"jawOpen", "mouthClose", "mouthPucker", "eyeBlinkLeft", "eyeBlinkRight"} <= targets:
        raise ValueError("MetaPerson 模型缺少课堂所需的面部表情")
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=output.parent, delete=False) as temporary:
        temporary.write(payload)
    try:
        Path(temporary.name).replace(output)
    finally:
        Path(temporary.name).unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--photo", type=Path, help="本人授权用于生成形象的 JPG 或 PNG")
    source.add_argument("--avatar-id", type=uuid.UUID, help="继续下载此前已提交的任务")
    parser.add_argument("--subtype", choices=["female", "male"], default="female")
    args = parser.parse_args()

    try:
        photo = args.photo.read_bytes() if args.photo else None
        client_id = os.environ.get("METAPERSON_CLIENT_ID") or getpass.getpass("MetaPerson Client ID: ")
        client_secret = os.environ.get("METAPERSON_CLIENT_SECRET") or getpass.getpass("MetaPerson Client Secret: ")
        basic = base64.b64encode(f"{client_id}:{client_secret}".encode()).decode()
        token = json.loads(request("/o/token/", f"Basic {basic}", b"grant_type=client_credentials",
                                   "application/x-www-form-urlencoded"))["access_token"]
        authorization = f"Bearer {token}"
        avatar = args.avatar_id or create_avatar(photo, args.subtype, authorization)
        print(f"MetaPerson 任务 {avatar}", flush=True)
        save_glb(download_avatar(avatar, authorization), OUTPUT)
        print(f"3D 教师已保存到 {OUTPUT}")
    except (OSError, RuntimeError, ValueError, KeyError, zipfile.BadZipFile) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
