-- Original final exam and answer tables for revision 0005.

CREATE TABLE path_final_exam_banks (
	id UUID NOT NULL,
	path_id TEXT NOT NULL,
	question_set_id UUID NOT NULL,
	version INTEGER NOT NULL,
	status VARCHAR(20) DEFAULT 'draft' NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	published_at TIMESTAMP WITH TIME ZONE,
	PRIMARY KEY (id),
	CONSTRAINT uq_path_final_exam_bank_version UNIQUE (path_id, version),
	CONSTRAINT uq_path_final_exam_bank_set UNIQUE (path_id, question_set_id),
	CONSTRAINT uq_path_final_exam_bank_identity UNIQUE (id, path_id, question_set_id),
	CONSTRAINT ck_path_final_exam_bank_version_positive CHECK (version > 0),
	CONSTRAINT ck_path_final_exam_bank_status CHECK (status in ('draft','reviewed','published','archived')),
	FOREIGN KEY(path_id) REFERENCES certification_paths (id) ON DELETE RESTRICT,
	FOREIGN KEY(question_set_id) REFERENCES exam_question_sets (id) ON DELETE RESTRICT
);

CREATE TABLE course_final_exam_attempts (
	id UUID NOT NULL,
	learner_id UUID NOT NULL,
	path_id TEXT NOT NULL,
	bank_id UUID NOT NULL,
	question_set_id UUID NOT NULL,
	score INTEGER,
	total_questions INTEGER NOT NULL,
	pass_threshold INTEGER NOT NULL,
	passed BOOLEAN,
	status VARCHAR(20) DEFAULT 'in_progress' NOT NULL,
	started_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	completed_at TIMESTAMP WITH TIME ZONE,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT fk_course_final_attempt_enrollment FOREIGN KEY(learner_id, path_id) REFERENCES learner_paths (learner_id, path_id) ON DELETE RESTRICT,
	CONSTRAINT fk_course_final_attempt_bank FOREIGN KEY(bank_id, path_id, question_set_id) REFERENCES path_final_exam_banks (id, path_id, question_set_id) ON DELETE RESTRICT,
	CONSTRAINT fk_course_final_attempt_question_set FOREIGN KEY(question_set_id) REFERENCES exam_question_sets (id) ON DELETE RESTRICT,
	CONSTRAINT uq_course_final_attempt_id_set UNIQUE (id, question_set_id),
	CONSTRAINT ck_course_final_total_positive CHECK (total_questions > 0),
	CONSTRAINT ck_course_final_pass_threshold CHECK (pass_threshold between 1 and 100),
	CONSTRAINT ck_course_final_score_range CHECK (score is null or (score >= 0 and score <= total_questions)),
	CONSTRAINT ck_course_final_pass_only_completed CHECK (passed is null or status = 'completed'),
	CONSTRAINT ck_course_final_status CHECK (status in ('in_progress','completed','abandoned')),
	CONSTRAINT ck_course_final_completion_time CHECK (completed_at is null or completed_at >= started_at),
	FOREIGN KEY(learner_id) REFERENCES learners (id) ON DELETE CASCADE
);

CREATE TABLE course_final_exam_answers (
	id UUID NOT NULL,
	attempt_id UUID NOT NULL,
	question_set_id UUID NOT NULL,
	question_id UUID NOT NULL,
	selected_option_id UUID,
	is_correct BOOLEAN,
	answer_snapshot JSONB DEFAULT '{}'::jsonb NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	CONSTRAINT fk_course_final_answer_attempt_set FOREIGN KEY(attempt_id, question_set_id) REFERENCES course_final_exam_attempts (id, question_set_id) ON DELETE CASCADE,
	CONSTRAINT fk_course_final_answer_question_set FOREIGN KEY(question_id, question_set_id) REFERENCES exam_questions (id, question_set_id) ON DELETE RESTRICT,
	CONSTRAINT fk_course_final_answer_selected_option FOREIGN KEY(selected_option_id, question_id) REFERENCES exam_question_options (id, question_id) ON DELETE RESTRICT,
	CONSTRAINT uq_course_final_answer_question UNIQUE (attempt_id, question_id),
	CONSTRAINT ck_course_final_answer_selection CHECK ((selected_option_id is null and is_correct is null) or (selected_option_id is not null and is_correct is not null)),
	CONSTRAINT ck_course_final_answer_snapshot_object CHECK (jsonb_typeof(answer_snapshot) = 'object')
);

CREATE INDEX ix_path_final_exam_banks_path_status ON path_final_exam_banks (path_id, status);

CREATE INDEX ix_course_final_attempts_learner_started ON course_final_exam_attempts (learner_id, started_at);

CREATE INDEX ix_course_final_attempts_path_status ON course_final_exam_attempts (path_id, status);

CREATE INDEX ix_course_final_answers_question ON course_final_exam_answers (question_id);
