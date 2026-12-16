"""Rozmowa grupowa: kształt ikony wybranej z katalogu Tabler.

Revision ID: 0065
Revises: 0064
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0065"
down_revision = "0064"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("hr_threads", sa.Column("icon_nodes", JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("hr_threads", "icon_nodes")
