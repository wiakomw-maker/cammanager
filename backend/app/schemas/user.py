from typing import Literal

from pydantic import BaseModel, Field, StrictBool


class ChannelAccessEdit(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    revision: str = Field(pattern=r"^[0-9a-f]{64}$")
    changes: dict[int, dict[Literal["preview", "playBack"], StrictBool]] = Field(min_length=1, max_length=512)


class RecorderUserRead(BaseModel):
    id: str | None
    username: str
    level: str | None
    has_stored_password: bool = False


class RevealedPassword(BaseModel):
    password: str


class AccountSelection(BaseModel):
    recorder_ids: set[int] = Field(min_length=1, max_length=256)

    username: str = Field(min_length=1, max_length=32, pattern=r"^[A-Za-z0-9_.-]+$")
    password: str = Field(min_length=8, max_length=64)


class BulkUserCreate(AccountSelection):
    user_level: Literal["operator", "user", "viewer"] = "operator"


class BulkUserResult(BaseModel):
    recorder_id: int
    recorder_name: str
    success: bool
    detail: str


class BulkUserCreateResponse(BaseModel):
    results: list[BulkUserResult]
