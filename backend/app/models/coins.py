"""Challenge coins are separate from AI tokens and earned ranking points."""
import uuid
from datetime import datetime, timezone
from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint, event, select, update
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from app.database.base import Base
from app.models.base import uid, created


class CoinWallet(Base):
    __tablename__ = 'coin_wallets'
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('learners.id', ondelete='CASCADE'), primary_key=True)
    balance: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    claimable_xp: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0, server_default='0')
    reserved: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    earned: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    refund_debt: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    created_at = created()
    __table_args__ = (CheckConstraint('balance >= 0 and reserved >= 0 and reserved <= balance and earned >= 0 and refund_debt >= 0', name='ck_coin_wallet_nonnegative'), CheckConstraint('claimable_xp >= 0 and claimable_xp <= balance', name='ck_claimable_xp_balance'))


class CoinTransaction(Base):
    __tablename__ = 'coin_transactions'
    id = uid()
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('coin_wallets.learner_id', ondelete='CASCADE'), nullable=False)
    kind: Mapped[str] = mapped_column(String(24), nullable=False)
    balance_delta: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    reserved_delta: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    earned_delta: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    claimable_delta: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0, server_default='0')
    currency_version: Mapped[int] = mapped_column(Integer, nullable=False, default=2, server_default='2')
    challenge_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey('quiz_challenges.id', ondelete='SET NULL'))
    course_id: Mapped[str | None] = mapped_column(ForeignKey('certification_paths.id', ondelete='SET NULL'))
    idempotency_key: Mapped[str] = mapped_column(String(180), nullable=False, unique=True)
    created_at = created()
    __table_args__ = (CheckConstraint('earned_delta >= 0'), Index('ix_coin_transactions_learner_date', 'learner_id', 'created_at'))


class ChallengeCoinStake(Base):
    __tablename__ = 'challenge_coin_stakes'
    challenge_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('quiz_challenges.id', ondelete='CASCADE'), primary_key=True)
    coins_per_question: Mapped[int] = mapped_column(Integer, nullable=False, default=5)
    reserved_amount: Mapped[int] = mapped_column(Integer, nullable=False, default=50, server_default='50')
    challenger_reserved: Mapped[bool] = mapped_column(nullable=False, default=False)
    recipient_reserved: Mapped[bool] = mapped_column(nullable=False, default=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default='reserved')
    settlement_version: Mapped[int] = mapped_column(Integer, nullable=False, default=3, server_default='3')
    currency_version: Mapped[int] = mapped_column(Integer, nullable=False, default=2, server_default='2')
    challenger_delta: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    recipient_delta: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    settled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (CheckConstraint("status in ('reserved','settled','released')", name='ck_challenge_coin_stake_status'), CheckConstraint('coins_per_question > 0 and reserved_amount > 0'), CheckConstraint('settlement_version in (1, 2, 3)', name='ck_challenge_coin_settlement_version'))


class CoinPackage(Base):
    __tablename__ = 'coin_packages'
    package_id: Mapped[str] = mapped_column(String(50), primary_key=True)
    coins: Mapped[int] = mapped_column(BigInteger, nullable=False)
    amount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default='INR')
    active: Mapped[bool] = mapped_column(nullable=False, default=True)
    __table_args__ = (CheckConstraint('coins > 0 and amount_minor > 0'),)


class CoinPurchase(Base):
    __tablename__ = 'coin_purchases'
    id = uid()
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('learners.id', ondelete='CASCADE'), nullable=False)
    package_id: Mapped[str] = mapped_column(ForeignKey('coin_packages.package_id'), nullable=False)
    coins_granted: Mapped[int] = mapped_column(BigInteger, nullable=False)
    amount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    payment_method: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default='pending')
    provider_checkout_id: Mapped[str | None] = mapped_column(Text, unique=True)
    provider_order_id: Mapped[str | None] = mapped_column(Text)
    provider_payment_id: Mapped[str | None] = mapped_column(Text, unique=True)
    refunded_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    reversed_coins: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    created_at = created()
    __table_args__ = (CheckConstraint("status in ('pending','paid','failed','expired','refunded')"), CheckConstraint('coins_granted > 0 and amount_minor > 0 and refunded_minor >= 0 and refunded_minor <= amount_minor and reversed_coins >= 0 and reversed_coins <= coins_granted'),)


class CoinPaymentEvent(Base):
    __tablename__ = 'coin_payment_events'
    event_id: Mapped[str] = mapped_column(String(255), primary_key=True)
    purchase_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('coin_purchases.id'), nullable=False)
    refund_id: Mapped[str | None] = mapped_column(String(255), unique=True)
    created_at = created()


class CoinReward(Base):
    __tablename__ = 'coin_rewards'
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('coin_wallets.learner_id', ondelete='CASCADE'), primary_key=True)
    earned_threshold: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default='eligible')
    gift_name: Mapped[str | None] = mapped_column(String(160))
    voucher_code: Mapped[str | None] = mapped_column(Text)
    instructions: Mapped[str | None] = mapped_column(Text)
    issued_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey('users.id', ondelete='SET NULL'))
    issued_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at = created()
    __table_args__ = (CheckConstraint("status in ('eligible','issued')"), CheckConstraint('earned_threshold > 0 and earned_threshold % 10000 = 0'),)


