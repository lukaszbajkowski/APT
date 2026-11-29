"""Komunikat wysłany do listy odbiorców: nazwa listy z chwili wysyłki.

Revision ID: 0054
Revises: 0053
"""

import sqlalchemy as sa
from alembic import op

revision = "0054"
down_revision = "0053"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("broadcasts", sa.Column("list_name", sa.String(120), nullable=True))


def downgrade() -> None:
    op.drop_column("broadcasts", "list_name")
