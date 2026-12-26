"""Edit an ISAPI scope document while preserving unrelated permissions."""
import hashlib
import json
from xml.etree import ElementTree as ET

from app.hikvision.accounts import AccountOperationError, permission_channels


def snapshot(document, scope):
    if document.tag.split("}")[-1] != scope + "Permission":
        raise AccountOperationError("Nieoczekiwany dokument uprawnień.")
    wrapper = ET.Element("UserPermission")
    wrapper.append(document)
    rights = permission_channels(wrapper)[scope]
    token = hashlib.sha256(json.dumps(rights, sort_keys=True).encode()).hexdigest()
    return dict(rights, revision=token)


def apply_changes(document, scope, revision, changes):
    before = snapshot(document, scope)
    if revision != before["revision"]:
        raise AccountOperationError("Uprawnienia zmieniły się. Wczytaj ponownie.")
    rows = document.findall("{*}videoChannelPermissionList/{*}videoChannelPermission")
    channels = {int(row.findtext("{*}id")): row for row in rows}
    if len(channels) != len(rows) or not changes.keys() <= channels.keys():
        raise AccountOperationError("Lista kanałów jest niespójna. Wczytaj ponownie.")
    for field in ("preview", "playBack"):
        desired = {n: patch[field] for n, patch in changes.items() if field in patch}
        if not desired:
            continue
        gate = before[field]
        if gate is None or any(before["channels"][n][field] is None for n in desired):
            raise AccountOperationError("Rejestrator nie podał tego uprawnienia.")
        if not gate and any(desired.values()):
            # Opening the global switch must not grant latent rights on other channels.
            if any(before["channels"][n][field] is None for n in channels):
                raise AccountOperationError("Niepełna lista praw. Nie można włączyć dostępu.")
            desired = {n: desired.get(n, False) for n in channels}
            document.find("{*}" + field).text = "true"
        for number, value in desired.items():
            channels[number].find("{*}" + field).text = "true" if value else "false"
    return snapshot(document, scope)
