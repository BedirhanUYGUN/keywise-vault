"""Export formatter factory."""

from app.core.errors import ValidationAppError
from app.services.export.base import ExportFormatter
from app.services.export.env_formatter import EnvFormatter
from app.services.export.json_formatter import JsonFormatter


_FORMATTERS = {
    "env": EnvFormatter,
    "dotenv": EnvFormatter,
    "json": JsonFormatter,
}


def get_formatter(format_name: str) -> ExportFormatter:
    """`env` veya `json` icin uygun formatter donderir.

    Bilinmeyen format icin `ValidationAppError` firlatir.
    """
    cls = _FORMATTERS.get(format_name.lower().strip())
    if not cls:
        raise ValidationAppError(
            public_message=f"Bilinmeyen export formati: {format_name}"
        )
    return cls()
