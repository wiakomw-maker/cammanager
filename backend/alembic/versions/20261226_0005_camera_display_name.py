"""Persist optional panel names independently of channel synchronization."""
from alembic import op
import sqlalchemy as sa

revision = "20261226_0005"
down_revision = "20261226_0004"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("cameras", sa.Column("display_name", sa.String(255), nullable=True))


def downgrade():
    op.drop_column("cameras", "display_name")
