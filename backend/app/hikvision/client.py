from __future__ import annotations

import asyncio
from urllib.parse import quote

from app.hikvision.channel_access import snapshot as access_snapshot, apply_changes
from app.hikvision.accounts import AccountFields, AccountOperationError, permission_channels
from dataclasses import dataclass
from typing import Any
from xml.etree import ElementTree

import httpx


def _tag_name(element: ElementTree.Element) -> str:
    return element.tag.rsplit("}", maxsplit=1)[-1]


def _text(element: ElementTree.Element, name: str) -> str | None:
    for child in element.iter():
        if _tag_name(child) == name and child.text:
            return child.text.strip()
    return None


def _as_int(value: str | None) -> int | None:
    try:
        return int(value) if value is not None else None
    except ValueError:
        return None


def _as_float(value: str | None) -> float | None:
    try:
        return float(value) if value is not None else None
    except ValueError:
        return None


@dataclass(frozen=True)
class HikvisionConnection:
    host: str
    port: int
    username: str
    password: str
    https: bool


class HikvisionClient:
    """Small ISAPI client for Hikvision recorders; no vendor abstraction is intentional."""

    def __init__(self, connection: HikvisionConnection, *, verify_tls: bool, timeout_seconds: float) -> None:
        self.connection = connection
        scheme = "https" if connection.https else "http"
        self._base_url = f"{scheme}://{connection.host}:{connection.port}/ISAPI"
        self._client = httpx.AsyncClient(
            auth=httpx.DigestAuth(connection.username, connection.password),
            verify=verify_tls,
            timeout=timeout_seconds,
        )

    async def __aenter__(self) -> HikvisionClient:
        return self

    async def __aexit__(self, *_: object) -> None:
        await self._client.aclose()

    async def _get_xml(self, path: str) -> ElementTree.Element:
        response = await self._client.get(f"{self._base_url}{path}", headers={"Accept": "application/xml"})
        response.raise_for_status()
        return ElementTree.fromstring(response.content)

    async def _send_xml(self, method: str, path: str, root: ElementTree.Element) -> None:
        if root.tag.startswith("{"):
            ElementTree.register_namespace("", root.tag[1:].split("}", 1)[0])
        response = await self._client.request(
            method,
            f"{self._base_url}{path}",
            content=ElementTree.tostring(root, encoding="utf-8", xml_declaration=True),
            headers={"Content-Type": "application/xml", "Accept": "application/xml"},
        )
        response.raise_for_status()
        status = ElementTree.fromstring(response.content)
        if _text(status, "statusCode") != "1":
            raise AccountOperationError("Rejestrator nie potwierdził zapisu konta.")

    async def device_info(self) -> dict[str, str | None]:
        root = await self._get_xml("/System/deviceInfo")
        return {
            "model": _text(root, "model"),
            "serial": _text(root, "serialNumber") or _text(root, "serialNo"),
            "firmware": _text(root, "firmwareVersion"),
        }

    async def system_status(self) -> str:
        root = await self._get_xml("/System/status")
        value = (_text(root, "deviceStatus") or _text(root, "status") or "online").lower()
        return "online" if value in {"online", "ok", "1", "true"} else value

    async def storage_info(self) -> dict[str, int | str | None]:
        root = await self._get_xml("/ContentMgmt/Storage")
        total = _as_int(_text(root, "totalCapacity") or _text(root, "capacity"))
        free = _as_int(_text(root, "freeSpace") or _text(root, "freeCapacity"))
        return {"status": _text(root, "status") or _text(root, "hddStatus"), "total": total, "free": free}

    async def temperature(self) -> float | None:
        root = await self._get_xml("/System/status")
        for element in root.iter():
            if _tag_name(element).lower() in {"temperature", "temperaturecelsius"}:
                return _as_float(element.text.strip() if element.text else None)
        return None

    async def input_channels(self) -> list[dict[str, Any]]:
        direct_camera = False
        try:
            root = await self._get_xml("/ContentMgmt/InputProxy/channels")
        except httpx.HTTPStatusError as error:
            if error.response.status_code not in (403, 404, 405, 501):
                raise
            device = await self._get_xml("/System/deviceInfo")
            if _text(device, "deviceType") != "IPCamera":
                raise
            root = await self._get_xml("/System/Video/inputs/channels")
            direct_camera = True
        channels: list[dict[str, Any]] = []
        entry_tag = "VideoInputChannel" if direct_camera else "InputProxyChannel"
        if _tag_name(root) != entry_tag + "List":
            raise httpx.ProtocolError("Expected complete Hikvision channel list")
        seen = set()
        for element in root:
            if _tag_name(element) != entry_tag:
                raise httpx.ProtocolError("Unexpected entry in channel list")
            channel = _as_int(element.findtext("{*}id"))
            if not channel or channel < 1 or channel in seen:
                raise httpx.ProtocolError("Invalid or duplicate channel ID")
            seen.add(channel)
            channels.append(
                {
                    "channel": channel,
                    "name": _text(element, "name") or f"Camera {channel}",
                    "model": _text(element, "model"),
                    "serial": _text(element, "serialNumber") or _text(element, "serialNo"),
                    "ip": _text(element, "ipAddress"),
                    "mac": _text(element, "macAddress"),
                    "firmware": _text(element, "firmwareVersion"),
                    "online": False,
                    "status": "unknown",
                }
            )
        if direct_camera:
            for channel in channels:
                channel.update(ip=self.connection.host, model=_text(device, "model"),
                               serial=_text(device, "serialNumber"), firmware=_text(device, "firmwareVersion"))
                if len(channels) == 1:
                    channel.update(online=True, status="online")
            return channels
        results = await asyncio.gather(
            *(self.input_channel_status(channel["channel"]) for channel in channels),
            return_exceptions=True,
        )
        for channel, result in zip(channels, results, strict=True):
            if isinstance(result, Exception):
                continue
            channel["online"] = result
            channel["status"] = "online" if result else "offline"
        return channels

    async def input_channel_status(self, channel: int) -> bool:
        root = await self._get_xml(f"/ContentMgmt/InputProxy/channels/{channel}/status")
        online = (_text(root, "online") or "false").lower()
        return online in {"true", "online", "1"}

    async def snapshot(self, channel: int) -> tuple[bytes, str]:
        stream_channel = channel * 100 + 1
        for route in ("Streaming", "ContentMgmt/StreamingProxy"):
            response = await self._client.get(f"{self._base_url}/{route}/channels/{stream_channel}/picture")
            if response.is_success and response.content.startswith(b"\xff\xd8\xff"):
                return response.content, "image/jpeg"
            if response.status_code in (401, 429):
                response.raise_for_status()
        raise httpx.ProtocolError("Recorder did not return a JPEG snapshot.")

    async def users(self) -> list[dict[str, str | None]]:
        root = await self._get_xml("/Security/users")
        users: list[dict[str, str | None]] = []
        for element in root.iter():
            if _tag_name(element) != "User":
                continue
            username = _text(element, "userName")
            if username:
                users.append({"id": _text(element, "id"), "username": username, "level": _text(element, "userLevel")})
        return users

    async def permissions(self, user_id: int) -> dict:
        return permission_channels(await self._get_xml(f"/Security/UserPermission/{user_id}"))

    async def channel_access(self, user_id, scope, username, edit=None):
        path = f"/Security/UserPermission/{user_id}/{scope}Permission"
        user = await self._get_xml(f"/Security/users/{user_id}")
        if _text(user, "userName") != username:
            raise AccountOperationError("Zmieniono konto przypisane do tego identyfikatora.")
        document = await self._get_xml(path)
        if edit is None:
            return access_snapshot(document, scope)
        if (_text(user, "userLevel") or "").lower() in {"admin", "administrator"}:
            raise AccountOperationError("Uprawnienia administratora są stałe.")
        expected = apply_changes(document, scope, edit.revision, edit.changes)
        if expected["revision"] != edit.revision:
            await self._send_xml("PUT", path, document)
        actual = access_snapshot(await self._get_xml(path), scope)
        if expected != actual:
            raise AccountOperationError("Odczyt po zapisie różni się od żądanych praw. Wczytaj ponownie.")
        return actual

    async def write_account(self, username: str, password: str, role: str | None) -> str:
        users = await self.users()
        existing = next((u for u in users if u["username"] == username), None)
        caps = await self._get_xml("/Security/capabilities?username=" + quote(self.connection.username, safe=""))
        fields = AccountFields(caps, self.connection.username, self.connection.password)
        query = "?security=1&iv=" + fields.iv.hex()
        path = "/Security/users"
        if role is None:
            if not existing:
                raise AccountOperationError("Brak tego użytkownika na rejestratorze.")
            path += "/" + str(int(existing["id"]))
            root = await self._get_xml(path)
            if _text(root, "userName") != username:
                raise AccountOperationError("Konto zmieniło się podczas operacji.")
            level = _text(root, "userLevel") or ""
            method = "PUT"
        else:
            if existing:
                raise AccountOperationError("Konto już istnieje.")
            root = ElementTree.Element("{http://www.hikvision.com/ver20/XMLSchema}User")
            level = {"operator": "Operator", "viewer": "Viewer", "user": "Viewer"}[role]
            method = "POST"
        ns = root.tag.rpartition("}")[0] + "}" if "}" in root.tag else ""
        for name, value in {"userName": fields.encode(username), "password": fields.encode(password),
                            "loginPassword": fields.encode(self.connection.password), "userLevel": level}.items():
            node = root.find("{*}" + name)
            if node is None:
                node = ElementTree.SubElement(root, ns + name)
            node.text = value
        await self._send_xml(method, path + query, root)
        return level
