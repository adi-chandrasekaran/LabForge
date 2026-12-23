import pytest
from backend.app.collaboration import ENABLED as COLLABORATION_ENABLED

pytestmark = pytest.mark.skipif(not COLLABORATION_ENABLED, reason="Collaboration is dormant in individual notebooks")

from backend.app.config import get_settings

WRITE = {"X-LabForge-Request": "1"}


def test_two_local_accounts_share_channels_with_distinct_authors(client, monkeypatch):
    monkeypatch.setenv("NMR_LAB_AUTH_BACKEND", "local")
    get_settings.cache_clear()
    assert client.get("/api/v1/me").status_code == 401
    assert client.get("/api/v1/channels").status_code == 401
    assert client.post("/api/v1/auth/bootstrap", json={}, headers=WRITE).status_code == 422

    owner = client.post("/api/v1/auth/bootstrap", headers=WRITE, json={
        "email": "owner@example.test", "display_name": "Lab Owner", "password": "strong-owner-passphrase",
    })
    assert owner.status_code == 200, owner.text
    assert owner.json()["id"] == "user-dev-chen"
    assert client.get("/api/v1/me").json()["display_name"] == "Lab Owner"
    assert client.post("/api/v1/auth/bootstrap", headers=WRITE, json={
        "email": "another@example.test", "display_name": "Another", "password": "strong-owner-passphrase",
    }).status_code == 409

    seeded_member = next(item for item in client.get("/api/v1/users/lab-members").json()
                         if item["id"] == "user-postdoc-okafor")
    assert seeded_member["can_sign_in"] is False
    activated = client.post("/api/v1/auth/members", headers=WRITE, json={
        "email": "okafor@nmr-lab.local", "display_name": "Okafor, M.",
        "password": "strong-okafor-passphrase", "role": "post_doc",
    })
    assert activated.status_code == 201, activated.text
    assert activated.json()["id"] == "user-postdoc-okafor"

    member = client.post("/api/v1/auth/members", headers=WRITE, json={
        "email": "student@example.test", "display_name": "Student One", "password": "strong-member-passphrase", "role": "phd",
    })
    assert member.status_code == 201, member.text
    member_id = member.json()["id"]
    channel = client.post("/api/v1/channels", headers=WRITE,
                          json={"name": "team-test", "topic": "Lab updates"})
    assert channel.status_code == 201
    channel_id = channel.json()["id"]
    owner_message = client.post(f"/api/v1/channels/{channel_id}/messages", headers=WRITE,
                                json={"body": "Owner update"})
    assert owner_message.status_code == 201

    assert client.post("/api/v1/auth/logout", headers=WRITE).status_code == 200
    assert client.get("/api/v1/channels").status_code == 401
    assert client.post("/api/v1/auth/login", headers=WRITE,
                       json={"email": "student@example.test", "password": "wrong-passphrase"}).status_code == 401
    assert client.post("/api/v1/auth/login", headers=WRITE,
                       json={"email": "student@example.test", "password": "strong-member-passphrase"}).status_code == 200
    posted = client.post(f"/api/v1/channels/{channel_id}/messages", headers=WRITE,
                         json={"body": "Student update"})
    assert posted.status_code == 201, posted.text
    assert posted.json()["author_id"] == member_id
    assert [message["author_display_name"] for message in client.get(
        f"/api/v1/channels/{channel_id}/messages").json()] == ["Lab Owner", "Student One"]
    assert client.delete(f"/api/v1/channels/{channel_id}", headers=WRITE).status_code == 403
    assert client.delete(f"/api/v1/channels/{channel_id}/messages/{owner_message.json()['id']}", headers=WRITE).status_code == 403
    assert client.post("/api/v1/auth/members", headers=WRITE, json={
        "email": "other@example.test", "display_name": "Other", "password": "strong-other-passphrase", "role": "phd",
    }).status_code == 403
    assert client.post(f"/api/v1/channels/{channel_id}/messages", json={"body": "No CSRF header"}).status_code == 403

    changed = client.post("/api/v1/auth/password", headers=WRITE, json={
        "current_password": "strong-member-passphrase", "new_password": "new-member-passphrase",
    })
    assert changed.status_code == 200, changed.text
    assert client.get("/api/v1/me").status_code == 401
    assert client.post("/api/v1/auth/login", headers=WRITE,
                       json={"email": "student@example.test", "password": "new-member-passphrase"}).status_code == 200
    assert client.post("/api/v1/auth/logout", headers=WRITE).status_code == 200
    assert client.post("/api/v1/auth/login", headers=WRITE,
                       json={"email": "owner@example.test", "password": "strong-owner-passphrase"}).status_code == 200
    assert client.patch(f"/api/v1/auth/members/{member_id}", headers=WRITE,
                        json={"is_active": False}).status_code == 200
    assert client.post("/api/v1/auth/logout", headers=WRITE).status_code == 200
    assert client.post("/api/v1/auth/login", headers=WRITE,
                       json={"email": "student@example.test", "password": "new-member-passphrase"}).status_code == 401
