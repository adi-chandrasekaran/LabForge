from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import json
from types import SimpleNamespace

from PIL import Image
from pypdf import PdfWriter
from sqlalchemy import select

from backend.app.collaboration import ENABLED as COLLABORATION_ENABLED
import pytest

from backend.app import database
from backend.app.agent_research import AgentRunCreate, ProviderResponse, ProviderToolCall, execute_run
from backend.app.models import AgentChangeSet, Project, User, Workflow, WorkflowStep
from backend.app.services import change_sets

API = "/api/v1/agent"


class PlanningModel:
    provider = "scripted"
    model = "planner-test"

    def __init__(self, operations):
        self.operations = operations

    def respond(self, inputs, previous_response_id=None):
        if previous_response_id is None:
            return ProviderResponse(id="planning", tool_calls=[ProviderToolCall(
                call_id="proposal", name="propose_change_set", arguments=json.dumps({
                    "summary": "Organize the notebook", "operations": self.operations,
                }),
            )])
        evidence = json.loads(inputs[0]["output"])
        return ProviderResponse(id="summary", output_text=json.dumps({
            "answer": "The proposal is ready." if evidence["ok"] else evidence["error"]["message"],
            "data_availability": "general_guidance", "evidence_tool_call_ids": [],
        }))


def draft(client, operations):
    conversation = client.post(f"{API}/conversations", json={}).json()
    with database.SessionLocal() as db:
        actor = db.get(User, "user-dev-chen")
        run = execute_run(db, actor, conversation["id"], AgentRunCreate(message="Organize the notebook"), PlanningModel(operations))
        result = run.tool_calls[0].result
        return result


def action(name, *, target=None, alias=None, **fields):
    return {"action": name, "target": target, "alias": alias, "fields": fields}


@pytest.mark.skipif(not COLLABORATION_ENABLED, reason="Member actions are dormant")
def test_model_proposes_project_workflow_steps_and_branch_as_one_atomic_change(client):
    entry = draft(client, [
        action("project.create", alias="project", title="NMR tracking", code="NMR-TRACKING"),
        action("project.update", target="$project", members=[{"user_id": "user-postdoc-okafor", "role": "editor"}]),
        action("workflow.create", alias="workflow", title="Intake tracking", project_id="$project", tags=["experimental"]),
        action("workflow.add_step", target="$workflow", alias="check", label="Check record completeness"),
        action("workflow.add_branch", target="$workflow", alias="branch", anchor_step_id="$check", label="Missing records"),
        action("workflow.add_branch_step", target="$workflow", branch_id="$branch", label="Ask the owner"),
    ])
    assert entry["ok"], entry
    change_id = entry["data"]["id"]
    preview = client.get(f"{API}/change-sets/{change_id}").json()
    assert preview["status"] == "pending"
    assert len(preview["operations"]) == 6
    assert all(op["result"] is None for op in preview["operations"])
    with database.SessionLocal() as db:
        assert db.scalar(select(Project).where(Project.code == "NMR-TRACKING")) is None

    with ThreadPoolExecutor(max_workers=2) as pool:
        completed = list(pool.map(lambda _: client.post(f"{API}/change-sets/{change_id}/confirm"), range(2)))
    assert all(response.status_code == 200 for response in completed)
    applied = completed[0].json()
    assert applied["status"] == "applied", applied
    assert completed[1].json() == applied
    assert applied["reviewer_id"] == "user-dev-chen"
    workflow_id = applied["operations"][2]["result"]["result_id"]
    workflow = client.get(f"/api/v1/workflows/{workflow_id}").json()
    assert workflow["steps"][0]["branch_tracks"][0]["steps"][0]["label"] == "Ask the owner"
    with database.SessionLocal() as db:
        assert len(db.scalars(select(Project).where(Project.code == "NMR-TRACKING")).all()) == 1
        assert len(db.scalars(select(Workflow).where(Workflow.title == "Intake tracking")).all()) == 1


def test_invalid_operation_rolls_back_preview_and_cross_lab_reference_is_rejected(client):
    with database.SessionLocal() as db:
        db.add(User(id="foreign-admin", email="foreign@example.com", display_name="Foreign", role="professor", lab_id="external"))
        db.add(Project(id="foreign-project", owner_id="foreign-admin", title="Private", code="FOREIGN"))
        db.commit()
    result = draft(client, [
        action("project.create", title="Temporary", code="TEMP"),
        action("workflow.create", title="Invalid", project_id="foreign-project"),
    ])
    assert not result["ok"], result
    assert result["error"]["code"] == "not_found"
    with database.SessionLocal() as db:
        assert db.scalar(select(Project).where(Project.code == "TEMP")) is None
        assert db.scalar(select(AgentChangeSet)) is None
    assert "foreign-project" not in json.dumps(client.post(f"{API}/tools/list_projects/invoke", json={"arguments": {}}).json())


