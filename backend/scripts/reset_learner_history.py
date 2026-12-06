"""Reset learner progress, quiz/challenge history, certificates, and XP.

Run from backend/ with the API stopped. The default is a dry run; use
--apply --confirm RESET-ALL-LEARNER-HISTORY to commit the reset.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import uuid

from sqlalchemy import delete, func, select

from app import models as m
from app.database.session import SessionLocal
from app.services import coins


CONFIRMATION = "RESET-ALL-LEARNER-HISTORY"


def count_rows(db, model) -> int:
    return int(db.scalar(select(func.count()).select_from(model)) or 0)


def snapshot_wallets(wallets) -> list[dict[str, object]]:
    return [
        {
            "learner_id": str(wallet.learner_id),
            "balance": wallet.balance,
            "reserved": wallet.reserved,
            "earned": wallet.earned,
            "claimable_xp": wallet.claimable_xp,
            "refund_debt": wallet.refund_debt,
            "bronze": wallet.bronze,
            "silver": wallet.silver,
            "gold": wallet.gold,
            "diamond": wallet.diamond,
        }
        for wallet in wallets
    ]


def snapshot_transactions(rows) -> list[dict[str, object]]:
    return [
        {
            "id": str(row.id),
            "learner_id": str(row.learner_id),
            "kind": row.kind,
            "balance_delta": row.balance_delta,
            "reserved_delta": row.reserved_delta,
            "earned_delta": row.earned_delta,
            "claimable_delta": row.claimable_delta,
            "currency_version": row.currency_version,
            "bronze_delta": row.bronze_delta,
            "silver_delta": row.silver_delta,
            "gold_delta": row.gold_delta,
            "diamond_delta": row.diamond_delta,
            "from_unit": row.from_unit,
            "to_unit": row.to_unit,
            "from_amount": row.from_amount,
            "to_amount": row.to_amount,
            "challenge_id": str(row.challenge_id) if row.challenge_id else None,
            "course_id": row.course_id,
            "idempotency_key": row.idempotency_key,
            "created_at": row.created_at.isoformat() if row.created_at else None,
        }
        for row in rows
    ]


def reset(db, *, apply: bool) -> dict[str, int]:
    learner_ids = db.scalars(select(m.Learner.id).order_by(m.Learner.id)).all()
    if not learner_ids:
        return {"learners": 0}

    counts = {"learners": len(learner_ids)}
    reset_key = f"learner-history-v1:{uuid.uuid4().hex}"
    wallets_by_id = coins.locked_wallets(db, learner_ids)
    wallets = [wallets_by_id[learner_id] for learner_id in learner_ids]
    transaction_rows = db.scalars(
        select(m.CoinTransaction)
        .where(m.CoinTransaction.learner_id.in_(learner_ids))
        .order_by(m.CoinTransaction.created_at, m.CoinTransaction.id)
    ).all()

    # Keep a private audit snapshot for the XP ledger that this reset removes.
    if apply:
        db.add(m.CurrencyReset(
            reset_key=reset_key,
            snapshot={
                "scope": "learner learning, quiz, challenge, certificate, and XP reset",
                "created_at": datetime.now(timezone.utc).isoformat(),
                "wallets": snapshot_wallets(wallets),
                "coin_transactions": snapshot_transactions(transaction_rows),
            },
        ))
        db.flush()

    # Delete attempt and certificate records before their enrollment parents.
    for name, model in (
        ("practice_test_answers", m.PracticeTestAttemptAnswer),
        ("practice_test_attempts", m.PracticeTestAttempt),
        ("course_final_exam_answers", m.CourseFinalExamAnswer),
        ("quiz_attempt_answers", m.QuizAttemptAnswer),
        ("quiz_attempts", m.QuizAttempt),
        ("learner_certificates", m.LearnerCertificate),
        ("course_final_exam_attempts", m.CourseFinalExamAttempt),
        ("learner_credentials", m.LearnerCredential),
        ("learner_mistakes", m.LearnerMistake),
        ("learner_topic_insights", m.LearnerTopicInsight),
        ("learning_activity", m.LearningActivity),
        ("learner_resumes", m.LearnerResume),
        ("learner_study_plans", m.LearnerStudyPlan),
        ("saved_topics", m.SavedTopic),
        ("topic_progress", m.TopicProgress),
        ("learner_paths", m.LearnerPath),
        ("learner_xp_grants", m.LearnerXPGrant),
        ("challenge_notifications", m.QuizChallengeNotification),
        ("challenge_coin_stakes", m.ChallengeCoinStake),
        ("quiz_challenges", m.QuizChallenge),
        ("challenge_selections", m.QuizChallengeSelection),
        ("challenge_presence", m.QuizChallengePresence),
        ("challenge_search_limits", m.QuizChallengeSearchLimit),
        ("coin_transactions", m.CoinTransaction),
    ):
        counts[name] = count_rows(db, model)
        if apply:
            db.execute(delete(model))

    # Reset XP to a fresh 100-point allowance. Preserve non-XP coin holdings,
    # issued reward vouchers, learner identity/settings, and paid billing data.
    counts["eligible_coin_rewards"] = int(db.scalar(
        select(func.count()).select_from(m.CoinReward).where(
            m.CoinReward.status == "eligible"
        )
    ) or 0)
    if apply:
        db.execute(delete(m.CoinReward).where(m.CoinReward.status == "eligible"))
        for wallet in wallets:
            wallet.balance = 0
            wallet.reserved = 0
            wallet.earned = 0
            wallet.claimable_xp = 0
            wallet.refund_debt = 0
            coins.entry(
                db,
                wallet,
                "fresh_start",
                f"{reset_key}:{wallet.learner_id}",
                balance=100,
                claimable=0,
            )
    counts["wallets_with_100_available_xp"] = sum(
        wallet.balance - wallet.reserved == 100 for wallet in wallets
    )
    return counts


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true", help="commit the reset")
    parser.add_argument("--confirm", default="", help=f"must equal {CONFIRMATION}")
    args = parser.parse_args()
    if args.apply and args.confirm != CONFIRMATION:
        parser.error(f"--apply requires --confirm {CONFIRMATION}")

    db = SessionLocal()
    try:
        counts = reset(db, apply=args.apply)
        if args.apply:
            db.commit()
        else:
            db.rollback()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
    print("Reset scope: learner progress, quiz/challenge history, certificates, XP")
    print("Preserved: accounts, course content, community, payment/AI billing, issued rewards, non-XP coin holdings")
    for name, count in counts.items():
        print(f"{name}: {count}")
    print("Applied." if args.apply else "Dry run only. No data was changed.")


if __name__ == "__main__":
    main()
