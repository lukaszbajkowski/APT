"""Drugi telefon pracownika: najwyżej jeden polski i jeden zagraniczny.

Numer trafia do wolnego pola, a który jest polski, a który zagraniczny, wynika z kierunkowego –
dotychczasowe numery zostają na miejscu, bez przenoszenia danych.

Revision ID: 0059
Revises: 0058
"""

import sqlalchemy as sa
from alembic import op

revision = "0059"
down_revision = "0058"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("employees", sa.Column("phone2_enc", sa.LargeBinary(), nullable=True))
    op.add_column("employees", sa.Column("phone2_verified_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("employees", sa.Column("phone2_hash", sa.String(64), nullable=True))
    op.create_unique_constraint("uq_employees_phone2_hash", "employees", ["phone2_hash"])
    op.alter_column("contact_verifications", "kind", type_=sa.String(16), existing_nullable=False)


def downgrade() -> None:
    op.alter_column("contact_verifications", "kind", type_=sa.String(5), existing_nullable=False)
    op.drop_constraint("uq_employees_phone2_hash", "employees", type_="unique")
    op.drop_column("employees", "phone2_hash")
    op.drop_column("employees", "phone2_verified_at")
    op.drop_column("employees", "phone2_enc")