def test_changed_notebook_makes_proposal_stale_and_rejection_does_not_apply(client):
    result = draft(client, [action("project.update", target="project-anc2", description="Proposed change")])
    change_id = result["data"]["id"]
    assert client.patch("/api/v1/projects/project-anc2", json={"description": "Direct edit"}).status_code == 200
    stale = client.post(f"{API}/change-sets/{change_id}/confirm").json()
    assert stale["status"] == "stale"
    assert client.get("/api/v1/projects/project-anc2").json()["description"] == "Direct edit"
    draft_result = draft(client, [action("project.create", title="Rejected", code="REJECTED")])
    reject_path = f"{API}/change-sets/{draft_result['data']['id']}"
    assert client.post(f"{reject_path}/reject").json()["status"] == "rejected"
    assert client.post(f"{reject_path}/confirm").json()["status"] == "rejected"


def test_failed_application_rolls_back_all_operations(client, monkeypatch):
    entry = draft(client, [action("project.create", title="Temporary", code="ROLLBACK"), action("project.update", target="project-anc2", description="Change")])
    original = change_sets.apply_operation

    def fail_second(db, actor, operation, aliases):
        if operation.action == "project.update":
            raise RuntimeError("simulated transaction failure")
        return original(db, actor, operation, aliases)

    monkeypatch.setattr(change_sets, "apply_operation", fail_second)
    result = client.post(f"{API}/change-sets/{entry['data']['id']}/confirm").json()
    assert result["status"] == "failed"
    assert all(op["result"] is None for op in result["operations"])
    with database.SessionLocal() as db:
        assert db.scalar(select(Project).where(Project.code == "ROLLBACK")) is None


@pytest.mark.skipif(not COLLABORATION_ENABLED, reason="Member actions are dormant")
def test_professor_can_deactivate_same_lab_member_but_cannot_deactivate_self(client):
    allowed = draft(client, [
        action("lab_member.create", alias="new", display_name="New Lab Member", email="member@example.com", role="student"),
        action("lab_member.update", target="$new", is_active=False),
    ])
    assert allowed["ok"], allowed
    completed = client.post(f"{API}/change-sets/{allowed['data']['id']}/confirm").json()
    assert completed["status"] == "applied", completed
    assert completed["operations"][1]["result"]["after"]["is_active"] is False
    denied = draft(client, [action("lab_member.update", target="user-dev-chen", is_active=False)])
    assert denied["error"]["code"] == "forbidden"


def upload(client, name, content, mime):
    return client.post(f"{API}/research-assets", files={"file": (name, content, mime)})


def test_assets_validate_formats_extract_pages_and_keep_owner_boundary(client, monkeypatch):
    pdf = BytesIO()
    writer = PdfWriter()
    writer.add_blank_page(width=160, height=180)
    writer.write(pdf)
    scan = upload(client, "Scanned.pdf", pdf.getvalue(), "application/pdf")
    assert scan.status_code == 201, scan.text
    asset = scan.json()
    assert asset["page_count"] == 1
    assert asset["status"] == "visual"
    assert "local_path" not in asset
    assert client.get(f"{API}/research-assets/{asset['id']}/content").content == pdf.getvalue()
    assert client.post(f"{API}/research-assets/{asset['id']}/reprocess").json()["page_count"] == 1

    encrypted = BytesIO()
    writer.encrypt("secret")
    writer.write(encrypted)
    assert upload(client, "Encrypted.pdf", encrypted.getvalue(), "application/pdf").status_code == 422
    assert upload(client, "Spoofed.png", pdf.getvalue(), "image/png").status_code == 422

    monkeypatch.setenv("NMR_LAB_MOCK_USER_ID", "user-postdoc-okafor")
    from backend.app.config import get_settings
    get_settings.cache_clear()
    assert client.get(f"{API}/research-assets/{asset['id']}").status_code == 404
    assert client.get(f"{API}/research-assets").json() == []


