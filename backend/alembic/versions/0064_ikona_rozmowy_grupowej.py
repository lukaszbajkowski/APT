"""Rozmowa grupowa: ikona z listy albo zdjęcie.

Revision ID: 0064
Revises: 0063
"""

import sqlalchemy as sa
from alembic import op

revision = "0064"
down_revision = "0063"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("hr_threads", sa.Column("icon", sa.String(40), nullable=True))
    op.add_column("hr_threads", sa.Column("photo_file", sa.String(80), nullable=True))


def downgrade() -> None:
    op.drop_column("hr_threads", "photo_file")
    op.drop_column("hr_threads", "icon")
