"""Add indexes for learner activity feed and dashboard queries."""

from alembic import op

revision = "0004_learner_activity_indexes"
down_revision = "0003_practice_test_tables"
branch_labels = None
depends_on = None


def upgrade():
    # PostgreSQL requires the table owner (or a member of its owning role) to
    # create indexes. Some deployments use an application role for Alembic,
    # which can run the API but does not own the pre-existing activity table.
    # Let that deployment advance; an owner can create these optional indexes
    # later without blocking the API migration.
    op.execute(
        """
        DO $$
        DECLARE activity_owner oid;
        BEGIN
            SELECT relowner INTO activity_owner
            FROM pg_class
            WHERE oid = to_regclass('learning_activity');

            IF activity_owner IS NULL THEN
                RAISE EXCEPTION 'learning_activity table was not found';
            ELSIF pg_has_role(current_user, activity_owner, 'MEMBER') THEN
                CREATE INDEX IF NOT EXISTS ix_learning_activity_learner_occurred
                    ON learning_activity (learner_id, occurred_at);
                CREATE INDEX IF NOT EXISTS ix_learning_activity_learner_path_topic_occurred
                    ON learning_activity (learner_id, path_id, topic_id, occurred_at);
            ELSE
                RAISE NOTICE 'Skipping learner activity indexes: current role % does not own learning_activity', current_user;
            END IF;
        END $$;
        """
    )


def downgrade():
    op.execute(
        """
        DO $$
        DECLARE activity_owner oid;
        BEGIN
            SELECT relowner INTO activity_owner
            FROM pg_class
            WHERE oid = to_regclass('learning_activity');

            IF activity_owner IS NOT NULL
               AND pg_has_role(current_user, activity_owner, 'MEMBER') THEN
                DROP INDEX IF EXISTS ix_learning_activity_learner_path_topic_occurred;
                DROP INDEX IF EXISTS ix_learning_activity_learner_occurred;
            END IF;
        END $$;
        """
    )
