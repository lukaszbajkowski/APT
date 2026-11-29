"""Wiadomość z kluczem z urządzenia: wysłana ponownie z kolejki (po zerwanym połączeniu) nie tworzy duplikatu.

Revision ID: 0055
Revises: 0054
"""

import sqlalchemy as sa
from alembic import op

revision = "0055"
down_revision = "0054"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("hr_messages", sa.Column("client_key", sa.String(40), nullable=True))
    op.create_index(
        "uq_hr_messages_thread_client_key",
        "hr_messages",
        ["thread_id", "author_id", "client_key"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index("uq_hr_messages_thread_client_key", table_name="hr_messages")
    op.drop_column("hr_messages", "client_key")
