import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from xml.etree import ElementTree as ET

import httpx
from app.hikvision.accounts import AccountOperationError
from app.hikvision.client import HikvisionClient, HikvisionConnection
from app.schemas.user import AccountSelection, BulkUserCreate
from app.services.hikvision import HikvisionService, RecorderNotFoundError


class RecorderAccountTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.conn = HikvisionConnection("simulated.invalid", 80, "admin", "example-admin-only", False)
        self.client = HikvisionClient(self.conn, verify_tls=True, timeout_seconds=1)
        await self.client._client.aclose()
        self.writes = []
        self.reject = False
        self.client._client = httpx.AsyncClient(transport=httpx.MockTransport(self.handle))

    async def asyncTearDown(self):
        await self.client._client.aclose()

    def handle(self, request):
        path = request.url.path
        user = "<User><id>9</id><userName>existing</userName><userLevel>Viewer</userLevel><bondIpAddressList/></User>"
        if request.method != "GET":
            self.writes.append(request)
            data = "<ResponseStatus><statusCode>%d</statusCode></ResponseStatus>" % (4 if self.reject else 1)
        elif path.endswith("/capabilities"):
            data = '<Caps><securityVersion opt="1"/><keyIterateNum>100</keyIterateNum></Caps>'
        elif path.endswith("/users"):
            data = "<UserList>" + user + "</UserList>"
        elif path.endswith("/users/9"):
            data = user
        else:
            raise AssertionError(path)
        return httpx.Response(200, text=data)

    async def test_create_and_rotate(self):
        await self.client.write_account("new-user", "example-new-only", "operator")
        await self.client.write_account("existing", "example-new-only", None)
        self.assertEqual([r.method for r in self.writes], ["POST", "PUT"])
        self.assertTrue(self.writes[1].url.path.endswith("/users/9"))
        for r in self.writes:
            self.assertEqual(r.url.params["security"], "1")
            self.assertNotIn(b"example-", r.content)
        payload = ET.fromstring(self.writes[1].content)
        self.assertEqual(payload.findtext("{*}userLevel"), "Viewer")
        self.assertIsNotNone(payload.find("{*}bondIpAddressList"))

    async def test_rejections(self):
        with self.assertRaises(AccountOperationError):
            await self.client.write_account("existing", "example-new-only", "operator")
        with self.assertRaises(AccountOperationError):
            await self.client.write_account("unknown", "example-new-only", None)
        self.assertFalse(self.writes)
        self.reject = True
        with self.assertRaises(AccountOperationError):
            await self.client.write_account("existing", "example-new-only", None)

    async def test_selected_targets_and_partial_failure(self):
        service = HikvisionService()
        service._vault = MagicMock()
        service._vault.encrypt.return_value = "synthetic-token"
        session = AsyncMock()
        session.scalars.return_value = [2, 4]
        devices = [SimpleNamespace(id=i, name=f"Test {i}", username="admin") for i in (2, 4)]
        session.scalar.side_effect = devices
        device_client = AsyncMock()
        device_client.__aenter__.return_value = device_client
        device_client.write_account.side_effect = ["Operator", AccountOperationError("Odmowa.")]
        service._client = MagicMock(return_value=device_client)
        payload = BulkUserCreate(recorder_ids=[4, 2, 2], username="new-user", password="example-new-only")
        results = await service.manage_accounts(session, payload)
        self.assertEqual([(r.recorder_id, r.success) for r in results], [(2, True), (4, False)])
        self.assertEqual([x.args[0].id for x in service._client.call_args_list], [2, 4])
        session.commit.assert_awaited_once()
        session.rollback.assert_awaited_once()

    async def test_invalid_selection_before_any_writes(self):
        session = AsyncMock()
        session.scalars.return_value = [2]
        payload = AccountSelection(recorder_ids=[2, 99], username="existing", password="example-new-only")
        with self.assertRaises(RecorderNotFoundError):
            await HikvisionService().manage_accounts(session, payload)
        session.scalar.assert_not_awaited()
