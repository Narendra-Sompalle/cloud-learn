"""Exercise the API routes against the configured local database.

Run migrations, import the frontend, and seed demo data first. The script uses
FastAPI's HTTP test client, so it does not bind a network port. Pass ``--with-ai``
to make one live Gemini request using a temporary, synthetic published source.
Disposable records are cleaned up after each run.
"""

from __future__ import annotations

import base64
import argparse
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import select

from app import models as m
from app.database.session import SessionLocal
from app.main import app

DEMO_LEARNER_ID = "00000000-0000-4000-8000-000000000001"
DEMO_PATH_ID = "aws-practitioner"
DEMO_TOPIC_ID = "cloud-basics"
PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/"
    "XioAAAAASUVORK5CYII="
)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--with-ai",
        action="store_true",
        help="call the configured Gemini model and test successful quiz generation",
    )
    args = parser.parse_args()
    checks = 0
    learner_id = None
    path_id = f"api-smoke-{uuid4().hex[:12]}"
    topic_id = f"api-smoke-topic-{uuid4().hex[:12]}"
    blog_id = live_blog_id = link_id = asset_id = ai_run_id = None
    client = TestClient(app)

    def call(method: str, route: str, expected: int = 200, **kwargs):
        nonlocal checks
        response = client.request(method, route, **kwargs)
        if response.status_code != expected:
            raise AssertionError(
                f"{method} {route}: expected {expected}, got {response.status_code}; "
                f"body={response.text[:1000]}"
            )
        checks += 1
        print(f"PASS {method:6} {route} -> {response.status_code}")
        return response

    def invalid_request(method: str, route: str, **kwargs):
        response = call(method, route, expected=422, **kwargs)
        body = response.json()
        if body.get("error", {}).get("code") != "validation_error":
            raise AssertionError(
                f"{method} {route}: expected typed validation_error response, got {body}"
            )
        return response

    def cleanup_temp_ai_rows() -> None:
        if not topic_id:
            return
        db = SessionLocal()
        try:
            runs = db.scalars(
                select(m.AIGenerationRun).where(m.AIGenerationRun.topic_id == topic_id)
            ).all()
            for run in runs:
                for quiz in list(run.quizzes):
                    db.delete(quiz)
            for run in runs:
                db.delete(run)
            db.commit()
        finally:
            db.close()

    try:
        call("GET", "/health/live")
        call("GET", "/health/ready")
        invalid_request("GET", "/api/v1/paths?limit=0")
        invalid_request("GET", "/api/v1/credential-directory?provider_id=aws&status=unknown")

        providers = call("GET", "/api/v1/providers").json()
        assert any(item["id"] == "aws" for item in providers)
        call("GET", "/api/v1/certification-journeys?provider_id=aws&limit=2")
        call("GET", "/api/v1/credential-directory?provider_id=azure&limit=5")
        call("GET", "/api/v1/credential-pathways?provider_id=aws")
        call("GET", "/api/v1/paths?provider_id=aws&limit=5")
        call("GET", f"/api/v1/paths/{DEMO_PATH_ID}")
        call("GET", f"/api/v1/topics/{DEMO_TOPIC_ID}")
        call("GET", f"/api/v1/paths/{DEMO_PATH_ID}/assets")

        learner = call(
            "POST",
            "/api/v1/learners",
            expected=201,
            json={"display_name": "Disposable API smoke learner"},
        ).json()
        learner_id = learner["id"]
        learner_base = f"/api/v1/learners/{learner_id}"
        call("GET", learner_base)
        call(
            "PUT",
            f"{learner_base}/active-path?path_id={DEMO_PATH_ID}",
        )
        call("GET", f"{learner_base}/progress")
        invalid_request(
            "PUT",
            f"{learner_base}/progress/{DEMO_PATH_ID}/cloud-compute",
            json={"status": "unknown"},
        )
        call(
            "PUT",
            f"{learner_base}/progress/{DEMO_PATH_ID}/cloud-compute",
            json={"status": "learning"},
        )
        call(
            "PUT",
            f"{learner_base}/progress/{DEMO_PATH_ID}/cloud-basics",
            json={"status": "mastered"},
        )
        call("GET", f"{learner_base}/progress?path_id={DEMO_PATH_ID}")
        call("GET", f"{learner_base}/saved-topics")
        call("PUT", f"{learner_base}/saved-topics/cloud-security")
        call("GET", f"{learner_base}/saved-topics")
        call("PUT", f"{learner_base}/saved-topics/cloud-security")
        call("GET", f"{learner_base}/activity?limit=10")
        call("GET", f"{learner_base}/insights")

        exams = call("GET", "/api/v1/exams?provider_id=aws").json()
        practice_exam = next(
            (exam for exam in exams if exam.get("question_bank_available")), None
        )
        if practice_exam is not None:
            exam_test = call(
                "POST",
                f"{learner_base}/practice-tests",
                expected=201,
                json={"mode": "exam", "exam_id": practice_exam["id"], "question_count": 1},
            ).json()
            if any(
                "correct" in option or "is_correct" in option
                for question in exam_test.get("questions", [])
                for option in question.get("options", [])
            ):
                raise AssertionError("Practice-test start exposed a correct-answer field")
            test_answers = [
                {
                    "question_id": question["id"],
                    "selected_option_id": question["options"][0]["id"],
                }
                for question in exam_test["questions"]
            ]
            submitted_exam = call(
                "POST",
                f"/api/v1/practice-tests/{exam_test['id']}/submit?learner_id={learner_id}",
                json={"answers": test_answers},
            ).json()
            if submitted_exam.get("status") != "completed":
                raise AssertionError(f"Practice test did not complete: {submitted_exam}")

        learning_test = call(
            "POST",
            f"{learner_base}/practice-tests",
            expected=201,
            json={
                "mode": "learning",
                "learning_path_id": DEMO_PATH_ID,
                "question_count": 1,
            },
        ).json()
        learning_answers = [
            {
                "question_id": question["id"],
                "selected_option_id": question["options"][0]["id"],
            }
            for question in learning_test["questions"]
        ]
        call(
            "POST",
            f"/api/v1/practice-tests/{learning_test['id']}/submit?learner_id={learner_id}",
            json={"answers": learning_answers},
        )

        quiz_list = call("GET", f"/api/v1/quizzes?topic_id={DEMO_TOPIC_ID}").json()
        if not quiz_list:
            raise AssertionError(f"No imported quiz found for {DEMO_TOPIC_ID}")
        quiz_id = quiz_list[0]["id"]
        quiz = call("GET", f"/api/v1/quizzes/{quiz_id}").json()
        answers = [
            {
                "question_id": question["id"],
                "option_id": question["options"][0]["id"],
            }
            for question in quiz["questions"]
        ]
        if not answers:
            raise AssertionError("The published sample quiz has no questions")
        call(
            "POST",
            f"/api/v1/quizzes/{quiz_id}/attempts?learner_id={learner_id}",
            expected=201,
            json={"path_id": DEMO_PATH_ID, "answers": answers},
        )
        call("GET", f"{learner_base}/quiz-attempts")

        ai_result = call(
            "POST",
            f"/api/v1/ai/quizzes?topic_id={DEMO_TOPIC_ID}",
            expected=422,
        ).json()
        if ai_result.get("status") != "insufficient_source":
            raise AssertionError(f"Expected insufficient_source, got {ai_result}")
        ai_run_id = ai_result["run_id"]
        call("GET", f"/api/v1/ai/runs/{ai_run_id}")

        path_payload = {
            "id": path_id,
            "provider_id": "aws",
            "slug": path_id,
            "name": "Disposable API smoke path",
            "level": "Demo",
            "description": "Synthetic record created and removed by the API smoke run.",
            "estimated_hours": 1,
            "is_published": True,
        }
        call("POST", "/api/v1/content/paths", expected=201, json=path_payload)
        topic_payload = {
            "id": topic_id,
            "slug": topic_id,
            "title": "Disposable API smoke topic",
            "duration_minutes": 5,
            "summary": "Synthetic smoke-test record.",
            "example": "Synthetic example.",
            "simple_explanation": "Synthetic explanation.",
            "simple_example": "Synthetic simple example.",
        }
        invalid_topic_payload = {**topic_payload, "duration_minutes": 0}
        invalid_request(
            "POST", "/api/v1/content/topics", json=invalid_topic_payload
        )
        call("POST", "/api/v1/content/topics", expected=201, json=topic_payload)
        call(
            "PUT",
            f"/api/v1/content/paths/{path_id}/topics",
            json={
                "topics": [{"topic_id": topic_id, "position": 0, "is_required": True}]
            },
        )
        path_payload["description"] = "Updated synthetic smoke-test description."
        call("PUT", f"/api/v1/content/paths/{path_id}", json=path_payload)
        call("GET", f"/api/v1/paths/{path_id}")
        topic_payload["summary"] = "Updated synthetic smoke-test summary."
        call("PUT", f"/api/v1/content/topics/{topic_id}", json=topic_payload)
        call("GET", f"/api/v1/topics/{topic_id}")

        if args.with_ai:
            # Synthetic and provider-neutral source for an optional live Gemini call.
            source = """# Synthetic inventory procedures

These notes define a small fictional inventory process for a quiz smoke check.
A package is an item prepared for delivery. A label is a printed mark attached
to a package. A delivery group is a set of packages scheduled for one destination.
Before a package leaves the building, an operator checks that its label matches
the delivery record. A package with a missing label is held until the record can
be checked. These fictional procedures are the complete source of truth for this
exercise and do not describe a real company or service."""
            ai_blog_payload = {
                "topic_id": topic_id,
                "title": "[Synthetic API smoke] Grounded generation source",
                "slug": f"{topic_id}-ai-source",
                "summary": "Temporary synthetic source used to exercise Gemini quiz generation.",
                "body": source,
                "content_format": "markdown",
                "status": "published",
            }
            live_blog_id = call(
                "POST", "/api/v1/content/blogs", expected=201, json=ai_blog_payload
            ).json()["id"]
            generated_response = client.post(
                f"/api/v1/ai/quizzes?topic_id={topic_id}"
            )
            checks += 1
            if generated_response.status_code != 201:
                db = SessionLocal()
                try:
                    failed_run = db.scalar(
                        select(m.AIGenerationRun)
                        .where(m.AIGenerationRun.topic_id == topic_id)
                        .order_by(m.AIGenerationRun.created_at.desc())
                    )
                    reason = failed_run.error_message if failed_run else "No generation run was recorded."
                finally:
                    db.close()
                raise AssertionError(
                    "Live Gemini generation failed: "
                    f"HTTP {generated_response.status_code}; {reason}"
                )
            print(f"PASS POST   /api/v1/ai/quizzes?topic_id={topic_id} -> 201 (live Gemini)")
            generated = generated_response.json()
            if generated.get("status") != "succeeded" or not generated.get("quiz_id"):
                raise AssertionError(f"Live Gemini generation did not succeed: {generated}")
            generated_quiz_id = generated["quiz_id"]
            run = call("GET", f"/api/v1/ai/runs/{generated['run_id']}").json()
            if run.get("status") != "succeeded" or not run.get("output"):
                raise AssertionError(f"Generated run has no successful output: {run}")
            if len(run["output"].get("questions", [])) != generated.get("questions_count"):
                raise AssertionError("Generation run output count does not match response")
            call(
                "PUT",
                f"/api/v1/content/quizzes/{generated_quiz_id}/status?status=reviewed",
            )
            call(
                "PUT",
                f"/api/v1/content/quizzes/{generated_quiz_id}/status?status=published",
            )
            generated_detail = call(
                "GET", f"/api/v1/quizzes/{generated_quiz_id}"
            ).json()
            if len(generated_detail.get("questions", [])) != generated["questions_count"]:
                raise AssertionError("Published generated quiz did not return all questions")

        blog_payload = {
            "topic_id": topic_id,
            "title": "[Synthetic API smoke] Draft",
            "slug": f"{topic_id}-blog",
            "summary": "Synthetic draft for CRUD route checks.",
            "body": "Synthetic smoke-test content only; no product facts.",
            "content_format": "markdown",
            "status": "draft",
        }
        blog_id = call(
            "POST", "/api/v1/content/blogs", expected=201, json=blog_payload
        ).json()["id"]
        call("GET", f"/api/v1/content/blogs?status=draft&topic_id={topic_id}")
        call("GET", f"/api/v1/content/blogs/{blog_id}")
        blog_payload["summary"] = "Updated synthetic draft summary."
        call("PUT", f"/api/v1/content/blogs/{blog_id}", json=blog_payload)

        link_payload = {
            "topic_id": topic_id,
            "provider_id": "aws",
            "title": "Synthetic API smoke link",
            "topic_label": "Smoke test",
            "url": "https://example.invalid/smoke-test",
            "is_sample": True,
            "position": 0,
        }
        link_id = call(
            "POST",
            "/api/v1/content/documentation-links",
            expected=201,
            json=link_payload,
        ).json()["id"]
        call("GET", f"/api/v1/topics/{topic_id}")
        link_payload["title"] = "Updated synthetic smoke link"
        call("PUT", f"/api/v1/content/documentation-links/{link_id}", json=link_payload)

        uploaded = call(
            "POST",
            f"/api/v1/content/paths/{path_id}/assets?asset_type=other&alt_text=Smoke%20test",
            expected=201,
            files={"file": ("smoke.png", PNG, "image/png")},
        ).json()
        asset_id = uploaded["id"]
        call("GET", f"/api/v1/paths/{path_id}/assets")
        call(
            "PATCH",
            f"/api/v1/content/assets/{asset_id}?alt_text=Updated%20smoke%20asset&is_primary=true",
        )

        # Exercise the review transition on a published imported quiz, then restore
        # its published state so this test does not leave catalog data archived.
        call("PUT", f"/api/v1/content/quizzes/{quiz_id}/status?status=reviewed")
        call("PUT", f"/api/v1/content/quizzes/{quiz_id}/status?status=archived")
        call("PUT", f"/api/v1/content/quizzes/{quiz_id}/status?status=published")

        # Generation records reference the source version and topic, so remove them
        # before deleting the temporary published source or topic.
        cleanup_temp_ai_rows()
        call("DELETE", f"/api/v1/content/assets/{asset_id}", expected=204)
        asset_id = None
        call("DELETE", f"/api/v1/content/documentation-links/{link_id}", expected=204)
        link_id = None
        if live_blog_id:
            call("DELETE", f"/api/v1/content/blogs/{live_blog_id}", expected=204)
            live_blog_id = None
        call("DELETE", f"/api/v1/content/blogs/{blog_id}", expected=204)
        blog_id = None
        call("DELETE", f"/api/v1/content/paths/{path_id}", expected=204)
        path_id = None
        call("DELETE", f"/api/v1/content/topics/{topic_id}", expected=204)
        topic_id = None

        print(f"API smoke run passed: {checks} HTTP checks.")
    finally:
        # Ensure the demo database is left without disposable smoke-test records.
        cleanup_temp_ai_rows()
        for route, identifier in (
            ("/api/v1/content/assets/", asset_id),
            ("/api/v1/content/documentation-links/", link_id),
            ("/api/v1/content/blogs/", live_blog_id),
            ("/api/v1/content/blogs/", blog_id),
        ):
            if identifier:
                try:
                    client.delete(route + str(identifier))
                except Exception:
                    pass
        if path_id:
            try:
                client.delete(f"/api/v1/content/paths/{path_id}")
            except Exception:
                pass
        if topic_id:
            try:
                client.delete(f"/api/v1/content/topics/{topic_id}")
            except Exception:
                pass
        db = SessionLocal()
        try:
            if learner_id:
                learner_row = db.get(m.Learner, learner_id)
                if learner_row:
                    db.delete(learner_row)
            if ai_run_id:
                run = db.get(m.AIGenerationRun, ai_run_id)
                if run:
                    db.delete(run)
            db.commit()
        finally:
            db.close()
        client.close()


if __name__ == "__main__":
    main()
