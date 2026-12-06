"""Apply mutual-request approval to existing pending/accepted pairs."""
import argparse
from app.database.session import SessionLocal
from app.services.learner_follows import approve_existing_reciprocal_requests


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true', help='Approve eligible existing crossed requests')
    args = parser.parse_args()
    if not args.apply:
        parser.exit(message='Use --apply to normalize existing pending requests with an accepted reverse follow.\n')
    with SessionLocal() as db:
        print(f'Approved reciprocal requests: {approve_existing_reciprocal_requests(db)}')


if __name__ == '__main__':
    main()
