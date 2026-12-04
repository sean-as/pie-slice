"""recurring expenses

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-04 00:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0002'
down_revision: Union[str, Sequence[str], None] = '0001'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table('recurring_expenses',
    sa.Column('pk', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('group_id', sa.String(length=36), nullable=False),
    sa.Column('description', sa.String(length=500), nullable=False),
    sa.Column('amount_cents', sa.Integer(), nullable=False),
    sa.Column('payer_id', sa.String(length=36), nullable=False),
    sa.Column('split_method', sa.String(length=20), nullable=False),
    sa.Column('category', sa.String(length=100), nullable=True),
    sa.Column('frequency', sa.String(length=10), nullable=False),
    sa.Column('start_date', sa.Date(), nullable=False),
    sa.Column('end_date', sa.Date(), nullable=True),
    sa.Column('periods_done', sa.Integer(), nullable=False),
    sa.Column('active', sa.Boolean(), nullable=False),
    sa.Column('needs_attention', sa.Boolean(), nullable=False),
    sa.Column('created_by_user_id', sa.String(length=36), nullable=False),
    sa.ForeignKeyConstraint(['group_id'], ['groups.id'], ),
    sa.PrimaryKeyConstraint('pk')
    )
    with op.batch_alter_table('recurring_expenses', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_recurring_expenses_group_id'), ['group_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_recurring_expenses_id'), ['id'], unique=True)

    op.create_table('recurring_expense_splits',
    sa.Column('pk', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('recurring_id', sa.String(length=36), nullable=False),
    sa.Column('member_id', sa.String(length=36), nullable=False),
    sa.Column('amount_cents', sa.Integer(), nullable=False),
    sa.ForeignKeyConstraint(['recurring_id'], ['recurring_expenses.id'], ),
    sa.PrimaryKeyConstraint('pk')
    )
    with op.batch_alter_table('recurring_expense_splits', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_recurring_expense_splits_recurring_id'), ['recurring_id'], unique=False)

    with op.batch_alter_table('expenses', schema=None) as batch_op:
        batch_op.add_column(sa.Column('recurring_id', sa.String(length=36), nullable=True))
        batch_op.create_index(batch_op.f('ix_expenses_recurring_id'), ['recurring_id'], unique=False)


def downgrade() -> None:
    with op.batch_alter_table('expenses', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_expenses_recurring_id'))
        batch_op.drop_column('recurring_id')

    with op.batch_alter_table('recurring_expense_splits', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_recurring_expense_splits_recurring_id'))
    op.drop_table('recurring_expense_splits')

    with op.batch_alter_table('recurring_expenses', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_recurring_expenses_id'))
        batch_op.drop_index(batch_op.f('ix_recurring_expenses_group_id'))
    op.drop_table('recurring_expenses')
