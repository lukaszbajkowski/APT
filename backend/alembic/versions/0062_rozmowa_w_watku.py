"""Rozmowa głosowa: w której rozmowie tekstowej jest wpis „Rozmowa głosowa · …” (pusta – starsze rozmowy).

Revision ID: 0062
Revises: 0061
"""

import sqlalchemy as sa
from alembic import op

revision = "0062"
down_revision = "0061"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "voice_calls",
        sa.Column(
            "thread_id", sa.Integer(), sa.ForeignKey("hr_threads.id", ondelete="SET NULL"), nullable=True
        ),
    )


def downgrade() -> None:
    op.drop_column("voice_calls", "thread_id")
