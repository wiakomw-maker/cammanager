"""Retire organization catalogs while retaining old assignments for downgrade."""
from alembic import op
import sqlalchemy as sa

revision = "20261226_0006"
down_revision = "20261226_0005"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("LOCK TABLE recorders, locations, companies IN ACCESS EXCLUSIVE MODE")
    op.execute("CREATE SCHEMA cam_archive_0006")
    op.execute("CREATE TABLE cam_archive_0006.assignments AS SELECT id, location_id FROM recorders")
    op.drop_column("recorders", "location_id")
    op.execute("ALTER TABLE companies SET SCHEMA cam_archive_0006")
    op.execute("ALTER TABLE locations SET SCHEMA cam_archive_0006")


def downgrade():
    op.execute("ALTER TABLE cam_archive_0006.companies SET SCHEMA public")
    op.execute("ALTER TABLE cam_archive_0006.locations SET SCHEMA public")
    op.add_column("recorders", sa.Column("location_id", sa.Integer(), nullable=True))
    op.execute("""UPDATE recorders AS r SET location_id = a.location_id
                  FROM cam_archive_0006.assignments AS a WHERE r.id = a.id""")
    # Devices added after the upgrade never had a location in the old model.
    op.execute("""DO $$
        DECLARE org_id integer; loc_id integer;
        BEGIN
            IF EXISTS (SELECT 1 FROM recorders WHERE location_id IS NULL) THEN
                INSERT INTO companies (name) VALUES ('Nieprzypisane') RETURNING id INTO org_id;
                INSERT INTO locations (company_id, name) VALUES (org_id, 'Nieprzypisane') RETURNING id INTO loc_id;
                UPDATE recorders SET location_id = loc_id WHERE location_id IS NULL;
            END IF;
        END $$""")
    op.alter_column("recorders", "location_id", nullable=False)
    op.create_foreign_key("recorders_location_id_fkey", "recorders", "locations", ["location_id"], ["id"])
    op.create_index("ix_recorders_location_id", "recorders", ["location_id"])
    op.execute("DROP TABLE cam_archive_0006.assignments")
    op.execute("DROP SCHEMA cam_archive_0006")
