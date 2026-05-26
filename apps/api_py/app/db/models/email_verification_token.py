from app.db.base import Base
from app.db.models.one_time_token_mixin import OneTimeTokenMixin


class EmailVerificationToken(OneTimeTokenMixin, Base):
    __tablename__ = "email_verification_tokens"
