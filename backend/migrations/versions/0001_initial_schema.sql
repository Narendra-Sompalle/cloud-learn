-- Initial PostgreSQL schema. Changes after revision 0001 belong in later migrations.

CREATE TABLE ai_agents (
	id UUID NOT NULL,
	name TEXT NOT NULL,
	purpose TEXT NOT NULL,
	provider TEXT NOT NULL,
	model_id TEXT NOT NULL,
	instructions TEXT NOT NULL,
	config_json JSONB NOT NULL,
	is_active BOOLEAN NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id)
);

CREATE TABLE learners (
	id UUID NOT NULL,
	display_name TEXT,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id)
);

CREATE TABLE providers (
	id TEXT NOT NULL,
	slug VARCHAR(120) NOT NULL,
	name TEXT NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (slug),
	UNIQUE (name)
);

CREATE TABLE topics (
	id TEXT NOT NULL,
	slug VARCHAR(160) NOT NULL,
	title TEXT NOT NULL,
	duration_minutes INTEGER NOT NULL,
	summary TEXT NOT NULL,
	example TEXT NOT NULL,
	simple_explanation TEXT NOT NULL,
	simple_example TEXT NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (slug)
);

CREATE TABLE blog_posts (
	id UUID NOT NULL,
	topic_id TEXT NOT NULL,
	title TEXT NOT NULL,
	slug VARCHAR(200) NOT NULL,
	summary TEXT NOT NULL,
	body TEXT NOT NULL,
	content_format TEXT NOT NULL,
	version INTEGER NOT NULL,
	status VARCHAR(20) NOT NULL,
	author_type VARCHAR(20) NOT NULL,
	published_at TIMESTAMP WITH TIME ZONE,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (slug),
	FOREIGN KEY(topic_id) REFERENCES topics (id) ON DELETE CASCADE,
	CHECK (author_type in ('human','ai')),
	CHECK (status in ('draft','published','archived'))
);

CREATE TABLE certification_journeys (
	id TEXT NOT NULL,
	provider_id TEXT NOT NULL,
	role TEXT NOT NULL,
	title TEXT NOT NULL,
	summary TEXT NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(provider_id) REFERENCES providers (id) ON DELETE RESTRICT
);

CREATE TABLE certification_paths (
	id TEXT NOT NULL,
	provider_id TEXT NOT NULL,
	slug VARCHAR(160) NOT NULL,
	name TEXT NOT NULL,
	level TEXT NOT NULL,
	description TEXT NOT NULL,
	estimated_hours INTEGER NOT NULL,
	is_published BOOLEAN NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (slug),
	FOREIGN KEY(provider_id) REFERENCES providers (id) ON DELETE RESTRICT
);

CREATE TABLE credential_categories (
	id UUID NOT NULL,
	provider_id TEXT NOT NULL,
	area TEXT NOT NULL,
	level TEXT NOT NULL,
	position INTEGER NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (provider_id, area, level),
	FOREIGN KEY(provider_id) REFERENCES providers (id) ON DELETE RESTRICT
);

CREATE TABLE credential_pathways (
	id UUID NOT NULL,
	provider_id TEXT NOT NULL,
	title TEXT NOT NULL,
	position INTEGER NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(provider_id) REFERENCES providers (id) ON DELETE RESTRICT
);

CREATE TABLE documentation_links (
	id UUID NOT NULL,
	topic_id TEXT NOT NULL,
	provider_id TEXT NOT NULL,
	title TEXT NOT NULL,
	topic_label TEXT NOT NULL,
	url TEXT NOT NULL,
	is_sample BOOLEAN NOT NULL,
	position INTEGER NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(topic_id) REFERENCES topics (id) ON DELETE CASCADE,
	FOREIGN KEY(provider_id) REFERENCES providers (id) ON DELETE RESTRICT
);

