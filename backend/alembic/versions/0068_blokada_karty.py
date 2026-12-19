"""Czasowa blokada karty pracownika (np. urlop, decyzja kadr) – kod z aplikacji nie przechodzi przez skaner.

Revision ID: 0068
Revises: 0067
"""

import sqlalchemy as sa
from alembic import op

revision = "0068"
down_revision = "0067"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "employees", sa.Column("card_blocked", sa.Boolean(), server_default=sa.false(), nullable=False)
    )


def downgrade() -> None:
    op.drop_column("employees", "card_blocked")