def test_gemini_stream_requires_consent_sends_only_selected_file_and_persists_citation(client, monkeypatch):
    from backend.app.config import get_settings

    monkeypatch.setenv("NMR_LAB_GEMINI_API_KEY", "synthetic-testing-key")
    get_settings.cache_clear()
    image = BytesIO()
    Image.new("RGB", (10, 10), (40, 80, 180)).save(image, format="PNG")
    selected = upload(client, "Signal trace.png", image.getvalue(), "image/png").json()
    upload(client, "Unattached.png", image.getvalue(), "image/png")
    conversation = client.post(f"{API}/conversations", json={}).json()
    endpoint = f"{API}/conversations/{conversation['id']}/stream"
    payload = {"message": "Describe the selected screenshot.", "asset_ids": [selected["id"]]}
    recorded = []

    def generate_content(**request):
        recorded.append(request)
        return SimpleNamespace(response_id="synthetic-response", candidates=[], function_calls=[], text=json.dumps({
            "answer": "The screenshot shows a blue field.", "data_availability": "retrieved", "evidence_tool_call_ids": [],
            "document_citations": [{"asset_id": selected["id"], "page": None, "observation": "Blue field"}],
        }))

    monkeypatch.setattr("google.genai.Client", lambda **_: SimpleNamespace(models=SimpleNamespace(generate_content=generate_content)))
    denied = client.post(endpoint, json=payload)
    assert "hosted_consent_required" in denied.text
    assert recorded == []
    assert client.put(f"{API}/hosted-consent", json={"allowed": True}).json()["allowed"]
    complete = client.post(endpoint, json=payload)
    assert "event: complete" in complete.text, complete.text
    assert len(recorded) == 1
    contents = recorded[0]["contents"]
    assert "Unattached" not in str(contents)
    assert sum("inline_data" in part for entry in contents for part in entry["parts"]) == 1
    assert selected["id"] in complete.text
    assert "Blue field" in complete.text


def test_gemini_chunks_stream_partial_answer_then_validate_final(client, monkeypatch):
    from backend.app.config import get_settings

    monkeypatch.setenv("NMR_LAB_GEMINI_API_KEY", "synthetic-stream-key")
    get_settings.cache_clear()

    def generate_content_stream(**_):
        for delta in [
            '{"answer":"The first', ' part is ready.",',
            '"data_availability":"general_guidance","evidence_tool_call_ids":[]}',
        ]:
            yield SimpleNamespace(response_id="streamed", candidates=[], function_calls=[], text=delta)

    monkeypatch.setattr("google.genai.Client", lambda **_: SimpleNamespace(models=SimpleNamespace(
        generate_content_stream=generate_content_stream,
    )))
    client.put(f"{API}/hosted-consent", json={"allowed": True})
    conversation = client.post(f"{API}/conversations", json={}).json()
    response = client.post(f"{API}/conversations/{conversation['id']}/stream", json={"message": "Check streaming."})
    assert 'event: answer\ndata: {"text": "The first"}' in response.text
    assert 'event: answer\ndata: {"text": "The first part is ready."}' in response.text
    assert "event: complete" in response.text


def test_grounded_search_only_receives_this_turn_and_records_provider_citations(client, monkeypatch):
    from backend.app.config import get_settings

    monkeypatch.setenv("NMR_LAB_GEMINI_API_KEY", "synthetic-grounding-key")
    get_settings.cache_clear()
    seen = []

    def generate_content(**request):
        config = request["config"]
        seen.append(request)
        if "google_search" in config["tools"][0]:
            grounding = SimpleNamespace(
                grounding_chunks=[SimpleNamespace(web=SimpleNamespace(title="Facility update", uri="https://example.org/facility"))],
                grounding_supports=[SimpleNamespace(segment=SimpleNamespace(text="Published date", start_index=0, end_index=14), grounding_chunk_indices=[0])],
                web_search_queries=["public facility update"],
            )
            return SimpleNamespace(response_id="grounded", candidates=[SimpleNamespace(grounding_metadata=grounding)],
                                   text="Published date", usage_metadata=None)
        contents = request["contents"]
        last_part = contents[-1]["parts"][0]
        if "function_response" not in last_part:
            return SimpleNamespace(response_id="plan", candidates=[], text="", function_calls=[
                SimpleNamespace(id="search", name="web_research", args={}),
            ])
        audit_id = last_part["function_response"]["response"]["audit_tool_call_id"]
        return SimpleNamespace(response_id="answer", candidates=[], function_calls=[], text=json.dumps({
            "answer": "The facility published an update.", "data_availability": "retrieved",
            "evidence_tool_call_ids": [audit_id],
        }))

    monkeypatch.setattr("google.genai.Client", lambda **_: SimpleNamespace(models=SimpleNamespace(generate_content=generate_content)))
    client.put(f"{API}/hosted-consent", json={"allowed": True})
    conversation = client.post(f"{API}/conversations", json={}).json()
    endpoint = f"{API}/conversations/{conversation['id']}/runs"
    response = client.post(endpoint, json={"message": "Find the latest public facility update", "web_mode": "auto"})
    assert response.status_code == 200, response.text
    assert len(seen) == 3
    assert seen[1]["contents"] == "Find the latest public facility update"
    assert seen[1]["config"]["tools"] == [{"google_search": {}}]
    assert response.json()["citations"][0]["url"] == "https://example.org/facility"
    audit = response.json()["tool_calls"][0]["result"]["data"]
    assert audit["provider_response_id"] == "grounded"
    assert audit["queries"] == ["public facility update"]
    assert audit["spans"][0]["source_indices"] == [0]


