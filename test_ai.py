import json
import sys
from types import SimpleNamespace as NS

import pytest

import ai
import ako
import collect as c
from test_api import client  # noqa: F401


@pytest.fixture(autouse=True)
def home(tmp_path, monkeypatch):
    monkeypatch.setattr(c, "CACHE", tmp_path)
    if sys.platform != "win32":
        fake_vault(monkeypatch)


def fake_vault(monkeypatch):
    box = {}
    monkeypatch.setitem(sys.modules, "keyring", NS(
        errors=NS(KeyringError=RuntimeError), get_password=lambda s, p: box.get(p),
        set_password=lambda s, p, k: box.update({p: k}), delete_password=lambda s, p: box.pop(p)))
    return box


def legs():
    return [ako.Leg(m, "E0", "2099-01-01T15:00:00Z", f"{m} - B", "Mecz", "1", 1.5, .65, None, .97, "STS", 0, [], []) for m in ("f1", "f2")]


def connect_ai(monkeypatch, provider):
    monkeypatch.setattr(ai, "list_models", lambda p, key=None: ["model-a", "model-b"])
    ai.set_key(provider, "  udawany ")


def test_key_is_encrypted_and_never_returned(client, tmp_path, monkeypatch):  # noqa: F811
    monkeypatch.setattr(ai, "list_models", lambda p, key=None: ["model-a"])
    body = dict(provider="openai", key="udawany-klucz")
    assert client.put("/api/ai/key", json=body, headers={"origin": "https://zla-strona.pl"}).status_code == 403
    r = client.put("/api/ai/key", json=body)
    assert r.status_code == 200 and "udawany" not in r.text + client.get("/api/ai").text + (tmp_path / "ai.json").read_text()
    assert ai.key_of("openai") == "udawany-klucz" and client.get("/api/ai").json()["active"] == "openai"
    client.delete("/api/ai/key/openai")
    assert client.get("/api/ai").json()["active"] is None
    assert client.post("/api/chat", json=dict(messages=[dict(role="user", text="hej")])).status_code == 409


def test_mac_and_linux_keep_the_key_in_system_vault(monkeypatch, tmp_path):
    monkeypatch.setattr(ai, "sys", NS(platform="linux"))
    box = fake_vault(monkeypatch)
    connect_ai(monkeypatch, "mistral")
    assert box == {"mistral": "udawany"} and ai.key_of("mistral") == "udawany" and "udawany" not in (tmp_path / "ai.json").read_text()
    ai.delete_key("mistral")
    assert box == {}


def test_local_model_stays_in_home_network(client, monkeypatch):  # noqa: F811
    for good, url in (("localhost:11434", "http://127.0.0.1:11434/v1"), ("http://192.168.1.20:1234/v1/", "http://192.168.1.20:1234/v1"),
                      ("http://[::1]:8080", "http://[::1]:8080/v1")):
        assert ai.local_url(good) == url
    for bad in ("", "https://example.com", "8.8.8.8:80", "http://169.254.169.254", "http://0.0.0.0:1", "ftp://127.0.0.1", "http://a@127.0.0.1", "127.0.0.1:x"):
        with pytest.raises(ai.AiError):
            ai.local_url(bad)
    seen = []

    def request(method, url, **kw):
        seen.append((url, kw["trust_env"]))
        return ai.httpx.Response(200, json=dict(data=[dict(id="nomic-embed"), dict(id="qwen")]))
    monkeypatch.setattr(ai.httpx, "request", request)
    state = client.put("/api/ai/key", json=dict(provider="local", key="", url="localhost:11434")).json()
    assert state["active"] == "local" and state["providers"][-1]["model"] == "qwen" and seen == [("http://127.0.0.1:11434/v1/models", False)]
    assert ai.key_of("local") == "brak"
    assert client.put("/api/ai/key", json=dict(provider="openai", key="")).status_code == 409
    monkeypatch.setattr(ai.httpx, "request", lambda *a, **k: ai.httpx.Response(400, json={}))
    assert "narzędzi" in client.post("/api/chat", json=dict(messages=[dict(role="user", text="hej")])).json()["detail"]
    monkeypatch.setattr(ai.httpx, "request", lambda *a, **k: ai.httpx.Response(500, json={}))
    assert "uruchomić" in client.post("/api/chat", json=dict(messages=[dict(role="user", text="hej")])).json()["detail"]
    for text, status in (('```json {"name": "statystyki"} ```', 409), ("Masz 2 kupony", 200)):
        monkeypatch.setattr(ai.httpx, "request", lambda *a, **k: ai.httpx.Response(200, json=dict(choices=[dict(message=dict(content=text))])))
        assert client.post("/api/chat", json=dict(messages=[dict(role="user", text="hej")])).status_code == status
    client.delete("/api/ai/key/local")
    assert client.get("/api/ai").json()["active"] is None


def test_sql_tool_only_reads(client):  # noqa: F811
    assert ai.tool_sql({}, "SELECT COUNT(*) AS n FROM matches") == dict(kolumny=["n"], wiersze=[(3,)], uciete=False)
    for bad in ("DELETE FROM matches", "ATTACH DATABASE 'x.db' AS x", "PRAGMA writable_schema = 1", "SELECT load_extension('x')",
                "WITH RECURSIVE t(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM t) SELECT COUNT(*) FROM t"):
        with pytest.raises(c.sqlite3.Error):
            ai.tool_sql({}, bad)


