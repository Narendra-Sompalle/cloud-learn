"""Coin wallets, challenge reservations, paid top-ups and surprise gift milestones."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql as pg

revision = '0035_challenge_coins'
down_revision = '0034_topic_completion_certs'
branch_labels = None
depends_on = None


def date():
    return sa.Column('created_at', sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now())


def learner(reference='learners.id', primary=False):
    return sa.Column('learner_id', pg.UUID(as_uuid=True), sa.ForeignKey(reference, ondelete='CASCADE'), nullable=False, primary_key=primary)


def upgrade():
    op.create_table('coin_wallets', learner(primary=True),
        sa.Column('balance', sa.BigInteger(), nullable=False), sa.Column('reserved', sa.BigInteger(), nullable=False),
        sa.Column('earned', sa.BigInteger(), nullable=False), sa.Column('refund_debt', sa.BigInteger(), nullable=False), date(),
        sa.CheckConstraint('balance >= 0 and reserved >= 0 and reserved <= balance and earned >= 0 and refund_debt >= 0', name='ck_coin_wallet_nonnegative'))
    op.create_table('coin_transactions', sa.Column('id', pg.UUID(as_uuid=True), primary_key=True),
        learner('coin_wallets.learner_id'), sa.Column('kind', sa.String(24), nullable=False),
        sa.Column('balance_delta', sa.BigInteger(), nullable=False), sa.Column('reserved_delta', sa.BigInteger(), nullable=False),
        sa.Column('earned_delta', sa.BigInteger(), nullable=False),
        sa.Column('challenge_id', pg.UUID(as_uuid=True), sa.ForeignKey('quiz_challenges.id', ondelete='SET NULL')),
        sa.Column('course_id', sa.String(), sa.ForeignKey('certification_paths.id', ondelete='SET NULL')),
        sa.Column('idempotency_key', sa.String(180), nullable=False, unique=True), date(), sa.CheckConstraint('earned_delta >= 0'))
    op.create_index('ix_coin_transactions_learner_date', 'coin_transactions', ['learner_id', 'created_at'])
    op.create_table('challenge_coin_stakes',
        sa.Column('challenge_id', pg.UUID(as_uuid=True), sa.ForeignKey('quiz_challenges.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('coins_per_question', sa.Integer(), nullable=False),
        sa.Column('challenger_reserved', sa.Boolean(), nullable=False), sa.Column('recipient_reserved', sa.Boolean(), nullable=False),
        sa.Column('status', sa.String(16), nullable=False), sa.Column('challenger_delta', sa.Integer(), nullable=False),
        sa.Column('recipient_delta', sa.Integer(), nullable=False), sa.Column('settled_at', sa.DateTime(timezone=True)),
        sa.CheckConstraint("status in ('reserved','settled','released')", name='ck_challenge_coin_stake_status'), sa.CheckConstraint('coins_per_question > 0'))
    op.create_table('coin_packages', sa.Column('package_id', sa.String(50), primary_key=True),
        sa.Column('coins', sa.BigInteger(), nullable=False), sa.Column('amount_minor', sa.BigInteger(), nullable=False),
        sa.Column('currency', sa.String(3), nullable=False), sa.Column('active', sa.Boolean(), nullable=False),
        sa.CheckConstraint('coins > 0 and amount_minor > 0'))
    op.bulk_insert(sa.table('coin_packages', sa.column('package_id', sa.String()), sa.column('coins', sa.BigInteger()),
        sa.column('amount_minor', sa.BigInteger()), sa.column('currency', sa.String()), sa.column('active', sa.Boolean())), [
            {'package_id': 'coins-100', 'coins': 100, 'amount_minor': 1000, 'currency': 'INR', 'active': True},
            {'package_id': 'coins-500', 'coins': 500, 'amount_minor': 3000, 'currency': 'INR', 'active': True}])
    op.create_table('coin_purchases', sa.Column('id', pg.UUID(as_uuid=True), primary_key=True), learner(),
        sa.Column('package_id', sa.String(50), sa.ForeignKey('coin_packages.package_id'), nullable=False),
        sa.Column('coins_granted', sa.BigInteger(), nullable=False), sa.Column('amount_minor', sa.BigInteger(), nullable=False),
        sa.Column('currency', sa.String(3), nullable=False), sa.Column('payment_method', sa.String(20), nullable=False),
        sa.Column('status', sa.String(16), nullable=False), sa.Column('provider_checkout_id', sa.Text(), unique=True),
        sa.Column('provider_order_id', sa.Text()), sa.Column('provider_payment_id', sa.Text(), unique=True),
        sa.Column('refunded_minor', sa.BigInteger(), nullable=False), sa.Column('reversed_coins', sa.BigInteger(), nullable=False), date(),
        sa.CheckConstraint("status in ('pending','paid','failed','expired','refunded')"),
        sa.CheckConstraint('coins_granted > 0 and amount_minor > 0 and refunded_minor >= 0 and refunded_minor <= amount_minor and reversed_coins >= 0 and reversed_coins <= coins_granted'))
    op.create_table('coin_payment_events', sa.Column('event_id', sa.String(255), primary_key=True),
        sa.Column('purchase_id', pg.UUID(as_uuid=True), sa.ForeignKey('coin_purchases.id'), nullable=False),
        sa.Column('refund_id', sa.String(255), unique=True), date())
    op.create_table('coin_rewards', learner('coin_wallets.learner_id', primary=True),
        sa.Column('earned_threshold', sa.BigInteger(), primary_key=True), sa.Column('status', sa.String(20), nullable=False),
        sa.Column('gift_name', sa.String(160)), sa.Column('voucher_code', sa.Text()), sa.Column('instructions', sa.Text()),
        sa.Column('issued_by', pg.UUID(as_uuid=True), sa.ForeignKey('users.id', ondelete='SET NULL')),
        sa.Column('issued_at', sa.DateTime(timezone=True)), date(), sa.CheckConstraint("status in ('eligible','issued')"),
        sa.CheckConstraint('earned_threshold > 0 and earned_threshold % 10000 = 0'))


def downgrade():
    # Wallet history and issued vouchers must never be silently discarded.
    op.execute("DO $$ BEGIN IF EXISTS (SELECT 1 FROM coin_transactions) THEN RAISE EXCEPTION 'Coin transactions exist; export and reconcile them before downgrade'; END IF; END $$")
    for table in ['coin_rewards', 'coin_payment_events', 'coin_purchases', 'coin_packages', 'challenge_coin_stakes', 'coin_transactions', 'coin_wallets']:
        op.drop_table(table)
