"""Retire coin denominations and preserve their XP value in each wallet."""

from alembic import op
import sqlalchemy as sa


revision = "0058_xp_only_wallet"
down_revision = "0057_roadmap_credential_link"
branch_labels = None
depends_on = None


def upgrade():
    # Coin balances were all reversible claims against earned XP. Restore their
    # exact value to the spendable and claimable XP pools without changing the
    # learner's lifetime earned XP or level.
    op.execute(sa.text("""
        INSERT INTO coin_transactions (
            id, learner_id, kind, balance_delta, reserved_delta, earned_delta,
            claimable_delta, currency_version, idempotency_key, created_at
        )
        SELECT gen_random_uuid(), learner_id, 'coin_conversion_retired',
            bronze * 10 + silver * 100 + gold * 1000 + diamond * 10000,
            0, 0, bronze * 10 + silver * 100 + gold * 1000 + diamond * 10000,
            2, 'retired-coins-xp:' || learner_id::text, now()
        FROM coin_wallets
        WHERE bronze <> 0 OR silver <> 0 OR gold <> 0 OR diamond <> 0
    """))
    op.execute(sa.text("""
        UPDATE coin_wallets
        SET balance = balance + bronze * 10 + silver * 100 + gold * 1000 + diamond * 10000,
            claimable_xp = claimable_xp + bronze * 10 + silver * 100 + gold * 1000 + diamond * 10000,
            bronze = 0, silver = 0, gold = 0, diamond = 0
        WHERE bronze <> 0 OR silver <> 0 OR gold <> 0 OR diamond <> 0
    """))
    op.drop_constraint("ck_coin_holdings_nonnegative", "coin_wallets", type_="check")
    for column in ("bronze", "silver", "gold", "diamond"):
        op.drop_column("coin_wallets", column)
    for column in ("bronze_delta", "silver_delta", "gold_delta", "diamond_delta"):
        op.drop_column("coin_transactions", column)
    for column in ("from_unit", "to_unit", "from_amount", "to_amount"):
        op.drop_column("coin_transactions", column)


def downgrade():
    # The original denomination mix cannot be reconstructed from XP totals.
    raise RuntimeError("XP-only wallets cannot be downgraded without restoring an audited denomination snapshot")