@pytest.mark.skipif(not COLLABORATION_ENABLED, reason="Member actions are dormant")
def test_change_set_expiry_and_professor_permission_are_enforced(client, monkeypatch):
    from datetime import datetime
    from backend.app.config import get_settings

    proposal = draft(client, [action("project.create", title="Expired project", code="EXPIRED")])
    change_id = proposal["data"]["id"]
    with database.SessionLocal() as db:
        change = db.get(AgentChangeSet, change_id)
        change.expires_at = datetime(2000, 1, 1)
        db.commit()
    assert client.post(f"{API}/change-sets/{change_id}/confirm").json()["status"] == "expired"

    monkeypatch.setenv("NMR_LAB_MOCK_USER_ID", "user-postdoc-okafor")
    get_settings.cache_clear()
    assert client.get(f"{API}/change-sets/{change_id}").status_code == 404
    conversation = client.post(f"{API}/conversations", json={}).json()
    with database.SessionLocal() as db:
        actor = db.get(User, "user-postdoc-okafor")
        run = execute_run(db, actor, conversation["id"], AgentRunCreate(message="Create a member"), PlanningModel([
            action("lab_member.create", display_name="One", email="one@example.com"),
        ]))
        assert run.tool_calls[0].result["error"]["code"] == "forbidden"


def test_gemini_diagnostic_sends_request_before_sdk_client_closes(monkeypatch):
    import httpx
    from google import genai
    from backend.app.agent_research import GeminiResearchAssistant
    from backend.app.config import Settings

    recorded = []

    def transport(request):
        recorded.append(request)
        return httpx.Response(200, json={
            "candidates": [{"content": {"role": "model", "parts": [{"text": "OK"}]}}],
        })

    real_client = genai.Client

    def test_client(**kwargs):
        kwargs["http_options"] = {
            **kwargs.get("http_options", {}),
            "httpx_client": httpx.Client(transport=httpx.MockTransport(transport)),
        }
        return real_client(**kwargs)

    monkeypatch.setattr(genai, "Client", test_client)
    result = GeminiResearchAssistant(Settings(gemini_api_key="diagnostic-test-only")).preflight()

    assert result.ok
    assert len(recorded) == 1
    assert recorded[0].url.path.endswith(":generateContent")


def test_gemini_uses_saved_change_set_when_final_message_is_not_json(client, monkeypatch):
    from backend.app.config import get_settings

    monkeypatch.setenv("NMR_LAB_GEMINI_API_KEY", "synthetic-planning-key")
    get_settings.cache_clear()
    requests = []

    def generate_content(**request):
        requests.append(request)
        if len(requests) == 1:
            call = SimpleNamespace(id="proposal", name="propose_change_set", args={
                "summary": "Create a reviewable demo project",
                "operations": [action("project.create", title="Demo project", code="MODEL-CREATED")],
            })
            return SimpleNamespace(response_id="proposal", candidates=[], function_calls=[call], text="")
        return SimpleNamespace(response_id="plain-text", candidates=[], function_calls=[], text="The draft is ready for review.")

    monkeypatch.setattr("google.genai.Client", lambda **_: SimpleNamespace(models=SimpleNamespace(generate_content=generate_content)))
    client.put(f"{API}/hosted-consent", json={"allowed": True})
    conversation = client.post(f"{API}/conversations", json={}).json()
    response = client.post(f"{API}/conversations/{conversation['id']}/runs", json={"message": "Prepare a demo project."})
    assert response.status_code == 200, response.text
    assert "change set with 1 operation" in response.json()["final_answer"]
    assert len(requests) == 2
    proposals = client.get(f"{API}/change-sets", params={"conversation_id": conversation["id"]}).json()
    assert len(proposals) == 1 and proposals[0]["status"] == "pending"