CREATE TABLE learner_topic_insights (
	id UUID NOT NULL,
	learner_id UUID NOT NULL,
	topic_id TEXT NOT NULL,
	concept TEXT NOT NULL,
	incorrect_count INTEGER NOT NULL,
	total_count INTEGER NOT NULL,
	mastery_score NUMERIC(5, 2) NOT NULL,
	last_assessed_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (learner_id, topic_id, concept),
	FOREIGN KEY(topic_id) REFERENCES topics (id) ON DELETE CASCADE,
	FOREIGN KEY(learner_id) REFERENCES learners (id) ON DELETE CASCADE
);

CREATE TABLE saved_topics (
	learner_id UUID NOT NULL,
	topic_id TEXT NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (learner_id, topic_id),
	FOREIGN KEY(learner_id) REFERENCES learners (id) ON DELETE CASCADE,
	FOREIGN KEY(topic_id) REFERENCES topics (id) ON DELETE CASCADE
);

CREATE TABLE topic_terms (
	id UUID NOT NULL,
	topic_id TEXT NOT NULL,
	term TEXT NOT NULL,
	position INTEGER NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(topic_id) REFERENCES topics (id) ON DELETE CASCADE
);

CREATE TABLE blog_post_versions (
	id UUID NOT NULL,
	blog_post_id UUID NOT NULL,
	version INTEGER NOT NULL,
	body TEXT NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(blog_post_id) REFERENCES blog_posts (id) ON DELETE CASCADE,
	UNIQUE (blog_post_id, version)
);

CREATE TABLE certification_assets (
	id UUID NOT NULL,
	certification_path_id TEXT NOT NULL,
	asset_type VARCHAR(20) NOT NULL,
	storage_provider VARCHAR(40) NOT NULL,
	storage_key TEXT NOT NULL,
	public_url TEXT,
	mime_type TEXT NOT NULL,
	alt_text TEXT NOT NULL,
	is_primary BOOLEAN NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(certification_path_id) REFERENCES certification_paths (id) ON DELETE CASCADE
);

CREATE TABLE certification_journey_steps (
	id UUID NOT NULL,
	journey_id TEXT NOT NULL,
	position INTEGER NOT NULL,
	name TEXT NOT NULL,
	exam TEXT NOT NULL,
	note TEXT NOT NULL,
	url TEXT NOT NULL,
	is_optional BOOLEAN NOT NULL,
	is_required BOOLEAN NOT NULL,
	PRIMARY KEY (id),
	UNIQUE (journey_id, position),
	FOREIGN KEY(journey_id) REFERENCES certification_journeys (id) ON DELETE CASCADE
);

CREATE TABLE credential_pathway_steps (
	id UUID NOT NULL,
	pathway_id UUID NOT NULL,
	position INTEGER NOT NULL,
	label TEXT NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(pathway_id) REFERENCES credential_pathways (id) ON DELETE CASCADE,
	UNIQUE (pathway_id, position)
);

CREATE TABLE credentials (
	id UUID NOT NULL,
	category_id UUID NOT NULL,
	code TEXT,
	name TEXT NOT NULL,
	url TEXT NOT NULL,
	note TEXT,
	kind TEXT,
	status VARCHAR(30) NOT NULL,
	status_note TEXT,
	position INTEGER NOT NULL,
	PRIMARY KEY (id),
	CHECK (status in ('check_availability','current','retiring','retired')),
	FOREIGN KEY(category_id) REFERENCES credential_categories (id) ON DELETE CASCADE
);

CREATE TABLE learner_paths (
	learner_id UUID NOT NULL,
	path_id TEXT NOT NULL,
	is_active BOOLEAN NOT NULL,
	started_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	completed_at TIMESTAMP WITH TIME ZONE,
	PRIMARY KEY (learner_id, path_id),
	FOREIGN KEY(learner_id) REFERENCES learners (id) ON DELETE CASCADE,
	FOREIGN KEY(path_id) REFERENCES certification_paths (id) ON DELETE RESTRICT
);

