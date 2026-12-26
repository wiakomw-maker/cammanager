"""Encrypt the primary recorder credential with the external application key."""
from alembic import op
import sqlalchemy as sa

from app.services.credentials import CredentialVault

revision = "20261226_0004"
down_revision = "20260731_0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("recorders", "password", new_column_name="password_encrypted",
                    type_=sa.String(), existing_type=sa.String(255))
    connection = op.get_bind()
    vault = CredentialVault()
    for row in connection.execute(sa.text("SELECT id, password_encrypted FROM recorders")):
        connection.execute(sa.text("UPDATE recorders SET password_encrypted=:value WHERE id=:id"),
                           {"value": vault.encrypt(row.password_encrypted), "id": row.id})


def downgrade() -> None:
    connection = op.get_bind()
    vault = CredentialVault()
    for row in connection.execute(sa.text("SELECT id, password_encrypted FROM recorders")):
        connection.execute(sa.text("UPDATE recorders SET password_encrypted=:value WHERE id=:id"),
                           {"value": vault.decrypt(row.password_encrypted), "id": row.id})
    op.alter_column("recorders", "password_encrypted", new_column_name="password",
                    type_=sa.String(255), existing_type=sa.String())
