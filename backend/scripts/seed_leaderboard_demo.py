"""Explicit, idempotent AZ-900 display fixtures. No login accounts or real matches."""
import argparse
import secrets
from uuid import NAMESPACE_URL, uuid5
from sqlalchemy import select, func
from app import models as m
from app.database.session import SessionLocal
from app.services import coins


def seed(db, course_id):
    path = db.get(m.CertificationPath, course_id)
    if path is None or not path.is_published:
        raise ValueError('Choose an existing published AZ-900 course')
    created, existing = 0, 0
    for index in range(1, 11):
        key = uuid5(NAMESPACE_URL, f'cloudpath:leaderboard-demo:{course_id}:{index}')
        person = db.get(m.Learner, key)
        if person is not None:
            if not person.is_demo: raise ValueError('Demo identifier collision; real learner was not modified')
            existing += 1
            continue
        person = m.Learner(id=key, display_name=f'Demo learner {index:02}', is_demo=True, user_id=None)
        db.add(person); db.flush()
        db.add(m.LearnerPath(learner_id=key, path_id=course_id, status='in_progress', is_active=False))
        wallet = coins.ensure_wallet(db, key)
        score = (secrets.randbelow(180) + 20) * 10
        coins.entry(db, wallet, 'demo_fixture', f'demo:{key}', balance=score, earned=score, course_id=course_id)
        created += 1
    db.commit()
    return {'created': created, 'existing': existing, 'course_id': course_id}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--course-id')
    args = parser.parse_args()
    with SessionLocal() as db:
        course_id = args.course_id
        if not course_id:
            paths = db.scalars(select(m.CertificationPath).where(m.CertificationPath.is_published.is_(True),
                func.lower(m.CertificationPath.name) == 'azure fundamentals')).all()
            if len(paths) != 1: raise ValueError('Specify --course-id for the published AZ-900 course')
            course_id = paths[0].id
        print(seed(db, course_id))


if __name__ == '__main__': main()
