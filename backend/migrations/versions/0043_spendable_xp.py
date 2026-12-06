"""User-requested legacy coin reset and reversible XP currency accounts."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = '0043_spendable_xp'
down_revision = '0042_xp_currency'
branch_labels = None
depends_on = None


def upgrade():
    op.execute('LOCK TABLE coin_wallets, coin_transactions, challenge_coin_stakes, quiz_challenges IN SHARE ROW EXCLUSIVE MODE')
    op.create_table('currency_resets',
        sa.Column('reset_key', sa.String(80), primary_key=True),
        sa.Column('snapshot', JSONB(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()))
    op.execute("""INSERT INTO currency_resets(reset_key, snapshot) VALUES ('spendable_xp_v2', jsonb_build_object(
        'wallets', (SELECT coalesce(jsonb_agg(to_jsonb(w)), '[]'::jsonb) FROM coin_wallets w),
        'stakes', (SELECT coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) FROM challenge_coin_stakes s WHERE s.status='reserved'),
        'challenges', (SELECT coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) FROM quiz_challenges c WHERE c.id IN (SELECT challenge_id FROM challenge_coin_stakes WHERE status='reserved')),
        'packages', (SELECT coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) FROM coin_packages p)))""")
    for unit in ('bronze', 'silver', 'gold', 'diamond'):
        op.add_column('coin_wallets', sa.Column(unit, sa.BigInteger(), nullable=False, server_default='0'))
        op.add_column('coin_transactions', sa.Column(unit + '_delta', sa.BigInteger(), nullable=False, server_default='0'))
    op.create_check_constraint('ck_coin_holdings_nonnegative', 'coin_wallets', 'bronze >= 0 and silver >= 0 and gold >= 0 and diamond >= 0')
    for table in ('coin_transactions', 'challenge_coin_stakes'):
        op.add_column(table, sa.Column('currency_version', sa.Integer(), nullable=False, server_default='1'))
        op.alter_column(table, 'currency_version', server_default='2')
    for name in ('from_unit', 'to_unit'):
        op.add_column('coin_transactions', sa.Column(name, sa.String(12)))
    for name in ('from_amount', 'to_amount'):
        op.add_column('coin_transactions', sa.Column(name, sa.BigInteger()))
    op.execute("""INSERT INTO coin_transactions(id, learner_id, kind, balance_delta, reserved_delta, earned_delta, idempotency_key, currency_version)
        SELECT gen_random_uuid(), learner_id, 'currency_reset', -balance, -reserved, 0, 'currency-reset-v2:' || learner_id::text, 1
        FROM coin_wallets WHERE balance <> 0 OR reserved <> 0""")
    # Old gold-backed reservations cannot spend or mint the replacement XP.
    op.execute("UPDATE quiz_challenges SET status='expired' WHERE status IN ('draft','pending','accepted') AND id IN (SELECT challenge_id FROM challenge_coin_stakes WHERE status='reserved')")
    op.execute("UPDATE challenge_coin_stakes SET status='released', settled_at=now() WHERE status='reserved'")
    op.execute('UPDATE coin_wallets SET balance=0, reserved=0, earned=0, refund_debt=0')
    op.execute('UPDATE coin_packages SET active=false')


def downgrade():
    raise RuntimeError('A currency reset and subsequent exchanges require an audited reconciliation; use currency_resets and the immutable ledgers.')
