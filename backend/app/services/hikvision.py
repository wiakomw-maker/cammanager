from datetime import datetime, timezone
from xml.etree import ElementTree

import httpx
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.dialects.postgresql import insert
from app.hikvision.accounts import AccountOperationError
from app.schemas.user import AccountSelection
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.hikvision.client import HikvisionClient, HikvisionConnection
from app.models.camera import Camera
from app.models.recorder import Recorder
from app.models.recorder_user_credential import RecorderUserCredential
from app.schemas.user import BulkUserCreate, BulkUserResult, RecorderUserRead
from app.services.credentials import CredentialVault


class RecorderNotFoundError(Exception):
    pass


class HikvisionService:
    def __init__(self) -> None:
        self._vault = CredentialVault()

    def _client(self, recorder: Recorder) -> HikvisionClient:
        settings = get_settings()
        return HikvisionClient(
            HikvisionConnection(recorder.ip, recorder.port, recorder.username, recorder.password, recorder.https),
            verify_tls=settings.hikvision_verify_tls,
            timeout_seconds=settings.hikvision_request_timeout_seconds,
        )

    async def get_recorder(self, session: AsyncSession, recorder_id: int) -> Recorder:
        recorder = await session.get(Recorder, recorder_id)
        if recorder is None:
            raise RecorderNotFoundError
        return recorder

    async def refresh(self, session: AsyncSession, recorder_id: int) -> Recorder:
        recorder = await self.get_recorder(session, recorder_id)
        try:
            async with self._client(recorder) as client:
                info = await client.device_info()
                try:
                    recorder.status = await client.system_status()
                except (httpx.HTTPError, ElementTree.ParseError):
                    recorder.status = "online"
                try:
                    storage = await client.storage_info()
                except (httpx.HTTPError, ElementTree.ParseError):
                    storage = {"status": None, "total": None, "free": None}
                try:
                    recorder.temperature_celsius = await client.temperature()
                except (httpx.HTTPError, ElementTree.ParseError):
                    recorder.temperature_celsius = None
        except (httpx.HTTPError, ElementTree.ParseError):
            recorder.status = "offline"
            await session.commit()
            await session.refresh(recorder)
            return recorder

        recorder.model = info["model"] or recorder.model
        recorder.serial = info["serial"] or recorder.serial
        recorder.firmware = info["firmware"] or recorder.firmware
        recorder.hdd_status = storage["status"] if isinstance(storage["status"], str) else None
        recorder.hdd_total_bytes = storage["total"] if isinstance(storage["total"], int) else None
        recorder.hdd_free_bytes = storage["free"] if isinstance(storage["free"], int) else None
        recorder.last_seen = datetime.now(timezone.utc)
        await session.commit()
        await session.refresh(recorder)
        return recorder

    async def sync_cameras(self, session: AsyncSession, recorder_id: int) -> tuple[int, int, int, int]:
        recorder = await session.scalar(select(Recorder).where(Recorder.id == recorder_id).with_for_update())
        if recorder is None:
            raise RecorderNotFoundError
        async with self._client(recorder) as client:
            channels = await client.input_channels()

        existing = {
            camera.channel: camera
            for camera in await session.scalars(select(Camera).where(Camera.recorder_id == recorder_id))
        }
        created = 0
        updated = 0
        for data in channels:
            camera = existing.pop(data["channel"], None)
            if camera is None:
                session.add(Camera(recorder_id=recorder_id, **data))
                created += 1
                continue
            if camera.status == "removed" or any(getattr(camera, key) and data.get(key) and getattr(camera, key) != data[key]
                   for key in ("ip", "serial")):
                camera.display_name = None
            for field, value in data.items():
                setattr(camera, field, value)
            updated += 1
        removed = 0
        for camera in existing.values():
            if camera.status != "removed":
                camera.status = "removed"
                camera.online = False
                removed += 1
        await session.commit()
        return created, updated, removed, len(channels)

    async def snapshot(self, session: AsyncSession, recorder_id: int, camera_id: int) -> tuple[bytes, str]:
        camera = await session.get(Camera, camera_id)
        if camera is None or camera.status == "removed" or camera.recorder_id != recorder_id:
            raise RecorderNotFoundError
        recorder = await self.get_recorder(session, recorder_id)
        async with self._client(recorder) as client:
            content, media_type = await client.snapshot(camera.channel)
        camera.last_snapshot = datetime.now(timezone.utc)
        await session.commit()
        return content, media_type

    async def delete_recorder(self, session: AsyncSession, recorder_id: int) -> None:
        recorder = await self.get_recorder(session, recorder_id)
        cameras = await session.scalars(select(Camera).where(Camera.recorder_id == recorder_id))
        for camera in cameras:
            await session.delete(camera)
        await session.delete(recorder)
        await session.commit()

    async def users(self, session: AsyncSession, recorder_id: int) -> list[RecorderUserRead]:
        recorder = await self.get_recorder(session, recorder_id)
        async with self._client(recorder) as client:
            users = await client.users()
        stored = set(await session.scalars(select(RecorderUserCredential.username).where(RecorderUserCredential.recorder_id == recorder_id)))
        return [RecorderUserRead(**user, has_stored_password=user["username"] in stored) for user in users]

    async def reveal_user_password(self, session: AsyncSession, recorder_id: int, username: str) -> str:
        credential = await session.scalar(select(RecorderUserCredential).where(RecorderUserCredential.recorder_id == recorder_id, RecorderUserCredential.username == username))
        if credential is None:
            raise RecorderNotFoundError
        return self._vault.decrypt(credential.password_encrypted)

    async def manage_accounts(self, session: AsyncSession, payload: AccountSelection) -> list[BulkUserResult]:
        ids = sorted(payload.recorder_ids)
        known = set(await session.scalars(select(Recorder.id).where(Recorder.id.in_(ids))))
        if known != set(ids):
            raise RecorderNotFoundError
        results = []
        role = payload.user_level if isinstance(payload, BulkUserCreate) else None
        for recorder_id in ids:
            recorder = await session.scalar(select(Recorder).where(Recorder.id == recorder_id).with_for_update())
            if recorder is None:
                raise RecorderNotFoundError
            name = recorder.name
            sent = False
            try:
                encrypted = self._vault.encrypt(payload.password)
                async with self._client(recorder) as client:
                    level = await client.write_account(payload.username, payload.password, role)
                sent = True
                if recorder.username == payload.username:
                    recorder.password_encrypted = encrypted
                values = {"user_level": level, "password_encrypted": encrypted}
                statement = insert(RecorderUserCredential).values(
                    recorder_id=recorder_id, username=payload.username, **values)
                await session.execute(statement.on_conflict_do_update(
                    index_elements=["recorder_id", "username"], set_=values))
                await session.commit()
                detail = "Utworzono konto." if role else "Zmieniono hasło."
                success = True
            except (AccountOperationError, httpx.HTTPError, ElementTree.ParseError,
                    ValueError, RuntimeError, SQLAlchemyError) as error:
                await session.rollback()
                success = False
                if sent:
                    detail = "Zapisano na urządzeniu, ale lokalny zapis poświadczeń nie został potwierdzony."
                elif isinstance(error, AccountOperationError):
                    detail = str(error)
                elif isinstance(error, httpx.HTTPStatusError):
                    detail = f"ISAPI zwróciło HTTP {error.response.status_code}."
                else:
                    detail = "Brak potwierdzenia operacji. Sprawdź konto na urządzeniu przed ponowieniem."
            results.append(BulkUserResult(recorder_id=recorder_id, recorder_name=name, success=success, detail=detail))
        return results
