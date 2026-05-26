"""Export formatter abstract base."""

from abc import ABC, abstractmethod
from typing import Dict, Iterable


class ExportFormatter(ABC):
    """Bir secret listesini bir export string'ine cevirir.

    Strategy pattern: format adi (`env`, `json`) ile factory'den alinir.
    """

    content_type: str = "text/plain"
    file_extension: str = "txt"

    @abstractmethod
    def format(self, pairs: Iterable[Dict]) -> str:
        """Pair'leri tek bir string olarak formatla.

        Pair sozlugunun zorunlu alanlari: `keyName`, `value`.
        """
        ...
