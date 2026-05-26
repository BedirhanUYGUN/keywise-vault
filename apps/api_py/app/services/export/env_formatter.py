"""`.env` export formatter."""

from typing import Dict, Iterable

from app.services.export.base import ExportFormatter


def _escape_env_value(value: str) -> str:
    """`.env` icin double-quote ile sarmali safe-escape."""
    return value.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


class EnvFormatter(ExportFormatter):
    content_type = "text/plain"
    file_extension = "env"

    def format(self, pairs: Iterable[Dict]) -> str:
        lines = []
        for pair in pairs:
            key = pair["keyName"]
            value = pair.get("value", "")
            lines.append(f'{key}="{_escape_env_value(value)}"')
        return "\n".join(lines) + ("\n" if lines else "")
