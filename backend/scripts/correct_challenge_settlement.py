"""Preview or apply version 2 coin accounting for one explicitly selected completed challenge."""
import argparse
import json
from uuid import UUID
from app.database.session import SessionLocal
from app.services.coins import correct_settlement


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--challenge-id', required=True, type=UUID)
    parser.add_argument('--apply', action='store_true', help='Commit the correction; default is a rollback-only preview.')
    args = parser.parse_args()
    with SessionLocal() as db:
        result = correct_settlement(db, args.challenge_id)
        if args.apply: db.commit()
        else: db.rollback()
        print(json.dumps({'applied': args.apply, **result}))


if __name__ == '__main__':
    main()
