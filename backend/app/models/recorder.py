from datetime import datetime

from sqlalchemy import BigInteger, Boolean, DateTime, Float, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.services.credentials import CredentialVault


class Recorder(Base):
    __tablename__ = "recorders"
    id: Mapped[int] = mapped_column(primary_key=True)
    location_id: Mapped[int] = mapped_column(ForeignKey("locations.id"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    model: Mapped[str | None] = mapped_column(String(255))
    serial: Mapped[str | None] = mapped_column(String(255), unique=True)
    firmware: Mapped[str | None] = mapped_column(String(255))
    ip: Mapped[str] = mapped_column(String(45), nullable=False)
    port: Mapped[int] = mapped_column(Integer, default=443, nullable=False)
    username: Mapped[str] = mapped_column(String(255), nullable=False)
    password_encrypted: Mapped[str] = mapped_column(String, nullable=False)
    https: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    last_seen: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    status: Mapped[str | None] = mapped_column(String(50))
    hdd_status: Mapped[str | None] = mapped_column(String(50))
    hdd_total_bytes: Mapped[int | None] = mapped_column(BigInteger)
    hdd_free_bytes: Mapped[int | None] = mapped_column(BigInteger)
    temperature_celsius: Mapped[float | None] = mapped_column(Float)
    location: Mapped["Location"] = relationship(back_populates="recorders")
    cameras: Mapped[list["Camera"]] = relationship(back_populates="recorder")

    @property
    def password(self) -> str:
        return CredentialVault().decrypt(self.password_encrypted)

    @password.setter
    def password(self, value: str) -> None:
        self.password_encrypted = CredentialVault().encrypt(value)
