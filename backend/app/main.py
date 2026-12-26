import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from sqlalchemy import select

from app.core.config import get_settings
from app.db.session import SessionLocal
from app.models.recorder import Recorder
from app.routers import cameras, companies, locations, recorders
from app.services.hikvision import HikvisionService

logger = logging.getLogger(__name__)


async def reconcile_cameras(interval: int):
    service = HikvisionService()
    while True:
        await asyncio.sleep(interval)
        try:
            async with SessionLocal() as session:
                ids = list(await session.scalars(select(Recorder.id).order_by(Recorder.id)))
        except Exception as error:
            logger.warning("Cannot list recorders for camera sync (%s)", type(error).__name__)
            continue
        for recorder_id in ids:
            try:
                async with SessionLocal() as session:
                    await service.sync_cameras(session, recorder_id)
            except Exception as error:
                logger.warning("Camera sync failed for recorder %d (%s)", recorder_id, type(error).__name__)


@asynccontextmanager
async def lifespan(app):
    interval = get_settings().camera_sync_interval_seconds
    task = asyncio.create_task(reconcile_cameras(interval)) if interval > 0 else None
    try:
        yield
    finally:
        if task:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task


app = FastAPI(title="CAM Manager API", version="0.1.0", description="Hikvision device management API", lifespan=lifespan)
app.include_router(companies.router)
app.include_router(locations.router)
app.include_router(recorders.router)
app.include_router(cameras.router)


@app.get("/health", tags=["Health"])
async def healthcheck() -> dict[str, str]:
    return {"status": "ok"}
