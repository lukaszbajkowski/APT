"""„Pierwszy raz tutaj?” zapamiętane na koncie, osobno dla telefonu i komputera.

Revision ID: 0063
Revises: 0062
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0063"
down_revision = "0062"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("seen_hints", JSONB(), server_default="[]", nullable=False))


def downgrade() -> None:
    op.drop_column("users", "seen_hints")