CREATE TABLE learning_activity (
	id UUID NOT NULL,
	learner_id UUID NOT NULL,
	path_id TEXT,
	topic_id TEXT,
	event_type TEXT NOT NULL,
	label TEXT NOT NULL,
	occurred_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(path_id) REFERENCES certification_paths (id) ON DELETE SET NULL,
	FOREIGN KEY(learner_id) REFERENCES learners (id) ON DELETE CASCADE,
	FOREIGN KEY(topic_id) REFERENCES topics (id) ON DELETE SET NULL
);

CREATE TABLE path_topics (
	path_id TEXT NOT NULL,
	topic_id TEXT NOT NULL,
	position INTEGER NOT NULL,
	is_required BOOLEAN NOT NULL,
	PRIMARY KEY (path_id, topic_id),
	FOREIGN KEY(path_id) REFERENCES certification_paths (id) ON DELETE CASCADE,
	FOREIGN KEY(topic_id) REFERENCES topics (id) ON DELETE RESTRICT,
	CHECK (position >= 0),
	UNIQUE (path_id, position)
);

CREATE TABLE ai_generation_runs (
	id UUID NOT NULL,
	agent_id UUID,
	topic_id TEXT NOT NULL,
	blog_post_version_id UUID,
	provider TEXT NOT NULL,
	model_id TEXT NOT NULL,
	run_type TEXT NOT NULL,
	input_snapshot JSONB NOT NULL,
	output_snapshot JSONB,
	status VARCHAR(30) NOT NULL,
	error_message TEXT,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	finished_at TIMESTAMP WITH TIME ZONE,
	PRIMARY KEY (id),
	CHECK (status in ('queued','running','succeeded','failed','insufficient_source')),
	FOREIGN KEY(blog_post_version_id) REFERENCES blog_post_versions (id) ON DELETE RESTRICT,
	FOREIGN KEY(topic_id) REFERENCES topics (id) ON DELETE RESTRICT,
	FOREIGN KEY(agent_id) REFERENCES ai_agents (id) ON DELETE SET NULL
);

CREATE TABLE topic_progress (
	learner_id UUID NOT NULL,
	path_id TEXT NOT NULL,
	topic_id TEXT NOT NULL,
	status VARCHAR(20) NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (learner_id, path_id, topic_id),
	FOREIGN KEY(topic_id) REFERENCES topics (id) ON DELETE CASCADE,
	FOREIGN KEY(learner_id, path_id) REFERENCES learner_paths (learner_id, path_id) ON DELETE CASCADE,
	CHECK (status in ('not_started','learning','needs_review','mastered'))
);

CREATE TABLE quizzes (
	id UUID NOT NULL,
	topic_id TEXT NOT NULL,
	generation_run_id UUID,
	title TEXT NOT NULL,
	status VARCHAR(20) NOT NULL,
	version INTEGER NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	published_at TIMESTAMP WITH TIME ZONE,
	PRIMARY KEY (id),
	FOREIGN KEY(topic_id) REFERENCES topics (id) ON DELETE RESTRICT,
	FOREIGN KEY(generation_run_id) REFERENCES ai_generation_runs (id) ON DELETE SET NULL,
	CHECK (status in ('draft','reviewed','published','archived'))
);

CREATE TABLE questions (
	id UUID NOT NULL,
	quiz_id UUID NOT NULL,
	topic_id TEXT NOT NULL,
	generation_run_id UUID,
	kind VARCHAR(30) NOT NULL,
	prompt TEXT NOT NULL,
	explanation TEXT NOT NULL,
	concept TEXT NOT NULL,
	difficulty TEXT,
	source_excerpt TEXT,
	status TEXT NOT NULL,
	position INTEGER NOT NULL,
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(topic_id) REFERENCES topics (id) ON DELETE RESTRICT,
	FOREIGN KEY(generation_run_id) REFERENCES ai_generation_runs (id) ON DELETE SET NULL,
	FOREIGN KEY(quiz_id) REFERENCES quizzes (id) ON DELETE CASCADE
);

