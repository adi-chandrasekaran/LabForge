"""Provider fixture for browser tests. The HTTP API and SQLite writes are real."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace

from google import genai

os.environ["NMR_LAB_AGENT_PROVIDER"] = "gemini"
os.environ["NMR_LAB_SEED_SHOWCASE"] = "1"
os.environ["NMR_LAB_GEMINI_API_KEY"] = "browser-fixture"

temporary_data = TemporaryDirectory(prefix="labforge-browser-") if not os.getenv("NMR_LAB_DATA_DIR") else None
data_root = Path(temporary_data.name if temporary_data else os.environ["NMR_LAB_DATA_DIR"]).resolve()
os.environ["NMR_LAB_DATA_DIR"] = str(data_root)
os.environ["NMR_LAB_DATABASE_URL"] = f"sqlite:///{data_root / 'browser.sqlite3'}"
os.environ["NMR_LAB_UPLOADS_DIR"] = str(data_root / "uploads")

from backend.app.main import app  # noqa: E402


def result(*, answer="", calls=()):
    return SimpleNamespace(response_id="browser-provider-response", candidates=[], text=answer, function_calls=calls)


def call(name, arguments):
    return SimpleNamespace(id=name, name=name, args=arguments)


class ScriptedModels:
    def generate_content(self, *, contents, **_):
        if isinstance(contents, str):
            return result(answer="OK")
        latest = contents[-1]["parts"]
        response = latest[0].get("function_response")
        if response:
            if response["name"] == "describe_actions":
                operations = [
                    {"action": "project.create", "alias": "project", "fields": {"title": "Maintenance Review", "code": "BR-MAINT", "create_initial_workflow": False}},
                    {"action": "workflow.create", "alias": "workflow", "fields": {
                        "title": "Instrument log review", "project_id": "$project", "tags": ["experimental"],
                    }},
                    {"action": "workflow.add_step", "target": "$workflow", "fields": {"label": "Review the instrument log"}},
                ]
                return result(calls=[call("propose_change_set", {"summary": "Prepare maintenance tracking", "operations": operations})])
            return result(answer=json.dumps({
                "answer": "I prepared **one change set** for the project and its workflow.",
                "data_availability": "general_guidance", "evidence_tool_call_ids": [],
            }))
        if any("inline_data" in part for part in latest):
            asset_id = next(part["text"].split()[2] for part in latest if part.get("text", "").startswith("Research asset "))
            return result(answer=json.dumps({
                "answer": "The attached image is available to cite.",
                "data_availability": "retrieved", "evidence_tool_call_ids": [],
                "document_citations": [{"asset_id": asset_id, "page": None, "observation": "Synthetic image."}],
            }))
        return result(calls=[call("describe_actions", {"names": ["project.create", "workflow.create", "workflow.add_step"]})])


class ScriptedClient:
    models = ScriptedModels()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


genai.Client = lambda **_: ScriptedClient()
