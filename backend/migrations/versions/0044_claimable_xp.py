"""Separate earned XP eligible for coin claims from starter/login XP."""
from alembic import op
import sqlalchemy as sa

revision = '0044_claimable_xp'
down_revision = '0043_spendable_xp'
branch_labels = None
depends_on = None


def upgrade():
    op.execute('LOCK TABLE coin_wallets, coin_transactions, challenge_coin_stakes IN SHARE ROW EXCLUSIVE MODE')
    # This installation was explicitly reset to starter XP before this policy.
    # Never guess eligibility for historical funded activity in another database.
    pending = op.get_bind().scalar(sa.text('''SELECT count(*) FROM coin_wallets WHERE earned<>0 OR reserved<>0
        OR bronze<>0 OR silver<>0 OR gold<>0 OR diamond<>0'''))
    if pending:
        raise RuntimeError('Historical earnings, coins or reservations exist. Reconcile their XP sources before enabling claimable XP; balances have not been changed.')
    op.add_column('coin_wallets', sa.Column('claimable_xp', sa.BigInteger(), nullable=False, server_default='0'))
    op.create_check_constraint('ck_claimable_xp_balance', 'coin_wallets', 'claimable_xp >= 0 and claimable_xp <= balance')
    op.add_column('coin_transactions', sa.Column('claimable_delta', sa.BigInteger(), nullable=False, server_default='0'))


def downgrade():
    if op.get_bind().scalar(sa.text('SELECT count(*) FROM coin_transactions WHERE claimable_delta<>0')):
        raise RuntimeError('Claimable XP exists; reconcile eligibility before downgrade.')
    op.drop_column('coin_transactions', 'claimable_delta')
    op.drop_constraint('ck_claimable_xp_balance', 'coin_wallets', type_='check')
    op.drop_column('coin_wallets', 'claimable_xp')
