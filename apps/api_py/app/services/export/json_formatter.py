"""JSON export formatter."""

import json
from typing import Dict, Iterable

from app.services.export.base import ExportFormatter


class JsonFormatter(ExportFormatter):
    content_type = "application/json"
    file_extension = "json"

    def format(self, pairs: Iterable[Dict]) -> str:
        as_dict: Dict[str, str] = {pair["keyName"]: pair.get("value", "") for pair in pairs}
        return json.dumps(as_dict, ensure_ascii=False, sort_keys=True, indent=2)
