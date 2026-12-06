"""Version challenge settlement; winners earn per correct answer without deductions."""
from alembic import op
import sqlalchemy as sa

revision = '0037_challenge_winner_rewards'
down_revision = '0036_demo_learners'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('challenge_coin_stakes', sa.Column('settlement_version', sa.Integer(), nullable=False, server_default='1'))
    # Historical settlements retain their original accounting. Open challenges use the new rule.
    op.execute("UPDATE challenge_coin_stakes SET settlement_version = 2 WHERE status = 'reserved'")
    op.alter_column('challenge_coin_stakes', 'settlement_version', server_default='2')
    op.create_check_constraint('ck_challenge_coin_settlement_version', 'challenge_coin_stakes', 'settlement_version in (1, 2)')


def downgrade():
    op.execute("DO $$ BEGIN IF EXISTS (SELECT 1 FROM challenge_coin_stakes WHERE settlement_version = 2 AND status = 'settled') THEN RAISE EXCEPTION 'Version 2 settlements exist; preserve and reconcile their coin accounting before downgrade'; END IF; END $$")
    op.drop_constraint('ck_challenge_coin_settlement_version', 'challenge_coin_stakes', type_='check')
    op.drop_column('challenge_coin_stakes', 'settlement_version')
