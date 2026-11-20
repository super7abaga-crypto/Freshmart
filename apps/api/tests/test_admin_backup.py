"""The one-off export endpoint must be closed unless a token is configured."""

from test_api import ORDER, signup


def test_export_is_404_when_no_token_is_configured(client):
    assert client.get("/api/admin/backup").status_code == 404


def test_export_requires_the_matching_token(client, monkeypatch):
    from app import config

    monkeypatch.setattr(config, "BACKUP_TOKEN", "s3cret-token")
    assert client.get("/api/admin/backup").status_code == 401
    assert client.get("/api/admin/backup", headers={"X-Backup-Token": "wrong"}).status_code == 401


def test_export_returns_every_table_with_the_token(client, monkeypatch):
    from app import config

    monkeypatch.setattr(config, "BACKUP_TOKEN", "s3cret-token")
    signup(client)
    client.post("/api/orders", json=ORDER)

    r = client.get("/api/admin/backup", headers={"X-Backup-Token": "s3cret-token"})
    assert r.status_code == 200
    body = r.json()
    assert body["counts"] == {"users": 1, "orders": 1, "storeSms": 1}
    assert set(body["tables"]) == {"users", "orders", "store_sms"}
    assert body["tables"]["users"][0]["email"] == "ada@example.com"
    assert body["tables"]["orders"][0]["id"]
