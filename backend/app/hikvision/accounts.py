"""Hikvision ISAPI security=1 account fields and per-channel permission documents."""
import base64
import hashlib
import secrets
from xml.etree import ElementTree as ET

from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes


class AccountOperationError(Exception):
    """Message suitable for a per-recorder operation result."""


class AccountFields:
    def __init__(self, caps: ET.Element, username: str, password: str):
        versions = caps.find("{*}securityVersion")
        if versions is None or "1" not in versions.get("opt", "").split(","):
            raise AccountOperationError("Urządzenie nie obsługuje chronionego zapisu kont w wersji 1.")
        seed = password
        if caps.findtext("{*}isIrreversible") == "true":
            salt = caps.findtext("{*}salt")
            if not salt:
                raise AccountOperationError("Brak parametru salt urządzenia.")
            seed = hashlib.sha256((username + salt + password).encode()).hexdigest()
        rounds = int(caps.findtext("{*}keyIterateNum") or 100)
        if not 1 <= rounds <= 100000:
            raise AccountOperationError("Nieobsługiwana liczba iteracji urządzenia.")
        digest = seed + "AaBbCcDd1234!@#$"
        for _ in range(rounds):
            digest = hashlib.sha256(digest.encode()).hexdigest()
        self.key = bytes.fromhex(digest)[:16]
        self.iv = secrets.token_bytes(16)

    def encode(self, value: str) -> str:
        data = base64.b64encode(value.encode())
        cipher = Cipher(algorithms.AES(self.key), modes.CBC(self.iv)).encryptor()
        return (cipher.update(data + bytes(-len(data) % 16)) + cipher.finalize()).hex()


def permission_channels(root: ET.Element) -> dict:
    def flag(node, tag):
        if node is not None:
            return {"true": True, "false": False, "1": True, "0": False}.get(
                (node.findtext("{*}" + tag) or "").lower())
        return None

    result = {}
    for scope in ("remote", "local"):
        section = root.find("{*}" + scope + "Permission")
        channels = {}
        if section is not None:
            for node in section.findall("{*}videoChannelPermissionList/{*}videoChannelPermission"):
                number = node.findtext("{*}id")
                if number and number.isdecimal():
                    channels[int(number)] = {tag: flag(node, tag) for tag in ("preview", "playBack")}
        result[scope] = {"channels": channels, "preview": flag(section, "preview"),
                         "playBack": flag(section, "playBack")}
    return result
