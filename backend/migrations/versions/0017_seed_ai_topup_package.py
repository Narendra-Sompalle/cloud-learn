"""Seed the initial paid AI token top-up package."""
from alembic import op

revision = "0017_seed_ai_topup_package"
down_revision = "0016_ai_payments"
branch_labels = None
depends_on = None


def upgrade():
    op.execute(
        """
        INSERT INTO ai_token_top_up_packages
            (id, package_id, name, tokens, amount_minor, currency, active, created_at)
        VALUES
            ('2c3e6df8-73b2-4d65-bddc-97db2be42724', 'ai-topup-5000',
             '5,000 tokens', 5000, 49900, 'INR', true, now())
        ON CONFLICT (package_id) DO UPDATE SET
            name = EXCLUDED.name,
            tokens = EXCLUDED.tokens,
            amount_minor = EXCLUDED.amount_minor,
            currency = EXCLUDED.currency,
            active = true
        """
    )


def downgrade():
    # Keep the catalog row for audit/history; disable the seeded offer instead.
    op.execute(
        "UPDATE ai_token_top_up_packages SET active = false "
        "WHERE package_id = 'ai-topup-5000'"
    )
