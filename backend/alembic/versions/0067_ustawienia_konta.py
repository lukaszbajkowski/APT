"""Ustawienia konta (ekran startowy i kolejne) w jednym polu JSON.

Revision ID: 0067
Revises: 0066
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0067"
down_revision = "0066"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("prefs", JSONB(), server_default="{}", nullable=False))


def downgrade() -> None:
    op.drop_column("users", "prefs")
