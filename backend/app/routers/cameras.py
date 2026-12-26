from xml.etree import ElementTree

import httpx
from sqlalchemy import select
from app.models.recorder import Recorder
from app.schemas.camera import CameraOsdRename
from app.services.camera_osd import camera_osd, OsdError
from app.hikvision.accounts import AccountOperationError
from fastapi import APIRouter, HTTPException

from app.api.deps import DbSession
from app.models.camera import Camera
from app.schemas.camera import CameraCreate, CameraRead, CameraRename
from app.services.catalog import CatalogService

router = APIRouter(prefix="/cameras", tags=["Cameras"])
service = CatalogService(Camera)


@router.get("", response_model=list[CameraRead])
async def list_cameras(session: DbSession) -> list[Camera]:
    return list(await session.scalars(select(Camera).where(Camera.status.is_distinct_from("removed")).order_by(Camera.id)))


@router.get("/{camera_id}/osd-name")
async def read_osd_name(camera_id: int, session: DbSession):
    return await _osd(camera_id, session)


@router.put("/{camera_id}/osd-name", response_model=CameraRead)
async def write_osd_name(camera_id: int, payload: CameraOsdRename, session: DbSession):
    return await _osd(camera_id, session, payload)


async def _osd(camera_id, session, edit=None):
    query = select(Camera).where(Camera.id == camera_id)
    camera = await session.scalar(query.with_for_update() if edit else query)
    if camera is None or camera.status == "removed":
        raise HTTPException(404, "Brak kamery.")
    recorder = await session.get(Recorder, camera.recorder_id)
    try:
        result = await camera_osd(recorder, camera, edit)
    except OsdError as error:
        raise HTTPException(409, str(error)) from error
    except httpx.HTTPStatusError as error:
        raise HTTPException(502, f"Urządzenie zwróciło HTTP {error.response.status_code}. Sprawdź dostęp do kamery.") from error
    except (httpx.HTTPError, AccountOperationError, ElementTree.ParseError, ValueError) as error:
        raise HTTPException(502, "Brak potwierdzenia kamery. Wczytaj bieżącą nazwę OSD.") from error
    if edit is None:
        return result
    camera.name = camera.display_name = result["name"]
    await session.commit()
    await session.refresh(camera)
    return camera


@router.patch("/{camera_id}/name", response_model=CameraRead)
async def rename_camera(camera_id: int, payload: CameraRename, session: DbSession) -> Camera:
    camera = await session.get(Camera, camera_id)
    if camera is None or camera.status == "removed":
        raise HTTPException(404, "Brak kamery.")
    camera.display_name = payload.display_name or None
    await session.commit()
    await session.refresh(camera)
    return camera


@router.post("", response_model=CameraRead, status_code=201)
async def create_camera(payload: CameraCreate, session: DbSession) -> Camera:
    return await service.create(session, payload.model_dump())
