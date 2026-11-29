"""Listy odbiorców wiadomości: zapisane zestawy osób i innych list (prywatne lub wspólne dla kadr).

Revision ID: 0053
Revises: 0052
"""

import sqlalchemy as sa
from alembic import op

revision = "0053"
down_revision = "0052"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "recipient_lists",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("owner_id", sa.Integer, sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("shared", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_recipient_lists_owner_id", "recipient_lists", ["owner_id"])
    op.create_table(
        "recipient_list_items",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column(
            "list_id", sa.Integer, sa.ForeignKey("recipient_lists.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column(
            "employee_id", sa.Integer, sa.ForeignKey("employees.id", ondelete="CASCADE"), nullable=True
        ),
        sa.Column(
            "child_list_id",
            sa.Integer,
            sa.ForeignKey("recipient_lists.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.CheckConstraint("(employee_id IS NULL) <> (child_list_id IS NULL)", name="ck_recipient_item_one"),
    )
    op.create_index("ix_recipient_list_items_list_id", "recipient_list_items", ["list_id"])


def downgrade() -> None:
    op.drop_table("recipient_list_items")
    op.drop_table("recipient_lists")