def test_gemini_retries_invalid_final_answer_with_json_schema_and_no_tools(client, monkeypatch):
    from backend.app.config import get_settings

    monkeypatch.setenv("NMR_LAB_GEMINI_API_KEY", "synthetic-repair-key")
    get_settings.cache_clear()
    requests = []

    def generate_content(**request):
        requests.append(request)
        output = "Hello" if len(requests) == 1 else json.dumps({
            "answer": "Hello.", "data_availability": "general_guidance", "evidence_tool_call_ids": [],
        })
        return SimpleNamespace(response_id="repair", candidates=[], function_calls=[], text=output)

    monkeypatch.setattr("google.genai.Client", lambda **_: SimpleNamespace(models=SimpleNamespace(generate_content=generate_content)))
    client.put(f"{API}/hosted-consent", json={"allowed": True})
    conversation = client.post(f"{API}/conversations", json={}).json()
    response = client.post(f"{API}/conversations/{conversation['id']}/runs", json={"message": "Say hello."})
    assert response.status_code == 200, response.text
    assert response.json()["final_answer"] == "Hello."
    assert requests[1]["config"]["response_mime_type"] == "application/json"
    assert "response_json_schema" in requests[1]["config"]
    assert "tools" not in requests[1]["config"]


def test_invalid_gemini_progress_reply_uses_both_scoped_workflows_and_audits_evidence(client, monkeypatch):
    from backend.app.config import get_settings

    monkeypatch.setenv("NMR_LAB_GEMINI_API_KEY", "synthetic-progress-key")
    get_settings.cache_clear()
    with database.SessionLocal() as db:
        db.get(WorkflowStep, "b1-05").status_template = "complete"
        db.commit()

    calls = [
        SimpleNamespace(id="workflows", name="list_workflows", args={"project_id": "project-anc2"}),
        SimpleNamespace(id="experiments", name="list_experiments", args={"project_id": "project-anc2"}),
    ]
    requests = []

    def generate_content(**request):
        requests.append(request)
        if len(requests) == 1:
            return SimpleNamespace(response_id="records", candidates=[], function_calls=calls, text="")
        return SimpleNamespace(response_id="invalid-citation", candidates=[], function_calls=[], text=json.dumps({
            "answer": "Both batches are complete.", "data_availability": "retrieved",
            "evidence_tool_call_ids": ["a model-invented citation"],
        }))

    monkeypatch.setattr("google.genai.Client", lambda **_: SimpleNamespace(models=SimpleNamespace(generate_content=generate_content)))
    client.put(f"{API}/hosted-consent", json={"allowed": True})
    conversation = client.post(f"{API}/conversations", json={}).json()
    response = client.post(f"{API}/conversations/{conversation['id']}/runs", json={
        "message": "Provide me progress on the ANC2 - both batches",
    })
    assert response.status_code == 200, response.text
    run = response.json()
    answer = run["final_answer"]
    assert "No experiment runs are logged" in answer
    assert "**ANC2 Batch 1**" in answer and "5 of 13 steps complete" in answer
    assert "**ANC2 Batch 2**" in answer and "0 of 10 steps complete" in answer
    assert "Last completed step: Dialysis" in answer
    assert "Next recorded step: SUMO Cleavage" in answer
    assert "Both batches are complete." not in answer
    assert run["evidence_tool_call_ids"] == [call["id"] for call in run["tool_calls"]]
    assert len(requests) == 2


def test_invalid_hsqc_inventory_reply_uses_the_empty_spectrum_lookup(client, monkeypatch):
    from backend.app.config import get_settings

    monkeypatch.setenv("NMR_LAB_GEMINI_API_KEY", "synthetic-inventory-key")
    get_settings.cache_clear()
    requests = []

    def generate_content(**request):
        requests.append(request)
        if len(requests) == 1:
            calls = [SimpleNamespace(id="spectra", name="list_spectra", args={})]
            return SimpleNamespace(response_id="lookup", candidates=[], function_calls=calls, text="")
        return SimpleNamespace(response_id="invalid-text", candidates=[], function_calls=[], text="Malformed model reply")

    monkeypatch.setattr("google.genai.Client", lambda **_: SimpleNamespace(models=SimpleNamespace(generate_content=generate_content)))
    client.put(f"{API}/hosted-consent", json={"allowed": True})
    conversation = client.post(f"{API}/conversations", json={}).json()
    response = client.post(f"{API}/conversations/{conversation['id']}/runs", json={
        "message": "List my stored HSQC spectra and summarize their acquisition metadata.",
    })
    assert response.status_code == 200, response.text
    run = response.json()
    assert run["status"] == "completed"
    assert run["final_answer"] == "There were **zero stored spectra** for me to summarize."
    assert run["citations"][0]["tool_call_id"] == run["tool_calls"][0]["id"]
    assert run["tool_calls"][0]["result"]["data"] == []
    assert len(requests) == 2
