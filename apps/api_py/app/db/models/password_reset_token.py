from app.db.base import Base
from app.db.models.one_time_token_mixin import OneTimeTokenMixin


class PasswordResetToken(OneTimeTokenMixin, Base):
    __tablename__ = "password_reset_tokens"
