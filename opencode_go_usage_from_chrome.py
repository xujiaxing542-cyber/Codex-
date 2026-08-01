#!/usr/bin/env python3
import base64
import ctypes
import ctypes.wintypes
import json
import os
import re
import sqlite3
import sys
import warnings
from pathlib import Path

warnings.filterwarnings("ignore", message=r"urllib3 .*doesn't match a supported version!.*")

import requests
from Crypto.Cipher import AES


USAGE_URL = "https://opencode.ai/workspace/wrk_01KWRYWF9Y5EKYX1XCDNADS4R1/usage"
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/126.0.0.0 Safari/537.36"
)


class DATA_BLOB(ctypes.Structure):
    _fields_ = [
        ("cbData", ctypes.wintypes.DWORD),
        ("pbData", ctypes.POINTER(ctypes.c_ubyte)),
    ]


crypt32 = ctypes.windll.crypt32
kernel32 = ctypes.windll.kernel32
crypt32.CryptUnprotectData.argtypes = [
    ctypes.POINTER(DATA_BLOB),
    ctypes.POINTER(ctypes.c_wchar_p),
    ctypes.POINTER(DATA_BLOB),
    ctypes.c_void_p,
    ctypes.c_void_p,
    ctypes.wintypes.DWORD,
    ctypes.POINTER(DATA_BLOB),
]
crypt32.CryptUnprotectData.restype = ctypes.wintypes.BOOL
kernel32.LocalFree.argtypes = [ctypes.c_void_p]
kernel32.LocalFree.restype = ctypes.c_void_p


def emit(payload):
    print(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))


def dpapi_unprotect(data):
    buffer = ctypes.create_string_buffer(data, len(data))
    in_blob = DATA_BLOB(len(data), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_ubyte)))
    out_blob = DATA_BLOB()
    if not crypt32.CryptUnprotectData(
        ctypes.byref(in_blob), None, None, None, None, 0, ctypes.byref(out_blob)
    ):
        raise ctypes.WinError()
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        kernel32.LocalFree(out_blob.pbData)


def chrome_key(user_data_dir):
    local_state_path = user_data_dir / "Local State"
    local_state = json.loads(local_state_path.read_text(encoding="utf-8"))
    encrypted_key = base64.b64decode(local_state["os_crypt"]["encrypted_key"])
    if encrypted_key.startswith(b"DPAPI"):
        encrypted_key = encrypted_key[5:]
    return dpapi_unprotect(encrypted_key)


def decrypt_cookie(encrypted_value, key):
    if encrypted_value.startswith((b"v10", b"v11", b"v20")):
        nonce = encrypted_value[3:15]
        ciphertext = encrypted_value[15:-16]
        tag = encrypted_value[-16:]
        return AES.new(key, AES.MODE_GCM, nonce=nonce).decrypt_and_verify(ciphertext, tag).decode("utf-8")
    return dpapi_unprotect(encrypted_value).decode("utf-8")


def open_cookie_db(cookie_db):
    uri = cookie_db.as_uri() + "?mode=ro&immutable=1"
    return sqlite3.connect(uri, uri=True)


def build_cookie_header():
    user_data_dir = Path(os.environ["LOCALAPPDATA"]) / "Google" / "Chrome" / "User Data"
    cookie_db = user_data_dir / "Default" / "Network" / "Cookies"
    key = chrome_key(user_data_dir)

    con = open_cookie_db(cookie_db)
    try:
        rows = con.execute(
            """
            select host_key, name, encrypted_value
            from cookies
            where host_key like ?
            order by host_key, name
            """,
            ("%opencode.ai%",),
        ).fetchall()
    finally:
        con.close()

    cookies = []
    for _, name, encrypted_value in rows:
        value = decrypt_cookie(encrypted_value, key)
        cookies.append(f"{name}={value}")
    return "; ".join(cookies)


def human_reset(seconds):
    seconds = max(0, int(seconds))
    parts = []
    for label, unit_seconds in [("天", 86400), ("小时", 3600), ("分钟", 60), ("秒", 1)]:
        value, seconds = divmod(seconds, unit_seconds)
        if value:
            parts.append(f"{value}{label}")
        if len(parts) == 2:
            break
    return "".join(parts) if parts else "0秒"


def normalize_number(value):
    number = float(value)
    return int(number) if number.is_integer() else number


def extract_usage(html, name):
    pattern = (
        rf"{re.escape(name)}:\$R\[\d+\]="
        r"\{[^{}]*status:\"(?P<status>[^\"]+)\""
        r"[^{}]*resetInSec:(?P<reset>\d+)"
        r"[^{}]*usagePercent:(?P<usage>\d+(?:\.\d+)?)"
        r"[^{}]*\}"
    )
    match = re.search(pattern, html)
    if not match:
        return None
    return {
        "status": match.group("status"),
        "reset": int(match.group("reset")),
        "usage": normalize_number(match.group("usage")),
    }


def main():
    try:
        cookie = build_cookie_header()
        if not cookie:
            emit({"status": "cookie_expired"})
            return 1
    except Exception as exc:
        emit({"status": "error", "error": f"chrome_cookie_error: {exc}"})
        return 1

    try:
        response = requests.get(USAGE_URL, headers={"Cookie": cookie, "User-Agent": USER_AGENT}, timeout=20)
        response.raise_for_status()
    except requests.RequestException as exc:
        emit({"status": "error", "error": str(exc)})
        return 1

    html = response.text
    if "auth.opencode.ai" in html:
        emit({"status": "cookie_expired"})
        return 0

    rolling = extract_usage(html, "rollingUsage")
    weekly = extract_usage(html, "weeklyUsage")
    monthly = extract_usage(html, "monthlyUsage")
    if not all([rolling, weekly, monthly]):
        emit({"status": "parse_error"})
        return 1

    emit(
        {
            "rolling": rolling["usage"],
            "weekly": weekly["usage"],
            "monthly": monthly["usage"],
            "rolling_reset": human_reset(rolling["reset"]),
            "weekly_reset": human_reset(weekly["reset"]),
            "monthly_reset": human_reset(monthly["reset"]),
            "status": "ok" if all(x["status"] == "ok" for x in [rolling, weekly, monthly]) else "error",
        }
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
