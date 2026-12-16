"""Strona menu bocznego na komputerze (lewa / prawa) zapamiętana na koncie.

Revision ID: 0066
Revises: 0065
"""

import sqlalchemy as sa
from alembic import op

revision = "0066"
down_revision = "0065"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("nav_side", sa.String(5), server_default="left", nullable=False))


def downgrade() -> None:
    op.drop_column("users", "nav_side")