def test_compatible_provider_runs_tools_and_offers_coupon(monkeypatch):
    connect_ai(monkeypatch, "mistral")
    sent = []

    def call(i, args):
        return dict(id=i, function=dict(name="zloz_kupon", arguments=args), extra="podpis")
    replies = [dict(role="assistant", content=None, tool_calls=[call("1", '{"typy": [{"match": "zly", "market": "Mecz", "pick": "1"}]}'), call("2", "{zle")]),
               dict(role="assistant", content=None, tool_calls=[call("3", json.dumps(dict(typy=[dict(match="f1", market="Mecz", pick="1")])))]),
               dict(role="assistant", content="Gotowe")]

    def http(method, provider, path, key, body=None):
        sent.append(json.loads(json.dumps(body)))
        return dict(choices=[dict(message=replies[len(sent) - 1])], usage=dict(prompt_tokens=10, completion_tokens=2))
    monkeypatch.setattr(ai, "http", http)
    r = ai.chat(None, legs(), [dict(role="user", text="złóż kupon")])
    assert (r["text"], r["tokens_in"], [(a["kind"], a["picks"][0]["match"]) for a in r["actions"]]) == ("Gotowe", 30, [("slip", "f1")])
    assert [m["content"][:4] for m in sent[1]["messages"][-2:]] == ["BLAD", "BLAD"]
    assert sent[1]["messages"][2]["tool_calls"][0]["extra"] == "podpis"


def test_tools_that_change_the_page():
    ctx = dict(legs=legs(), fresh=True, actions=[])
    one = [dict(match="f1", market="Mecz", pick="1")]
    ai.tool_slip(ctx, one)
    ai.tool_slip(ctx, [])
    ai.tool_slip(ctx, one, 3, True)
    ai.tool_slip(ctx, one, 4, True)
    ai.tool_show(ctx, "ako")
    ai.tool_show(ctx, "kursy", dict(league="E0", p=65, sort="odds"))
    assert [(a["kind"], a.get("stake"), a.get("tab")) for a in ctx["actions"]] == [
        ("slip", 2, None), ("offline", 3, None), ("offline", 4, None), ("view", None, "kursy")]
    for tab, f in (("kursy", dict(state="won")), ("kursy", dict(league="XX")), ("kupony", dict(sort="value")), ("kursy", dict(p="65%")), ("ako", dict(text="x"))):
        with pytest.raises(ValueError):
            ai.tool_show(ctx, tab, f)
    with pytest.raises(ValueError):
        ai.tool_slip(ctx | dict(fresh=False), one)


def test_filters_match_the_front():
    src = (c.Path(ai.__file__).parent / "web/src/lib/view.ts").read_text("utf-8")
    for tab, (names, _) in ai.VIEWS.items():
        if names:
            body = ai.re.search(rf"^  {tab}: {{(.*)}},$", src, ai.re.M)[1]
            assert set(names.split()) <= set(ai.re.findall(r"(\w+):", body)), tab


def test_openai_keeps_reasoning_between_steps(monkeypatch):
    connect_ai(monkeypatch, "openai")
    sent = []
    replies = [[dict(type="reasoning", id="r"), dict(type="function_call", call_id="1", name="kursy", arguments='{"ile": 1}')],
               [dict(type="message", content=[dict(type="output_text", text="Jest")])]]

    def http(method, provider, path, key, body=None):
        sent.append(json.loads(json.dumps(body)))
        return dict(output=replies[len(sent) - 1])
    monkeypatch.setattr(ai, "http", http)
    assert ai.chat(None, legs(), [dict(role="user", text="co jest?")])["text"] == "Jest"
    assert [x.get("type") for x in sent[1]["input"]] == [None, "reasoning", "function_call", "function_call_output"]


def test_claude_loop_and_step_limit(monkeypatch):
    connect_ai(monkeypatch, "anthropic")
    usage = NS(input_tokens=1, output_tokens=1, cache_read_input_tokens=None, cache_creation_input_tokens=0)
    use = NS(usage=usage, stop_reason="tool_use", content=[NS(type="tool_use", id="1", name="kursy", input={})])
    replies = [use, NS(usage=usage, stop_reason="end_turn", content=[NS(type="thinking"), NS(type="text", text="Jest")])]
    monkeypatch.setattr(ai, "claude", lambda key, call: replies.pop(0))
    assert ai.chat(None, legs(), [dict(role="user", text="co?")])["text"] == "Jest"
    monkeypatch.setattr(ai, "claude", lambda key, call: use)
    assert ai.chat(None, legs(), [dict(role="user", text="co?")])["text"].startswith("Przerwałem")


def test_claude_request_is_accepted_by_the_sdk(monkeypatch):
    """Prawdziwe SDK z podstawionym serwerem: sprawdza nazwy parametrow i odczyt odpowiedzi."""
    import anthropic
    import httpx2
    seen = {}

    def server(request):
        seen.update(json.loads(request.content), beta=request.headers.get("anthropic-beta"))
        return httpx2.Response(200, json=dict(id="m", type="message", role="assistant", model="claude-opus-5-5", stop_reason="end_turn", stop_sequence=None,
                                              content=[dict(type="text", text="Cześć")], usage=dict(input_tokens=5, output_tokens=3)))
    client = anthropic.Anthropic(api_key="udawany", http_client=httpx2.Client(transport=httpx2.MockTransport(server)))
    monkeypatch.setattr(ai, "claude", lambda key, call: call(client))
    usage = {"in": 0, "out": 0}
    assert ai.ask_claude("udawany", "claude-opus-5-5", [dict(role="user", text="hej")], None, usage) == "Cześć"
    assert usage == {"in": 5, "out": 3} and seen["fallbacks"] == "default" and "server-side-fallback" in seen["beta"]