class LevelRewardCursor(Base):
    """Last level reached when this feature first observes a learner, then advances atomically."""
    __tablename__ = 'level_reward_cursors'
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('coin_wallets.learner_id', ondelete='CASCADE'), primary_key=True)
    processed_level: Mapped[int] = mapped_column(Integer, nullable=False)
    updated_at = created()


class RewardVoucher(Base):
    """Voucher codes are globally unique and never return to available stock after assignment."""
    __tablename__ = 'reward_vouchers'
    id = uid()
    merchant_name: Mapped[str] = mapped_column(String(120), nullable=False)
    code: Mapped[str] = mapped_column(Text, nullable=False)
    code_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    expiry_days: Mapped[int] = mapped_column(Integer, nullable=False, default=10, server_default='10')
    status: Mapped[str] = mapped_column(String(16), nullable=False, default='available', server_default='available')
    assigned_learner_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey('learners.id', ondelete='SET NULL'))
    assigned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey('users.id', ondelete='SET NULL'))
    created_at = created()
    __table_args__ = (CheckConstraint("status in ('available','assigned','retired')", name='ck_reward_voucher_status'), CheckConstraint('expiry_days >= 1'))


class LevelReward(Base):
    __tablename__ = 'level_rewards'
    id = uid()
    learner_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey('learners.id', ondelete='SET NULL'), index=True)
    level: Mapped[int] = mapped_column(Integer, nullable=False)
    zone: Mapped[str] = mapped_column(String(20), nullable=False)
    outcome: Mapped[str] = mapped_column(String(12), nullable=False)
    voucher_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey('reward_vouchers.id', ondelete='SET NULL'), unique=True)
    xp_amount: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    merchant_name: Mapped[str | None] = mapped_column(String(120))
    voucher_code: Mapped[str | None] = mapped_column(Text)
    voucher_instructions: Mapped[str | None] = mapped_column(Text)
    assigned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revealed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reminder_sent_for: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rule_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default='1')
    created_at = created()
    __table_args__ = (UniqueConstraint('learner_id', 'level', name='uq_level_reward_learner_level'), CheckConstraint("outcome in ('voucher','xp')", name='ck_level_reward_outcome'), CheckConstraint('level >= 8 and xp_amount >= 0', name='ck_level_reward_values'), Index('ix_level_rewards_expiry', 'expires_at'))


class RewardNotification(Base):
    __tablename__ = 'reward_notifications'
    id = uid()
    learner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('learners.id', ondelete='CASCADE'), nullable=False, index=True)
    reward_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey('level_rewards.id', ondelete='SET NULL'))
    kind: Mapped[str] = mapped_column(String(24), nullable=False)
    deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at = created()
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (UniqueConstraint('reward_id', 'kind', 'deadline', name='uq_reward_notification_deadline'), CheckConstraint("kind in ('reward_granted','voucher_expiring','voucher_expiry_changed','voucher_replaced')", name='ck_reward_notification_kind'))


class RewardAudit(Base):
    __tablename__ = 'reward_audits'
    id = uid()
    admin_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey('users.id', ondelete='SET NULL'))
    voucher_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey('reward_vouchers.id', ondelete='SET NULL'))
    reward_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey('level_rewards.id', ondelete='SET NULL'))
    action: Mapped[str] = mapped_column(String(32), nullable=False)
    details: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
    created_at = created()


class RewardSetting(Base):
    __tablename__ = 'reward_settings'
    key: Mapped[str] = mapped_column(String(40), primary_key=True)
    value: Mapped[int] = mapped_column(Integer, nullable=False)
    updated_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey('users.id', ondelete='SET NULL'))
    updated_at = created()


class CurrencyReset(Base):
    __tablename__ = 'currency_resets'
    reset_key: Mapped[str] = mapped_column(String(80), primary_key=True)
    snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False)
    created_at = created()


def _retire_user_vouchers_before_delete(_mapper, connection, user):
    """Expire and permanently retire vouchers when an ORM account is deleted."""
    from app.models.learners import Learner

    learner_id = connection.scalar(select(Learner.id).where(Learner.user_id == user.id))
    if learner_id is None:
        return
    now = datetime.now(timezone.utc)
    rewards = connection.execute(select(LevelReward.id, LevelReward.voucher_id).where(
        LevelReward.learner_id == learner_id, LevelReward.outcome == 'voucher')).all()
    if not rewards:
        return
    reward_ids = [row.id for row in rewards]
    voucher_ids = [row.voucher_id for row in rewards if row.voucher_id is not None]
    connection.execute(update(LevelReward).where(LevelReward.id.in_(reward_ids)).values(expires_at=now))
    if voucher_ids:
        connection.execute(update(RewardVoucher).where(RewardVoucher.id.in_(voucher_ids)).values(status='retired'))
    for reward_id, voucher_id in rewards:
        connection.execute(RewardAudit.__table__.insert().values(
            id=uuid.uuid4(), admin_id=None, voucher_id=voucher_id, reward_id=reward_id,
            action='account_deleted', details={'learner_id': str(learner_id)}))


# User deletion currently happens outside the learner profile UI, but keep the
# voucher lifecycle safe for any backend path that deletes CloudpathUser rows.
from app.models.auth import CloudpathUser
event.listen(CloudpathUser, 'before_delete', _retire_user_vouchers_before_delete)
