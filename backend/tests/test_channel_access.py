import unittest
from unittest.mock import AsyncMock
from xml.etree import ElementTree as ET
from types import SimpleNamespace

from app.hikvision.accounts import AccountOperationError
from app.hikvision.channel_access import snapshot, apply_changes
from app.hikvision.client import HikvisionClient


def document():
    root = ET.fromstring("<remotePermission><preview>false</preview><playBack>true</playBack>"
                         "<manageChannel>true</manageChannel><videoChannelPermissionList/>"
                         "</remotePermission>")
    for n in (1, 17):
        node = ET.SubElement(root.find("videoChannelPermissionList"), "videoChannelPermission")
        for tag, text in (("id", str(n)), ("preview", "true"), ("playBack", "true"), ("record", "true")):
            ET.SubElement(node, tag).text = text
    return root


class TestChannelAccess(unittest.IsolatedAsyncioTestCase):
    def test_enable_one_channel_without_granting_latent_rights(self):
        doc = document()
        rev = snapshot(doc, "remote")["revision"]
        result = apply_changes(doc, "remote", rev, {17: {"preview": True, "playBack": False}})
        self.assertTrue(result["preview"])
        self.assertFalse(result["channels"][1]["preview"])
        self.assertTrue(result["channels"][17]["preview"])
        self.assertTrue(result["channels"][1]["playBack"])
        self.assertFalse(result["channels"][17]["playBack"])
        self.assertEqual(doc.findtext("manageChannel"), "true")
        self.assertEqual([x.text for x in doc.findall(".//record")], ["true", "true"])

    def test_stale_and_unknown_channels(self):
        doc = document()
        before = snapshot(doc, "remote")
        for rev, number in (("old", 17), (before["revision"], 2)):
            with self.assertRaises(AccountOperationError):
                apply_changes(doc, "remote", rev, {number: {"preview": True}})
        self.assertEqual(snapshot(doc, "remote"), before)

    async def test_unconfirmed_write_and_changed_identity(self):
        doc = document()
        payload = SimpleNamespace(revision=snapshot(doc, "remote")["revision"], changes={1: {"preview": True}})
        client = AsyncMock(spec=HikvisionClient)
        user = ET.fromstring("<User><userName>test</userName><userLevel>Viewer</userLevel></User>")
        client._get_xml.side_effect = [user, doc, document()]
        with self.assertRaises(AccountOperationError):
            await HikvisionClient.channel_access(client, 2, "remote", "test", payload)
        client._send_xml.assert_awaited_once()
        client._get_xml.side_effect = [user]
        with self.assertRaises(AccountOperationError):
            await HikvisionClient.channel_access(client, 2, "remote", "other", payload)
        self.assertEqual(client._send_xml.await_count, 1)
