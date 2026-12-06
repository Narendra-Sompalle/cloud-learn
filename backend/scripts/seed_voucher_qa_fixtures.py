"""Seed local-only learner accounts and fake level vouchers for QA.

Run from ``backend`` with the project's virtualenv. The script refuses to write
unless DATABASE_URL points to localhost, and its reserved test emails/codes make
the created rows easy to identify. It prints passwords only for accounts it
creates; plaintext passwords are never stored in the repository or database.
"""
from __future__ import annotations

import secrets
import sys
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

from sqlalchemy import select

from app import models as m
from app.core.config import settings
from app.database.session import SessionLocal
from app.schemas.auth import TERMS_VERSION
from app.services.auth import hash_password
from app.services import coins, level_rewards


EMAIL_DOMAIN = "voucher-qa.example.test"
MERCHANTS = [
    "Zomato · TEST ONLY", "Swiggy · TEST ONLY", "Amazon · TEST ONLY",
    "BookMyShow · TEST ONLY", "Uber · TEST ONLY", "Myntra · TEST ONLY",
    "Flipkart · TEST ONLY", "Starbucks · TEST ONLY", "Spotify · TEST ONLY",
    "PVR INOX · TEST ONLY",
]
EXPIRY_DAYS = 30
TARGET_ZONES = [
    ("Bronze", 3_500),
    ("Silver", 7_000),
    ("Gold", 10_000),
    ("Platinum", 14_500),
    ("Diamond", 24_500),
]


def ensure_local_database() -> None:
    parsed = urlsplit(settings.database_url)
    if parsed.hostname not in {"localhost", "127.0.0.1", "::1"}:
        raise SystemExit("Refusing to seed: this script only writes to a local database.")


def main() -> None:
    ensure_local_database()
    rng = secrets.SystemRandom()
    assignments = [zone for zone in TARGET_ZONES for _ in range(2)]
    rng.shuffle(assignments)
    created_accounts: list[tuple[str, str, str, int]] = []
    users_created = 0
    vouchers_created = 0

    with SessionLocal() as db:
        try:
            # Fail before changing anything if reward tables have not been migrated.
            db.scalar(select(m.RewardVoucher.id).limit(1))
            db.scalar(select(m.LevelRewardCursor.learner_id).limit(1))

            admin_id = db.scalar(select(m.CloudpathUser.id).where(
                m.CloudpathUser.is_admin.is_(True)
            ).order_by(m.CloudpathUser.created_at).limit(1))

            for index, (zone, target_xp) in enumerate(assignments, start=1):
                email = f"voucher.qa{index:02d}@{EMAIL_DOMAIN}"
                existing = db.scalar(select(m.CloudpathUser).where(
                    m.CloudpathUser.email == email
                ))
                if existing:
                    continue

                password = secrets.token_urlsafe(18)
                user = m.CloudpathUser(
                    email=email,
                    password_hash=hash_password(password),
                    terms_version=TERMS_VERSION,
                    terms_accepted_at=datetime.now(timezone.utc),
                )
                db.add(user)
                db.flush()
                learner = m.Learner(
                    user_id=user.id,
                    display_name=f"Voucher QA {index:02d} · Next {zone}",
                    is_demo=False,
                )
                db.add(learner)
                db.flush()

                wallet = coins.ensure_wallet(db, learner.id)
                starting_xp = target_xp - 100
                coins.entry(
                    db,
                    wallet,
                    "qa_fixture",
                    f"voucher-qa-seed:{learner.id}",
                    earned=starting_xp,
                    claimable=0,
                    process_levels=False,
                    occurred_at=datetime.now(timezone.utc) - timedelta(days=30),
                )
                db.add(m.LevelRewardCursor(
                    learner_id=learner.id,
                    processed_level=level_rewards.level_number(starting_xp),
                ))
                created_accounts.append((email, password, zone, starting_xp))
                users_created += 1

            for index, merchant in enumerate(MERCHANTS, start=1):
                code = f"DEMO-{merchant.split(' ·', 1)[0].upper().replace(' ', '-')}-NOT-REDEEMABLE-{index:03d}"
                fingerprint = level_rewards.code_fingerprint(code)
                voucher = db.scalar(select(m.RewardVoucher).where(
                    m.RewardVoucher.code_fingerprint == fingerprint
                ))
                if voucher:
                    continue
                # Upgrade the original seed batch in place only while it is
                # still available. Assigned voucher snapshots are immutable.
                old_code = f"TEST-ONLY-NOT-REDEEMABLE-{index:03d}"
                voucher = db.scalar(select(m.RewardVoucher).where(
                    m.RewardVoucher.code_fingerprint == level_rewards.code_fingerprint(old_code)
                ))
                if voucher and voucher.status == "available":
                    voucher.merchant_name = merchant
                    voucher.code = code
                    voucher.code_fingerprint = fingerprint
                    db.flush()
                    action = "voucher_updated"
                else:
                    voucher = m.RewardVoucher(
                        merchant_name=merchant,
                        code=code,
                        code_fingerprint=fingerprint,
                        expiry_days=EXPIRY_DAYS,
                        status="available",
                        created_by=admin_id,
                    )
                    db.add(voucher)
                    db.flush()
                    action = "voucher_added"
                db.add(m.RewardAudit(
                    admin_id=admin_id,
                    voucher_id=voucher.id,
                    action=action,
                    details={"merchant_name": merchant, "expiry_days": EXPIRY_DAYS, "qa_fixture": True},
                ))
                vouchers_created += 1

            db.commit()
        except Exception:
            db.rollback()
            raise

    print(f"Created {users_created} test users and {vouchers_created} fake vouchers.")
    if created_accounts:
        print("\nNew account credentials (passwords are shown only this time):")
        for email, password, zone, xp in created_accounts:
            print(f"{email}\t{password}\t{xp} XP (100 XP to {zone})")
    else:
        print("No new users were created; existing account passwords cannot be recovered.")
    print("Created or refreshed 10 merchant-themed vouchers (Zomato, Swiggy, Amazon, BookMyShow, Uber, Myntra, Flipkart, Starbucks, Spotify, PVR INOX).")
    print("These fake codes are for local QA only and have no real-world value.")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"Seeding failed: {exc.__class__.__name__}: {exc}", file=sys.stderr)
        raise
