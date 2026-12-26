from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class CameraCreate(BaseModel):
    recorder_id: int
    channel: int = Field(ge=1)
    name: str = Field(max_length=255)
    model: str | None = Field(default=None, max_length=255)
    serial: str | None = Field(default=None, max_length=255)
    ip: str | None = Field(default=None, max_length=45)
    mac: str | None = Field(default=None, max_length=17)
    firmware: str | None = Field(default=None, max_length=255)


class CameraOsdRename(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    revision: str = Field(pattern=r"^[0-9a-f]{64}$")
    model_config = ConfigDict(str_strip_whitespace=True)


class CameraRename(BaseModel):
    display_name: str | None = Field(max_length=255)
    model_config = ConfigDict(str_strip_whitespace=True)


class CameraRead(CameraCreate):
    display_name: str | None
    id: int
    online: bool
    last_snapshot: datetime | None
    status: str | None
    model_config = ConfigDict(from_attributes=True)
