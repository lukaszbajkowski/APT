"""Rozmowy głosowe w aplikacji: kto z kadr dzwonił, do kogo, kiedy, jak długo i notatka (bez nagrania).

Revision ID: 0061
Revises: 0060
"""

import sqlalchemy as sa
from alembic import op

revision = "0061"
down_revision = "0060"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "voice_calls",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "employee_id", sa.Integer(), sa.ForeignKey("employees.id", ondelete="CASCADE"), nullable=False
        ),  # noqa: E501
        sa.Column("staff_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("status", sa.String(12), nullable=False, server_default="ringing"),
        sa.Column("started_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("answered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("note", sa.String(2000), nullable=True),
    )
    op.create_index("ix_voice_calls_employee_id", "voice_calls", ["employee_id"])


def downgrade() -> None:
    op.drop_index("ix_voice_calls_employee_id", table_name="voice_calls")
    op.drop_table("voice_calls")
