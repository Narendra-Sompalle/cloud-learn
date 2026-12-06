"""Keep one 100-XP account allowance and compensate duplicate login grants."""
from alembic import op
import sqlalchemy as sa

revision = '0045_one_time_starter_xp'
down_revision = '0044_claimable_xp'
branch_labels = None
depends_on = None


def upgrade():
    op.execute('LOCK TABLE coin_wallets, coin_transactions IN SHARE ROW EXCLUSIVE MODE')
    # Validate every correction before changing any account. Earned balances,
    # held coins and outstanding challenge reservations must stay intact.
    unsafe = op.get_bind().scalar(sa.text('''WITH grants AS (
        SELECT learner_id, greatest(0, sum(balance_delta)-100) AS extra
        FROM coin_transactions WHERE currency_version=2
        AND kind IN ('fresh_start','login_bonus','signup_bonus') AND balance_delta>0
        GROUP BY learner_id
    ) SELECT count(*) FROM grants g JOIN coin_wallets w USING (learner_id)
      WHERE g.extra>least(w.balance-w.claimable_xp,w.balance-w.reserved)
      AND NOT EXISTS (SELECT 1 FROM coin_transactions t
        WHERE t.idempotency_key='starter-correction-v1:' || w.learner_id::text)'''))
    if unsafe:
        raise RuntimeError('Extra starter XP is spent or reserved. Reconcile those accounts before upgrade; earned XP and reservations have not been changed.')
    op.execute('''WITH grants AS (
        SELECT learner_id, sum(balance_delta)-100 AS extra FROM coin_transactions
        WHERE currency_version=2 AND kind IN ('fresh_start','login_bonus','signup_bonus') AND balance_delta>0
        GROUP BY learner_id HAVING sum(balance_delta)>100
    ), corrections AS (
        INSERT INTO coin_transactions(id,learner_id,kind,balance_delta,reserved_delta,earned_delta,claimable_delta,idempotency_key,currency_version)
        SELECT gen_random_uuid(),learner_id,'starter_adjustment',-extra,0,0,0,
          'starter-correction-v1:' || learner_id::text,2 FROM grants
        ON CONFLICT (idempotency_key) DO NOTHING RETURNING learner_id,balance_delta
    ) UPDATE coin_wallets w SET balance=w.balance+c.balance_delta
      FROM corrections c WHERE c.learner_id=w.learner_id''')
    # Zero-value receipts acknowledge previous grants without creating more XP.
    # Retain all original transactions and their immutable audit history.
    op.execute('''INSERT INTO coin_transactions(id,learner_id,kind,balance_delta,reserved_delta,earned_delta,claimable_delta,idempotency_key,currency_version)
        SELECT gen_random_uuid(),learner_id,'starter_receipt',0,0,0,0,'starter-xp:' || learner_id::text,2
        FROM coin_transactions WHERE currency_version=2
        AND kind IN ('fresh_start','login_bonus','signup_bonus') AND balance_delta>0 GROUP BY learner_id
        ON CONFLICT (idempotency_key) DO NOTHING''')


def downgrade():
    raise RuntimeError('Starter grants were reconciled with compensating transactions; restore only through an audited reconciliation.')
