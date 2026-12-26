import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from xml.etree import ElementTree as ET

import httpx
from app.hikvision.client import HikvisionClient
from app.services.hikvision import HikvisionService


class SyncCatalogTests(unittest.IsolatedAsyncioTestCase):
    async def test_invalid_lists_never_mean_empty(self):
        client = MagicMock()
        client._get_xml = AsyncMock()
        for xml in ["<ResponseStatus/>", "<InputProxyChannelList><InputProxyChannel/></InputProxyChannelList>",
                    "<InputProxyChannelList><other/></InputProxyChannelList>"]:
            client._get_xml.return_value = ET.fromstring(xml)
            with self.assertRaises(httpx.ProtocolError):
                await HikvisionClient.input_channels(client)
        client._get_xml.return_value = ET.fromstring("<InputProxyChannelList/>")
        self.assertEqual(await HikvisionClient.input_channels(client), [])

    async def test_archive_missing_keep_offline_and_restore(self):
        service = HikvisionService()
        session = AsyncMock()
        first = SimpleNamespace(channel=1, status="online", online=True, ip=None, serial=None)
        second = SimpleNamespace(channel=2, status="online", online=True, ip=None, serial=None, display_name="Old")
        session.scalars.return_value = [first, second]
        context = AsyncMock()
        service._client = MagicMock(return_value=context)
        device = context.__aenter__.return_value
        device.input_channels.return_value = [dict(channel=1, status="offline", online=False)]
        self.assertEqual(await service.sync_cameras(session, 3), (0, 1, 1, 1))
        self.assertEqual(first.status, "offline")
        self.assertEqual(second.status, "removed")
        self.assertEqual(await service.sync_cameras(session, 3), (0, 1, 0, 1))
        device.input_channels.return_value.append(dict(channel=2, status="online", online=True))
        self.assertEqual(await service.sync_cameras(session, 3), (0, 2, 0, 2))
        self.assertIsNone(second.display_name)

    async def test_failed_inventory_preserves_catalog(self):
        service = HikvisionService()
        session = AsyncMock()
        context = AsyncMock()
        service._client = MagicMock(return_value=context)
        context.__aenter__.return_value.input_channels.side_effect = httpx.ReadTimeout("timeout")
        with self.assertRaises(httpx.ReadTimeout):
            await service.sync_cameras(session, 3)
        session.commit.assert_not_awaited()
