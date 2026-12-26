import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock
from xml.etree import ElementTree as ET

from app.services.camera_osd import edit_input, OsdError


class OsdTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.camera = SimpleNamespace(connection=SimpleNamespace(host="camera.test"))
        self.info = ET.fromstring("<DeviceInfo><serialNumber>one</serialNumber></DeviceInfo>")
        self.state = {
            "/System/Video/inputs/channels/1": "<VideoInputChannel><id>1</id><name>Old</name><other>keep</other></VideoInputChannel>",
            "/System/Video/inputs/channels/1/overlays/channelNameOverlay":
                "<channelNameOverlay><enabled>false</enabled><positionX>18</positionX></channelNameOverlay>",
        }
        self.camera._get_xml = AsyncMock(side_effect=lambda path: ET.fromstring(self.state[path]))
        def write(method, path, doc):
            self.assertEqual(method, "PUT")
            self.state[path] = ET.tostring(doc, encoding="unicode")
        self.camera._send_xml = AsyncMock(side_effect=write)

    async def test_native_write_and_readback(self):
        state = await edit_input(self.camera, self.info, 1, None)
        edit = SimpleNamespace(name="Brama północna", revision=state["revision"])
        result = await edit_input(self.camera, self.info, 1, edit)
        self.assertEqual(result["name"], edit.name)
        reread = await edit_input(self.camera, self.info, 1, None)
        self.assertTrue(reread["enabled"])
        self.assertIn("<other>keep</other>", next(iter(self.state.values())))
        self.assertIn("<positionX>18</positionX>", list(self.state.values())[1])
        self.assertEqual(self.camera._send_xml.await_count, 2)
        edit.revision = reread["revision"]
        await edit_input(self.camera, self.info, 1, edit)
        self.assertEqual(self.camera._send_xml.await_count, 2)

    async def test_replacement_at_same_address(self):
        state = await edit_input(self.camera, self.info, 1, None)
        self.info.find("serialNumber").text = "replacement"
        with self.assertRaises(OsdError):
            await edit_input(self.camera, self.info, 1, SimpleNamespace(name="New", revision=state["revision"]))
        self.camera._send_xml.assert_not_awaited()

    async def test_unconfirmed_write(self):
        state = await edit_input(self.camera, self.info, 1, None)
        self.camera._send_xml = AsyncMock()
        with self.assertRaises(OsdError):
            await edit_input(self.camera, self.info, 1, SimpleNamespace(name="New", revision=state["revision"]))
