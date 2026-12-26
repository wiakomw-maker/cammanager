from fastapi import APIRouter, HTTPException

from app.api.deps import DbSession
from app.models.camera import Camera
from app.schemas.camera import CameraCreate, CameraRead, CameraRename
from app.services.catalog import CatalogService

router = APIRouter(prefix="/cameras", tags=["Cameras"])
service = CatalogService(Camera)


@router.get("", response_model=list[CameraRead])
async def list_cameras(session: DbSession) -> list[Camera]:
    return await service.list(session)


@router.patch("/{camera_id}/name", response_model=CameraRead)
async def rename_camera(camera_id: int, payload: CameraRename, session: DbSession) -> Camera:
    camera = await session.get(Camera, camera_id)
    if camera is None:
        raise HTTPException(404, "Brak kamery.")
    camera.display_name = payload.display_name or None
    await session.commit()
    await session.refresh(camera)
    return camera


@router.post("", response_model=CameraRead, status_code=201)
async def create_camera(payload: CameraCreate, session: DbSession) -> Camera:
    return await service.create(session, payload.model_dump())
