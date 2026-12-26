"""Update the camera's native channel name and OSD, using its current NVR binding."""
from dataclasses import replace
from hashlib import sha256
from ipaddress import ip_address
import json

import httpx
from app.core.config import get_settings
from app.hikvision.client import HikvisionClient
from app.services.hikvision import HikvisionService


class OsdError(Exception):
    pass


async def edit_input(client, info, channel, edit):
    serial = info.findtext("{*}serialNumber") or info.findtext("{*}serialNo")
    if not serial:
        raise OsdError("Kamera nie potwierdziła numeru seryjnego.")
    path = f"/System/Video/inputs/channels/{channel}"
    overlay_path = path + "/overlays/channelNameOverlay"
    video = await client._get_xml(path)
    overlay = await client._get_xml(overlay_path)
    name = video.find("{*}name")
    enabled = overlay.find("{*}enabled")
    if (video.findtext("{*}id") != str(channel) or name is None or enabled is None
            or enabled.text not in {"true", "false", "1", "0"}):
        raise OsdError("Urządzenie nie udostępnia edytowalnej nazwy i nakładki dla tego wejścia.")
    visible = enabled.text in {"true", "1"}
    identity = [client.connection.host, serial, channel, name.text, visible]
    revision = sha256(json.dumps(identity, ensure_ascii=False).encode()).hexdigest()
    if edit is None:
        return {"name": name.text or "", "enabled": visible, "revision": revision}
    if edit.revision != revision:
        raise OsdError("Kamera lub jej nazwa zmieniła się. Wczytaj dane ponownie.")
    if name.text != edit.name:
        name.text = edit.name
        await client._send_xml("PUT", path, video)
    if not visible:
        enabled.text = "true"
        await client._send_xml("PUT", overlay_path, overlay)
    actual = await client._get_xml(path)
    osd = await client._get_xml(overlay_path)
    if actual.findtext("{*}name") != edit.name or osd.findtext("{*}enabled") not in {"1", "true"}:
        raise OsdError("Kamera nie potwierdziła nazwy OSD. Wczytaj bieżące ustawienia.")
    return {"name": edit.name}


async def camera_osd(recorder, camera, edit=None):
    async with HikvisionService()._client(recorder) as nvr:
        info = await nvr._get_xml("/System/deviceInfo")
        if info.findtext("{*}deviceType") == "IPCamera":
            return await edit_input(nvr, info, camera.channel, edit)
        mapping = await nvr._get_xml(f"/ContentMgmt/InputProxy/channels/{camera.channel}")
        binding = mapping.find("{*}sourceInputPortDescriptor")
        if binding is None:
            raise OsdError("Brak powiązania kanału z kamerą IP.")
        host = binding.findtext("{*}ipAddress")
        input_id = binding.findtext("{*}srcInputPort") or ""
        if (mapping.findtext("{*}id") != str(camera.channel) or host != camera.ip
                or not host or not input_id.isdecimal() or int(input_id) < 1):
            raise OsdError("Powiązanie kanału uległo zmianie. Zsynchronizuj kamery i ponów odczyt.")
        addr = ip_address(host)
        if addr.is_loopback or addr.is_multicast or addr.is_link_local or addr.is_unspecified:
            raise OsdError("Nieobsługiwany adres źródłowy kamery.")
        if binding.findtext("{*}userName") != recorder.username:
            raise OsdError("Kamera ma inne konto dostępowe niż zapisane konto rejestratora.")
        settings = get_settings()
        for secure, port in ((True, 443), (False, 80)):
            connection = replace(nvr.connection, host=host, https=secure, port=port)
            async with HikvisionClient(connection, verify_tls=settings.hikvision_verify_tls,
                                      timeout_seconds=settings.hikvision_request_timeout_seconds) as source:
                try:
                    info = await source._get_xml("/System/deviceInfo")
                except (httpx.ConnectError, httpx.ConnectTimeout):
                    if secure and not settings.hikvision_verify_tls:
                        continue
                    raise
                if info.findtext("{*}deviceType") != "IPCamera":
                    raise OsdError("Adres źródłowy nie wskazuje na kamerę IP.")
                expected_serial = binding.findtext("{*}serialNumber")
                if expected_serial and info.findtext("{*}serialNumber") != expected_serial:
                    raise OsdError("Numer seryjny kamery różni się od powiązania w rejestratorze.")
                return await edit_input(source, info, int(input_id), edit)
    raise OsdError("Nie udało się połączyć z kamerą.")
