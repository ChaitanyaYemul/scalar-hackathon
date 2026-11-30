from uuid import uuid4
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from marketplace.main import app


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("MARKETPLACE_DATABASE", str(tmp_path / "marketplace.db"))
    monkeypatch.setenv("MARKETPLACE_DEMO", "1")
    monkeypatch.delenv("MARKETPLACE_POSTGRES_URL", raising=False)
    monkeypatch.delenv("POSTGRES_URL", raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.delenv("MARKETPLACE_GROQ_CHAT_MODEL", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("MARKETPLACE_MODEL_URL", raising=False)
    with TestClient(app) as local:
        yield local


def profile():
    return {"X-Local-Profile": str(uuid4())}


def ask(client, text, filters=None):
    response = client.post("/api/assistant", json={"text": text, **({"filters": filters} if filters else {})})
    assert response.status_code == 200
    return response.json()


def test_follow_up_keeps_service_filters_and_uses_real_listing_prices(client):
    first = ask(client, "Find a tailor")
    assert first["searched"] and first["rows"]
    second = ask(client, "Kothrud", first["filters"])
    assert second["searched"] and second["rows"]
    third = ask(client, "Cheapest under two hundred", second["filters"])
    assert [row["price"] for row in third["rows"]] == [120, 180]
    assert all(row["demo"] for row in third["rows"])


def test_regional_categories_and_area(client):
    for utterance in ("कोथरूडमध्ये शिंपी शोधा", "कोथरूड में दर्जी चाहिए"):
        result = ask(client, utterance)
        assert result["filters"]["area"] == "Kothrud"
        assert result["filters"]["category"] == "tailor"


def test_geolocation_far_away_has_no_matches(client):
    response = client.post("/api/search", json={"category": "tailor", "location": {"lat": 22.5, "lng": 88.4}})
    assert response.json() == []


def test_unrecognized_input_does_not_search_previous_filters(client):
    initial = ask(client, "Find a tailor in Kothrud")
    unknown = ask(client, "Tell me a joke", initial["filters"])
    assert not unknown["searched"]


def test_provider_request_actions_and_retries(client):
    provider, customer, outsider = profile(), profile(), profile()
    listing = {"name": "Local service", "category": "plumber", "area": "Kothrud", "price": 230,
               "description": "Repairs leaks and taps.", "available": True}
    created = client.post("/api/listings", json=listing, headers=provider)
    assert created.status_code == 200
    listing_id = created.json()["id"]
    assert client.put("/api/listings/" + listing_id, json=listing, headers=outsider).status_code == 404
    request = {"provider_id": listing_id, "name": "Local customer", "job": "Fix a leaking tap",
               "confirmation": str(uuid4())}
    first = client.post("/api/requests", json=request, headers=customer)
    assert first.status_code == 201 and first.json()["status"] == "requested"
    request_id = first.json()["id"]
    again = client.post("/api/requests", json=request, headers=customer)
    assert again.json()["id"] == request_id
    assert client.get("/api/requests?mode=provider", headers=outsider).json() == []
    assert len(client.get("/api/requests?mode=provider", headers=provider).json()) == 1
    assert client.patch("/api/requests/" + request_id, json={"status": "accepted"}, headers=customer).status_code == 409
    assert client.patch("/api/requests/" + request_id, json={"status": "accepted"}, headers=provider).status_code == 200
    assert client.get("/api/requests", headers=customer).json()[0]["status"] == "accepted"
    assert client.patch("/api/requests/" + request_id, json={"status": "declined"}, headers=provider).status_code == 409


def test_sample_results_hide_when_demo_is_disabled(client, monkeypatch):
    monkeypatch.setenv("MARKETPLACE_DEMO", "0")
    assert ask(client, "Find a tailor in Kothrud")["rows"] == []
    assert client.post("/api/transcribe", content=b"audio", headers={"Content-Type":"audio/webm"}).status_code == 503


def test_fifty_fictional_provider_profiles_and_expanded_categories(client):
    directory = client.get("/api/directory").json()
    profiles = client.get("/api/demo-profiles").json()
    assert len(profiles) == directory["sampleProfiles"] == 50
    assert len({item["profileId"] for item in profiles}) == 50
    assert all(item["demo"] and item["role"] == "provider" for item in profiles)
    assert {"baker", "laundry", "grocery", "gardener", "mechanic"} <= directory["categories"].keys()


def test_general_model_receives_recent_context_without_mutating_search(client, monkeypatch):
    from marketplace import main

    async def mock_answer(messages, as_json=False):
        assert not as_json
        assert messages[1]["content"] == "What is the difference between cotton and linen?"
        assert messages[-1]["content"] == "Which one wrinkles more?"
        return "Linen usually wrinkles more than cotton."

    monkeypatch.setattr(main, "model_answer", mock_answer)
    response = client.post("/api/assistant", json={
        "text": "Which one wrinkles more?",
        "filters": {"category": "tailor", "area": "Kothrud"},
        "history": [{"user": "What is the difference between cotton and linen?", "answer": "They are different natural fabrics."}],
    }).json()
    assert response["general"] and response["message"] == "Linen usually wrinkles more than cotton."
    assert response["filters"]["area"] == "Kothrud" and not response["searched"]


def test_question_about_price_budget_stays_in_search(client):
    previous = ask(client, "Find a tailor in Kothrud")
    cheaper = ask(client, "Which is cheaper?", previous["filters"])
    assert cheaper["searched"] and cheaper["rows"][0]["price"] == 120
    empty = ask(client, "under 50", cheaper["filters"])
    assert not empty["rows"] and "120 rupees" in empty["message"]


def test_groq_handles_chat_and_audio_when_both_cloud_keys_are_configured(client, monkeypatch):
    from marketplace import main

    monkeypatch.setenv("GROQ_API_KEY", "groq-test")
    monkeypatch.setenv("OPENAI_API_KEY", "openai-test")
    requests = []

    def respond(request):
        requests.append(request.url.path)
        assert request.url.host == "api.groq.com"
        assert request.headers["Authorization"] == "Bearer groq-test"
        if request.url.path.endswith("/chat/completions"):
            body = json.loads(request.content)
            assert body["model"] == "openai/gpt-oss-120b"
            assert body["messages"][-1]["content"] == "What is the capital of Japan?"
            return httpx.Response(200, json={"choices": [{"message": {"content": "Tokyo."}}]})
        assert request.url.path.endswith("/audio/transcriptions")
        assert b"whisper-large-v3-turbo" in request.content
        assert b"voice.wav" in request.content
        assert b"Kothrud" in request.content
        return httpx.Response(200, json={"text": "Find a tailor."})

    async_client = httpx.AsyncClient
    monkeypatch.setattr(main.httpx, "AsyncClient", lambda **kwargs: async_client(
        transport=httpx.MockTransport(respond), **kwargs
    ))
    health = client.get("/api/health").json()
    assert health["cloudVoice"] and health["generalAI"]
    assert ask(client, "What is the capital of Japan?")["message"] == "Tokyo."
    result = client.post("/api/transcribe", content=b"test" * 100, headers={"Content-Type": "audio/wav"})
    assert result.status_code == 200 and result.json() == {"text": "Find a tailor."}
    assert requests == ["/openai/v1/chat/completions", "/openai/v1/audio/transcriptions"]
