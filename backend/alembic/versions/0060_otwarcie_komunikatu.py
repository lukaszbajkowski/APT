"""Komunikaty: chwila pierwszego otwarcia przez pracownika (obok potwierdzenia „Przeczytałem(-am)”).

Kadry widzą trzy stany: nie otworzył, otworzył bez potwierdzenia, potwierdził.
Starsze komunikaty nie mają tej informacji – pole zostaje puste.

Revision ID: 0060
Revises: 0059
"""

import sqlalchemy as sa
from alembic import op

revision = "0060"
down_revision = "0059"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("broadcast_recipients", sa.Column("opened_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("broadcast_recipients", "opened_at")
