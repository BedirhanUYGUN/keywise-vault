"""ExportFormatter strategy testleri."""

import json

import pytest

from app.core.errors import ValidationAppError
from app.services.export import EnvFormatter, JsonFormatter, get_formatter


class TestExportFactory:
    def test_env_format_donderir_env_formatter(self):
        formatter = get_formatter("env")
        assert isinstance(formatter, EnvFormatter)

    def test_dotenv_alias_env_formatter_donderir(self):
        formatter = get_formatter("dotenv")
        assert isinstance(formatter, EnvFormatter)

    def test_json_format_donderir_json_formatter(self):
        formatter = get_formatter("json")
        assert isinstance(formatter, JsonFormatter)

    def test_bilinmeyen_format_validation_hatasi_firlatir(self):
        with pytest.raises(ValidationAppError):
            get_formatter("yaml")


class TestEnvFormatter:
    def test_basit_pair_listesi_dotenv_satirina_cevrilir(self):
        formatter = EnvFormatter()
        output = formatter.format(
            [
                {"keyName": "API_KEY", "value": "abc123"},
                {"keyName": "DB_URL", "value": "postgres://x"},
            ]
        )
        assert output == 'API_KEY="abc123"\nDB_URL="postgres://x"\n'

    def test_bos_liste_bos_string_donderir(self):
        formatter = EnvFormatter()
        assert formatter.format([]) == ""

    def test_quote_ve_newline_kacis_karakteri_ile_escape_edilir(self):
        formatter = EnvFormatter()
        output = formatter.format([{"keyName": "X", "value": 'a"b\nc'}])
        assert output == 'X="a\\"b\\nc"\n'


class TestJsonFormatter:
    def test_pair_listesi_json_objesine_cevrilir(self):
        formatter = JsonFormatter()
        output = formatter.format(
            [
                {"keyName": "B", "value": "2"},
                {"keyName": "A", "value": "1"},
            ]
        )
        assert json.loads(output) == {"A": "1", "B": "2"}

    def test_content_type_application_json(self):
        assert JsonFormatter().content_type == "application/json"
