"""The temporary pause of every Google Maps Platform step (2026-11-29): nothing Google runs, the rest of the pipeline does."""
from __future__ import annotations

from types import SimpleNamespace

import pytest

import agents.suggestion_agent as suggestion_agent
import scripts.run_agents as run_agents
from config import google_pause


def forbidden(name):
    class Forbidden:
        def __init__(self, *a, **kw):
            raise AssertionError(f"{name} must not be built while Google is paused")
    return Forbidden


def recorder(name, calls, summary):
    class Agent:
        def __init__(self, *a, **kw):
            calls.append(name)

        def run(self):
            return dict(summary)

        def sweep(self, limit):
            calls.append(f"{name}.sweep")
            return {"processed": 0}
    return Agent


@pytest.fixture
def pipeline(monkeypatch):
    calls: list[str] = []
    monkeypatch.setattr(run_agents, "GOOGLE_PAUSED", True)
    monkeypatch.setattr(run_agents, "load_targets", lambda: {})
    monkeypatch.setattr(run_agents, "SupabaseClient", lambda *a, **kw: SimpleNamespace(insert_agent_log=lambda *a, **kw: None))
    monkeypatch.setattr(run_agents, "LLMClient", lambda *a, **kw: object())
    for name in ("GooglePlacesClient", "SearchAgent", "SocialAgent", "WebAgent", "UpdaterAgent", "TavilySearchClient"):
        monkeypatch.setattr(run_agents, name, forbidden(name))
    monkeypatch.setattr(run_agents, "recurring_client", lambda **kw: ("osm-geocoder", kw))

    class OwnLocationSuggestions:
        def __init__(self, db, places=None, max_per_run=50, *, geocoder=None):
            assert places is None, "no Google client while paused"
            assert geocoder == ("osm-geocoder", {"max_calls": max_per_run})
            calls.append("suggestion")

        def run(self):
            return {"seen": 0, "promoted": 0, "geocodes": 0, "errors": 0}
    monkeypatch.setattr(run_agents, "SuggestionAgent", OwnLocationSuggestions)
    monkeypatch.setattr(run_agents, "ValidatorAgent", recorder("validator", calls, {"pending_seen": 0}))
    monkeypatch.setattr(run_agents, "OutreachAgent", recorder("outreach", calls, {"drafted": 0, "sent": 0}))
    monkeypatch.setattr(run_agents, "ReviewHandler", recorder("review", calls, {}))
    monkeypatch.setattr(run_agents, "ResendClient", lambda *a, **kw: object())
    monkeypatch.setattr(run_agents, "WebsiteScraperClient", lambda *a, **kw: object())
    settings = SimpleNamespace(
        supabase_url="u", supabase_service_role_key="k", google_maps_api_key="g", anthropic_api_key="a",
        tavily_api_key="t", resend_api_key="r", outreach_test_recipient="x@example.invalid",
        validator_model="m", haiku_model="h", web_search_model="w",
        max_search_results_per_query=20, max_review_enrichments_per_run=0, max_detail_lookups_per_run=0,
        max_search_queries_per_run=50, max_review_refresh_per_run=0, social_max_geocodes=40,
        max_web_cities_per_run=1, max_web_searches_per_city=1, max_suggestions_per_run=20,
        max_updates_per_run=50, outreach_monthly_limit=3, max_email_scrapes_per_run=5,
        outreach_inbound_domain="reply.example.invalid", outreach_sender_email="o@example.invalid",
        outreach_live_mode=False, max_review_sweep_per_run=10,
    )
    return settings, calls


def test_the_switch_is_on_and_documented():
    assert google_pause.GOOGLE_PAUSED is True
    assert "§3.2.3 (d)(iii)" in google_pause.GOOGLE_PAUSE_REASON


def test_paused_pipeline_runs_no_google_step_and_keeps_the_rest(pipeline):
    settings, calls = pipeline
    overall = run_agents.run_pipeline(settings, dry_run=False, budget_total=200)
    for step in ("search", "social", "web", "updater"):
        assert overall[step] == {"skipped": google_pause.GOOGLE_PAUSE_REASON}, step
    # Suggestions keep flowing without Google: placed on OpenStreetMap, outside the paid budget.
    assert overall["suggestion"]["seen"] == 0
    assert calls == ["suggestion", "validator", "outreach", "review", "review.sweep"]
    assert overall["budget_remaining"] == 200


def test_the_weekly_promoter_places_suggestions_without_google(monkeypatch, capsys):
    import config.settings as settings_module

    built = []
    monkeypatch.setattr(google_pause, "GOOGLE_PAUSED", True)
    monkeypatch.setattr(suggestion_agent, "GooglePlacesClient", forbidden("GooglePlacesClient"))
    monkeypatch.setattr(suggestion_agent, "SupabaseClient", lambda *a: built.append("db") or "db")
    monkeypatch.setattr(suggestion_agent, "recurring_client", lambda **kw: built.append(("osm", kw)) or "osm")
    fake_settings = SimpleNamespace(
        supabase_url="u", supabase_service_role_key="k", max_suggestions_per_run=20, require=lambda *names: None,
    )
    monkeypatch.setattr(settings_module, "get_settings", lambda: fake_settings)

    class Agent:
        def __init__(self, db, places=None, max_per_run=50, *, geocoder=None):
            assert places is None and geocoder == "osm" and max_per_run == 20

        def run(self):
            return {"errors": 0}
    monkeypatch.setattr(suggestion_agent, "SuggestionAgent", Agent)
    assert suggestion_agent.main() == 0
    assert built == ["db", ("osm", {"max_calls": 20})]
    assert "OpenStreetMap" in capsys.readouterr().out
