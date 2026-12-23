from backend.app.collaboration import ENABLED as COLLABORATION_ENABLED


def test_collaboration_is_absent_without_erasing_local_workflows(client):
    assert not COLLABORATION_ENABLED
    assert client.get("/api/v1/channels").status_code == 404
    assert client.get("/api/v1/docs/teams-and-chat").status_code == 404
    assert client.get("/api/v1/docs/roles").status_code == 404
    assert client.post("/api/v1/auth/members", json={}).status_code == 404

    workflow = client.get("/api/v1/workflows/workflow-anc2-batch-1")
    assert workflow.status_code == 200
    assert client.patch("/api/v1/workflows/workflow-anc2-batch-1", json={
        "members": [{"user_id": "user-dev-chen", "role": "owner"}],
    }).status_code == 404
