"""Email provider abstract base."""

from abc import ABC, abstractmethod
from typing import Optional


class EmailSendError(Exception):
    """Raised when email sending fails."""


class EmailProvider(ABC):
    @abstractmethod
    def send(
        self,
        *,
        to: str,
        subject: str,
        html: str,
        text: Optional[str] = None,
    ) -> None:
        ...
