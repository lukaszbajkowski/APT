"""Rozmowa grupowa z własną nazwą (nadaną przez kadry).

Revision ID: 0056
Revises: 0055
"""

import sqlalchemy as sa
from alembic import op

revision = "0056"
down_revision = "0055"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("hr_threads", sa.Column("group_name", sa.String(80), nullable=True))


def downgrade() -> None:
    op.drop_column("hr_threads", "group_name")
