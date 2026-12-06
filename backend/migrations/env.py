from logging.config import fileConfig
from alembic import context
from app.core.config import settings
from app.database.base import Base
from app import models
config=context.config
database_url = settings.migration_database_url or settings.database_url
config.set_main_option("sqlalchemy.url",database_url.replace("%","%%"))
if config.config_file_name:fileConfig(config.config_file_name)
target_metadata=Base.metadata
def run_migrations_offline():
    context.configure(url=database_url,target_metadata=target_metadata,literal_binds=True,dialect_opts={"paramstyle":"named"},compare_type=True)
    with context.begin_transaction():context.run_migrations()
def run_migrations_online():
    connectable=__import__("sqlalchemy").create_engine(database_url,pool_pre_ping=True)
    with connectable.connect() as connection:
        context.configure(connection=connection,target_metadata=target_metadata,compare_type=True)
        with context.begin_transaction():context.run_migrations()
if context.is_offline_mode():run_migrations_offline()
else:run_migrations_online()