CREATE TABLE quiz_attempts (
	id UUID NOT NULL,
	learner_id UUID NOT NULL,
	quiz_id UUID NOT NULL,
	topic_id TEXT NOT NULL,
	score INTEGER NOT NULL,
	total_questions INTEGER NOT NULL,
	passed BOOLEAN NOT NULL,
	attempted_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(topic_id) REFERENCES topics (id) ON DELETE RESTRICT,
	CHECK (score >= 0 and total_questions > 0 and score <= total_questions),
	FOREIGN KEY(quiz_id) REFERENCES quizzes (id) ON DELETE RESTRICT,
	FOREIGN KEY(learner_id) REFERENCES learners (id) ON DELETE CASCADE
);

CREATE TABLE question_options (
	id UUID NOT NULL,
	question_id UUID NOT NULL,
	option_text TEXT NOT NULL,
	position INTEGER NOT NULL,
	is_correct BOOLEAN NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(question_id) REFERENCES questions (id) ON DELETE CASCADE
);

CREATE TABLE quiz_attempt_answers (
	id UUID NOT NULL,
	attempt_id UUID NOT NULL,
	question_id UUID NOT NULL,
	selected_option_id UUID,
	is_correct BOOLEAN NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(question_id) REFERENCES questions (id) ON DELETE RESTRICT,
	FOREIGN KEY(attempt_id) REFERENCES quiz_attempts (id) ON DELETE CASCADE,
	FOREIGN KEY(selected_option_id) REFERENCES question_options (id) ON DELETE SET NULL
);

CREATE INDEX ix_blog_posts_topic_id ON blog_posts (topic_id);

CREATE INDEX ix_certification_journeys_provider_id ON certification_journeys (provider_id);

CREATE INDEX ix_certification_journeys_role ON certification_journeys (role);

CREATE INDEX ix_certification_paths_provider_id ON certification_paths (provider_id);

CREATE INDEX ix_credential_categories_provider_id ON credential_categories (provider_id);

CREATE INDEX ix_credential_pathways_provider_id ON credential_pathways (provider_id);

CREATE INDEX ix_documentation_links_topic_id ON documentation_links (topic_id);

CREATE INDEX ix_learner_topic_insights_learner_id ON learner_topic_insights (learner_id);

CREATE INDEX ix_topic_terms_topic_id ON topic_terms (topic_id);

CREATE INDEX ix_blog_post_versions_blog_post_id ON blog_post_versions (blog_post_id);

CREATE INDEX ix_certification_assets_certification_path_id ON certification_assets (certification_path_id);

CREATE INDEX ix_certification_journey_steps_journey_id ON certification_journey_steps (journey_id);

CREATE INDEX ix_credential_pathway_steps_pathway_id ON credential_pathway_steps (pathway_id);

CREATE INDEX ix_credentials_category_id ON credentials (category_id);

CREATE INDEX ix_learning_activity_learner_id ON learning_activity (learner_id);

CREATE INDEX ix_learning_activity_learner_occurred ON learning_activity (learner_id, occurred_at);

CREATE INDEX ix_learning_activity_learner_path_topic_occurred ON learning_activity (learner_id, path_id, topic_id, occurred_at);

CREATE INDEX ix_learning_activity_occurred_at ON learning_activity (occurred_at);

CREATE INDEX ix_ai_generation_runs_topic_id ON ai_generation_runs (topic_id);

CREATE INDEX ix_quizzes_topic_id ON quizzes (topic_id);

CREATE INDEX ix_questions_quiz_id ON questions (quiz_id);

CREATE INDEX ix_quiz_attempts_learner_id ON quiz_attempts (learner_id);

CREATE INDEX ix_question_options_question_id ON question_options (question_id);

CREATE INDEX ix_quiz_attempt_answers_attempt_id ON quiz_attempt_answers (attempt_id);
