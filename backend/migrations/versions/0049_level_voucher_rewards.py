"""Add level rewards, voucher inventory, expiry, and audit history."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = '0049_level_voucher_rewards'
down_revision = '0048_challenge_catalog'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('level_reward_cursors',
        sa.Column('learner_id', sa.Uuid(), sa.ForeignKey('coin_wallets.learner_id', ondelete='CASCADE'), primary_key=True),
        sa.Column('processed_level', sa.Integer(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False))
    # Existing learners start from their current level; launch does not grant backdated rewards.
    op.execute('INSERT INTO level_reward_cursors (learner_id, processed_level) SELECT learner_id, CAST(earned / 500 AS INTEGER) + 1 FROM coin_wallets')

    op.create_table('reward_vouchers',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('merchant_name', sa.String(120), nullable=False),
        sa.Column('code', sa.Text(), nullable=False),
        sa.Column('code_fingerprint', sa.String(64), nullable=False, unique=True),
        sa.Column('expiry_days', sa.Integer(), nullable=False, server_default='10'),
        sa.Column('status', sa.String(16), nullable=False, server_default='available'),
        sa.Column('assigned_learner_id', sa.Uuid(), sa.ForeignKey('learners.id', ondelete='SET NULL')),
        sa.Column('assigned_at', sa.DateTime(timezone=True)),
        sa.Column('created_by', sa.Uuid(), sa.ForeignKey('users.id', ondelete='SET NULL')),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("status in ('available','assigned','retired')", name='ck_reward_voucher_status'),
        sa.CheckConstraint('expiry_days >= 1'))

    op.create_table('level_rewards',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('learner_id', sa.Uuid(), sa.ForeignKey('learners.id', ondelete='SET NULL')),
        sa.Column('level', sa.Integer(), nullable=False),
        sa.Column('zone', sa.String(20), nullable=False),
        sa.Column('outcome', sa.String(12), nullable=False),
        sa.Column('voucher_id', sa.Uuid(), sa.ForeignKey('reward_vouchers.id', ondelete='SET NULL'), unique=True),
        sa.Column('xp_amount', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('merchant_name', sa.String(120)),
        sa.Column('voucher_code', sa.Text()),
        sa.Column('voucher_instructions', sa.Text()),
        sa.Column('assigned_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True)),
        sa.Column('revealed_at', sa.DateTime(timezone=True)),
        sa.Column('reminder_sent_for', sa.DateTime(timezone=True)),
        sa.Column('rule_version', sa.Integer(), nullable=False, server_default='1'),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint('learner_id', 'level', name='uq_level_reward_learner_level'),
        sa.CheckConstraint("outcome in ('voucher','xp')", name='ck_level_reward_outcome'),
        sa.CheckConstraint('level >= 8 and xp_amount >= 0', name='ck_level_reward_values'))
    op.create_index('ix_level_rewards_learner_id', 'level_rewards', ['learner_id'])
    op.create_index('ix_level_rewards_expiry', 'level_rewards', ['expires_at'])

    op.create_table('reward_notifications',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('learner_id', sa.Uuid(), sa.ForeignKey('learners.id', ondelete='CASCADE'), nullable=False),
        sa.Column('reward_id', sa.Uuid(), sa.ForeignKey('level_rewards.id', ondelete='SET NULL')),
        sa.Column('kind', sa.String(24), nullable=False),
        sa.Column('deadline', sa.DateTime(timezone=True)),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('read_at', sa.DateTime(timezone=True)),
        sa.UniqueConstraint('reward_id', 'kind', 'deadline', name='uq_reward_notification_deadline'),
        sa.CheckConstraint("kind in ('reward_granted','voucher_expiring','voucher_expiry_changed','voucher_replaced')", name='ck_reward_notification_kind'))
    op.create_index('ix_reward_notifications_learner_id', 'reward_notifications', ['learner_id'])

    op.create_table('reward_audits',
        sa.Column('id', sa.Uuid(), primary_key=True),
        sa.Column('admin_id', sa.Uuid(), sa.ForeignKey('users.id', ondelete='SET NULL')),
        sa.Column('voucher_id', sa.Uuid(), sa.ForeignKey('reward_vouchers.id', ondelete='SET NULL')),
        sa.Column('reward_id', sa.Uuid(), sa.ForeignKey('level_rewards.id', ondelete='SET NULL')),
        sa.Column('action', sa.String(32), nullable=False),
        sa.Column('details', postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default='{}'),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False))

    op.create_table('reward_settings',
        sa.Column('key', sa.String(40), primary_key=True),
        sa.Column('value', sa.Integer(), nullable=False),
        sa.Column('updated_by', sa.Uuid(), sa.ForeignKey('users.id', ondelete='SET NULL')),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False))
    op.execute("INSERT INTO reward_settings (key, value) VALUES ('default_expiry_days', 10)")


def downgrade():
    op.drop_table('reward_settings')
    op.drop_table('reward_audits')
    op.drop_index('ix_reward_notifications_learner_id', table_name='reward_notifications')
    op.drop_table('reward_notifications')
    op.drop_index('ix_level_rewards_expiry', table_name='level_rewards')
    op.drop_index('ix_level_rewards_learner_id', table_name='level_rewards')
    op.drop_table('level_rewards')
    op.drop_table('reward_vouchers')
    op.drop_table('level_reward_cursors')
