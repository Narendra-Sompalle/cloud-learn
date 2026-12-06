import asyncio
import json
import sys
import types
import pytest
from app.agents.grounded_quiz import generate_from_blog
from app.core.config import settings

SOURCE="A source sentence for grounded learning. "*12
GOOD={"title":"Grounded quiz","questions":[{"kind":"multiple_choice","prompt":"What does the source describe?","explanation":"The source says this directly.","concept":"Source facts","difficulty":"easy","source_excerpt":"A source sentence for grounded learning.","options":["A source sentence","A different fact"],"correct_index":0}]}

def install_fake_adk(monkeypatch, result=None, error=None):
    agents=types.ModuleType("google.adk.agents"); runners=types.ModuleType("google.adk.runners"); sessions=types.ModuleType("google.adk.sessions"); genai=types.ModuleType("google.genai"); genai_types=types.SimpleNamespace()
    agents.LlmAgent=lambda **kwargs: kwargs
    class SessionService:
        async def create_session(self,**kwargs):return None
    class Event:
        content=types.SimpleNamespace(parts=[types.SimpleNamespace(text=json.dumps(result))]) if result is not None else None
        def is_final_response(self):return True
    class Runner:
        def __init__(self,**kwargs):pass
        async def run_async(self,**kwargs):
            if error:raise error
            yield Event()
    runners.Runner=Runner;sessions.InMemorySessionService=SessionService
    genai.types=types.SimpleNamespace(Content=lambda **kwargs:kwargs,Part=lambda **kwargs:kwargs)
    for name,module in {"google.adk.agents":agents,"google.adk.runners":runners,"google.adk.sessions":sessions,"google.genai":genai}.items():monkeypatch.setitem(sys.modules,name,module)
    return Runner

def test_mocked_adk_workflow_returns_schema_validated_output(monkeypatch):
    install_fake_adk(monkeypatch,GOOD)
    monkeypatch.setattr(settings, "google_api_key", "test-key")
    parsed=asyncio.run(generate_from_blog(SOURCE,{"id":"topic","title":"Topic","summary":"Summary"},"gemini-flash-latest"))
    assert parsed.title=="Grounded quiz"
    assert parsed.questions[0].source_excerpt in SOURCE

def test_mocked_adk_workflow_rejects_excerpt_not_in_source(monkeypatch):
    bad={**GOOD,"questions":[{**GOOD["questions"][0],"source_excerpt":"This exact excerpt does not appear in the source."}]}
    install_fake_adk(monkeypatch,bad)
    monkeypatch.setattr(settings, "google_api_key", "test-key")
    with pytest.raises(ValueError,match="not present verbatim"):
        asyncio.run(generate_from_blog(SOURCE,{"id":"topic","title":"Topic","summary":"Summary"},"gemini-flash-latest"))

def test_mocked_adk_workflow_surfaces_provider_failure(monkeypatch):
    install_fake_adk(monkeypatch,error=RuntimeError("simulated provider error"))
    monkeypatch.setattr(settings, "google_api_key", "test-key")
    with pytest.raises(RuntimeError,match="simulated provider error"):
        asyncio.run(generate_from_blog(SOURCE,{"id":"topic","title":"Topic","summary":"Summary"},"gemini-flash-latest"))
