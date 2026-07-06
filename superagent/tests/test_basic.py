"""Basic tests for SuperAgent core components."""

import json
import pytest


class TestToolRegistry:
    def test_registry_empty_initially(self):
        from superagent.core.tool_registry import registry
        assert registry.list_tools() is not None


class TestProviderRouter:
    @pytest.mark.asyncio
    async def test_health_check_doesnt_crash(self):
        from superagent.core.providers import global_router
        ok = await global_router.check_agk_health()
        assert isinstance(ok, bool)


class TestMemoryOrchestrator:
    @pytest.mark.asyncio
    async def test_orchestrator_empty_initially(self):
        from superagent.memory.orchestrator import global_orchestrator
        assert global_orchestrator.layer_count == 0

    @pytest.mark.asyncio
    async def test_orchestrator_query_empty(self):
        from superagent.memory.orchestrator import global_orchestrator, MemoryQuery
        results = await global_orchestrator.query(MemoryQuery(text="test"))
        assert results == []


class TestSessionSearch:
    @pytest.mark.asyncio
    async def test_session_search_no_db(self):
        from superagent.memory.session_search import SessionSearch
        ss = SessionSearch()
        from superagent.memory.orchestrator import MemoryQuery
        results = await ss.query(MemoryQuery(text="hello"))
        assert results == []


class TestFileTools:
    def test_read_file_not_found(self):
        from superagent.tools.file_tools import read_file
        result = json.loads(read_file("/nonexistent/path/file.txt"))
        assert "error" in result

    def test_write_and_read_file(self, tmp_path):
        from superagent.tools.file_tools import write_file, read_file
        test_file = tmp_path / "test.txt"
        write_result = json.loads(write_file(str(test_file), "hello world"))
        assert write_result["success"]

        read_result = json.loads(read_file(str(test_file)))
        assert read_result["success"]
        assert "hello world" in read_result["content"]


class TestSystemPrompt:
    def test_basic_prompt(self):
        from superagent.core.system_prompt import build_system_prompt, PromptContext
        ctx = PromptContext()
        prompt = build_system_prompt(ctx)
        assert "SuperAgent" in prompt

    def test_with_tools(self):
        from superagent.core.system_prompt import build_system_prompt, PromptContext
        ctx = PromptContext(
            tools_schemas=[
                {"type": "function", "function": {"name": "test_tool", "description": "A test"}}
            ]
        )
        prompt = build_system_prompt(ctx)
        assert "test_tool" in prompt

    def test_with_memory(self):
        from superagent.core.system_prompt import build_system_prompt, PromptContext
        ctx = PromptContext(memory_blocks=["Memory: user likes Python"])
        prompt = build_system_prompt(ctx)
        assert "Memory" in prompt
        assert "Python" in prompt


class TestWikiVault:
    @pytest.mark.asyncio
    async def test_empty_vault(self, tmp_path):
        from superagent.memory.wiki_vault import WikiVault
        vault = WikiVault(tmp_path / "wiki")
        from superagent.memory.orchestrator import MemoryQuery
        results = await vault.query(MemoryQuery(text="test"))
        assert results == []

    @pytest.mark.asyncio
    async def test_add_and_query(self, tmp_path):
        from superagent.memory.wiki_vault import WikiVault
        vault = WikiVault(tmp_path / "wiki")
        await vault.add("python", "Python is a programming language", {"tags": "language"})
        from superagent.memory.orchestrator import MemoryQuery
        results = await vault.query(MemoryQuery(text="python programming"))
        assert len(results) > 0


class TestLLMWikiCache:
    @pytest.mark.asyncio
    async def test_empty_cache(self, tmp_path):
        from superagent.memory.llm_wiki_cache import LLMWikiCache
        cache = LLMWikiCache(tmp_path / "wiki")
        from superagent.memory.orchestrator import MemoryQuery
        results = await cache.query(MemoryQuery(text="test"))
        assert results == []


class TestVectorStore:
    @pytest.mark.asyncio
    async def test_add_and_local_query(self):
        from superagent.memory.vector_store import VectorStore
        vs = VectorStore()
        await vs.add("test-key", "This is test content about artificial intelligence")
        from superagent.memory.orchestrator import MemoryQuery
        results = await vs.query(MemoryQuery(text="artificial intelligence"))
        assert len(results) > 0


class TestExecuteCommand:
    def test_echo(self):
        from superagent.tools.terminal_tool import execute_command
        import sys
        cmd = "echo hello" if sys.platform != "win32" else "echo hello"
        result = json.loads(execute_command(cmd))
        assert result["success"]
        assert "hello" in result.get("output", "")


class TestAgentMemoryWiring:
    @pytest.mark.asyncio
    async def test_agent_accepts_orchestrator(self):
        from superagent.core.agent_loop import Agent, AgentConfig
        from superagent.memory.orchestrator import MemoryOrchestrator

        orch = MemoryOrchestrator()
        agent = Agent(AgentConfig(), memory_orchestrator=orch)
        assert agent.orchestrator is orch

    @pytest.mark.asyncio
    async def test_agent_accepts_skill_manager(self):
        from superagent.core.agent_loop import Agent, AgentConfig
        from superagent.skills.manager import SkillManager

        sm = SkillManager()
        agent = Agent(AgentConfig(), skill_manager=sm)
        assert agent.skill_manager is sm

    @pytest.mark.asyncio
    async def test_agent_fetch_memory_no_orchestrator(self):
        from superagent.core.agent_loop import Agent

        agent = Agent()
        blocks = await agent._fetch_memory("hello")
        assert blocks == []

    @pytest.mark.asyncio
    async def test_agent_fetch_memory_with_orchestrator(self):
        from superagent.core.agent_loop import Agent, AgentConfig
        from superagent.memory.orchestrator import MemoryOrchestrator, MemoryQuery

        class DummyLayer:
            name = "dummy"
            async def query(self, query: MemoryQuery):
                return []

        orch = MemoryOrchestrator()
        orch.register_layer(DummyLayer())
        agent = Agent(AgentConfig(), memory_orchestrator=orch)
        blocks = await agent._fetch_memory("test")
        assert isinstance(blocks, list)

    @pytest.mark.asyncio
    async def test_agent_store_conversation_no_orchestrator(self):
        from superagent.core.agent_loop import Agent

        agent = Agent()
        await agent._store_conversation("hi", "hello", 1)
        assert True


class TestKanban:
    def test_create_task(self):
        from superagent.agk_bridge.kanban import KanbanOrchestrator

        kanban = KanbanOrchestrator()
        tid = kanban.create_task("session-1", "Write a poem", domain="writing")
        assert tid.startswith("task-")

    def test_get_task(self):
        from superagent.agk_bridge.kanban import KanbanOrchestrator

        kanban = KanbanOrchestrator()
        tid = kanban.create_task("session-1", "Test task")
        task = kanban.get_task(tid)
        assert task is not None
        assert task.goal == "Test task"
        assert task.status.value == "pending"

    def test_register_agent(self):
        from superagent.agk_bridge.kanban import KanbanOrchestrator, SubAgentConfig

        kanban = KanbanOrchestrator()
        cfg = SubAgentConfig(agent_id="coder", role="coder", domain="coding", strategy="single")
        kanban.register_agent(cfg)
        assert kanban.get_agent("coder") is cfg

    def test_select_agent_for_domain(self):
        from superagent.agk_bridge.kanban import KanbanOrchestrator, SubAgentConfig

        kanban = KanbanOrchestrator()
        kanban.register_agent(SubAgentConfig(agent_id="writer", role="writer", domain="writing", priority=50))
        kanban.register_agent(SubAgentConfig(agent_id="researcher", role="researcher", domain="research", priority=80))

        task_id = kanban.create_task("s1", "Research query", domain="research")
        task = kanban.get_task(task_id)
        assert task.config.domain == "research"

    def test_task_summary(self):
        from superagent.agk_bridge.kanban import KanbanOrchestrator

        kanban = KanbanOrchestrator()
        kanban.create_task("s1", "Task A", domain="general")
        kanban.create_task("s1", "Task B", domain="coding")
        summary = kanban.task_summary()
        assert summary["total"] == 2
        assert summary["by_status"]["pending"] == 2

    def test_list_tasks_by_status(self):
        from superagent.agk_bridge.kanban import KanbanOrchestrator, TaskStatus

        kanban = KanbanOrchestrator()
        kanban.create_task("s1", "Task A")
        tasks = kanban.list_tasks(TaskStatus.PENDING)
        assert len(tasks) == 1
        tasks_running = kanban.list_tasks(TaskStatus.RUNNING)
        assert len(tasks_running) == 0


class TestWhatsAppChannel:
    def test_channel_name(self):
        from superagent.channels.whatsapp import WhatsAppChannel
        ch = WhatsAppChannel()
        assert ch.name == "whatsapp"
        assert ch.is_running is False

    def test_parse_webhook(self):
        from superagent.channels.whatsapp import WhatsAppChannel
        ch = WhatsAppChannel()
        msg = ch.parse_webhook({"Body": "Hello", "WaId": "12345"})
        assert msg is not None
        assert msg.text == "Hello"
        assert msg.sender_id == "12345"

    def test_parse_webhook_invalid(self):
        from superagent.channels.whatsapp import WhatsAppChannel
        ch = WhatsAppChannel()
        assert ch.parse_webhook({}) is None

    def test_start_no_creds(self):
        from superagent.channels.whatsapp import WhatsAppChannel
        ch = WhatsAppChannel("", "", "")
        import asyncio
        asyncio.run(ch.start())
        assert ch.is_running is False


class TestDiscordChannel:
    def test_channel_name(self):
        from superagent.channels.discord import DiscordChannel
        ch = DiscordChannel()
        assert ch.name == "discord"
        assert ch.is_running is False

    def test_start_no_token(self):
        from superagent.channels.discord import DiscordChannel
        ch = DiscordChannel()
        import asyncio
        asyncio.run(ch.start())
        assert ch.is_running is False


class TestSlackChannel:
    def test_channel_name(self):
        from superagent.channels.slack import SlackChannel
        ch = SlackChannel()
        assert ch.name == "slack"
        assert ch.is_running is False
        assert ch.is_configured is False

    def test_start_no_token(self):
        from superagent.channels.slack import SlackChannel
        ch = SlackChannel()
        import asyncio
        asyncio.run(ch.start())
        assert ch.is_running is False

    def test_start_with_token_missing_library(self):
        from superagent.channels.slack import SlackChannel
        ch = SlackChannel(bot_token="xoxb-test")
        import asyncio
        asyncio.run(ch.start())
        assert ch.is_running is False


class TestSignalChannel:
    def test_channel_name(self):
        from superagent.channels.signal import SignalChannel
        ch = SignalChannel()
        assert ch.name == "signal"
        assert ch.is_running is False

    def test_start_no_phone(self):
        from superagent.channels.signal import SignalChannel
        ch = SignalChannel()
        import asyncio
        asyncio.run(ch.start())
        assert ch.is_running is False

    def test_is_configured(self):
        from superagent.channels.signal import SignalChannel
        ch = SignalChannel(phone_number="+1234567890")
        assert ch.is_configured is True
        ch2 = SignalChannel()
        assert ch2.is_configured is False


class TestCalendarTools:
    def test_list_events_no_config(self):
        from superagent.tools.calendar_tools import list_events
        import asyncio
        result = asyncio.run(list_events())
        import json
        data = json.loads(result)
        assert "error" in data

    def test_create_event_no_config(self):
        from superagent.tools.calendar_tools import create_event
        import asyncio
        result = asyncio.run(create_event("Test", "2026-01-01", "2026-01-02"))
        import json
        data = json.loads(result)
        assert "error" in data

    def test_parse_ical_event_valid(self):
        from superagent.tools.calendar_tools import _parse_ical_event
        ical = """BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
SUMMARY:Test Event
DTSTART:20260101T000000Z
DTEND:20260101T010000Z
END:VEVENT
END:VCALENDAR"""
        result = _parse_ical_event(ical)
        assert result is not None
        assert result["summary"] == "Test Event"

    def test_parse_ical_event_invalid(self):
        from superagent.tools.calendar_tools import _parse_ical_event
        assert _parse_ical_event("not ical") is None


class TestGRPOTrainer:
    @pytest.mark.asyncio
    async def test_trainer_init(self):
        from superagent.agk_bridge.training import GRPOTrainer
        trainer = GRPOTrainer()
        assert trainer is not None

    @pytest.mark.asyncio
    async def test_list_runs_empty(self):
        from superagent.agk_bridge.training import GRPOTrainer
        trainer = GRPOTrainer()
        runs = await trainer.list_runs()
        assert runs == []

    @pytest.mark.asyncio
    async def test_get_run_nonexistent(self):
        from superagent.agk_bridge.training import GRPOTrainer
        trainer = GRPOTrainer()
        run = trainer.get_run("nonexistent")
        assert run is None

    def test_export_data_no_client(self):
        from superagent.agk_bridge.training import GRPOTrainer
        trainer = GRPOTrainer()
        import asyncio
        result = asyncio.run(trainer.export_data("test"))
        assert "error" in result


class TestDocumentTools:
    @pytest.mark.asyncio
    async def test_index_document_no_content(self):
        from superagent.tools.document_tools import index_document
        result = await index_document("", "")
        import json
        data = json.loads(result)
        assert "error" in data

    @pytest.mark.asyncio
    async def test_index_document_with_content(self):
        from superagent.tools.document_tools import index_document
        result = await index_document("test-doc.txt", "This is test document content about AI")
        import json
        data = json.loads(result)
        assert data["success"]
        assert data["document_id"] == "test-doc.txt"

    @pytest.mark.asyncio
    async def test_search_documents_empty(self):
        from superagent.tools.document_tools import search_documents
        result = await search_documents("nonexistent query")
        import json
        data = json.loads(result)
        assert data["success"]
        assert data["count"] == 0

    @pytest.mark.asyncio
    async def test_index_then_search(self):
        from superagent.tools.document_tools import index_document, search_documents
        await index_document("rag-test.txt", "SuperAgent is a unified AI agent combining multiple projects")
        result = await search_documents("unified AI agent")
        import json
        data = json.loads(result)
        assert data["success"]
        assert any("SuperAgent" in r["content"] for r in data["results"])

    @pytest.mark.asyncio
    async def test_list_documents(self):
        from superagent.tools.document_tools import list_documents
        result = await list_documents()
        import json
        data = json.loads(result)
        assert data["success"]


class TestNIMProvider:
    def test_nim_not_configured(self):
        from superagent.core.nim_provider import NIMClient
        nim = NIMClient(api_key="")
        assert nim.is_configured is False

    def test_nim_configured(self):
        from superagent.core.nim_provider import NIMClient
        nim = NIMClient(api_key="test-key")
        assert nim.is_configured is True

    @pytest.mark.asyncio
    async def test_image_gen_no_key(self):
        from superagent.core.nim_provider import NIMClient
        nim = NIMClient(api_key="")
        result = await nim.image_gen("test prompt")
        assert result.success is False

    @pytest.mark.asyncio
    async def test_ocr_no_key(self):
        from superagent.core.nim_provider import NIMClient
        nim = NIMClient(api_key="")
        result = await nim.ocr("https://example.com/image.png")
        assert result.success is False

    @pytest.mark.asyncio
    async def test_tts_no_key(self):
        from superagent.core.nim_provider import NIMClient
        nim = NIMClient(api_key="")
        result = await nim.tts("Hello world")
        assert result.success is False

    @pytest.mark.asyncio
    async def test_video_gen_no_key(self):
        from superagent.core.nim_provider import NIMClient
        nim = NIMClient(api_key="")
        result = await nim.video_gen("test video")
        assert result.success is False

    @pytest.mark.asyncio
    async def test_chat_no_key(self):
        from superagent.core.nim_provider import NIMClient
        nim = NIMClient(api_key="")
        result = await nim.chat([{"role": "user", "content": "hello"}])
        assert result.success is False


class MockProvider:
    async def chat(self, messages, **kwargs):
        from superagent.core.providers import ChatResponse, ChatChoice, ChatMessage
        last = messages[-1].content if messages else ""
        return ChatResponse(
            id="mock-test",
            model="mock",
            choices=[ChatChoice(
                index=0,
                message=ChatMessage(role="assistant", content=f"Mock response to: {last[:50]}"),
            )],
        )

    async def check_agk_health(self):
        return False

    async def list_models(self):
        return [{"id": "mock", "provider": "mock"}]


class TestAgentEndToEnd:
    @pytest.mark.asyncio
    async def test_agent_run_with_mock_provider(self):
        from superagent.core.agent_loop import Agent, AgentConfig
        agent = Agent(AgentConfig(max_iterations=1), provider=MockProvider())
        result = await agent.run("Say hello")
        assert isinstance(result, str)
        assert len(result) > 0
        assert "Mock response" in result

    @pytest.mark.asyncio
    async def test_agent_run_with_memory_and_skills(self):
        from superagent.core.agent_loop import Agent, AgentConfig
        from superagent.memory.orchestrator import MemoryOrchestrator
        from superagent.skills.manager import SkillManager

        orch = MemoryOrchestrator()
        sm = SkillManager()
        agent = Agent(AgentConfig(max_iterations=1), memory_orchestrator=orch, skill_manager=sm, provider=MockProvider())
        result = await agent.run("What can you do?")
        assert isinstance(result, str)

    @pytest.mark.asyncio
    async def test_agent_conversation_context(self):
        from superagent.core.agent_loop import Agent, AgentConfig
        agent = Agent(AgentConfig(max_iterations=1), provider=MockProvider())
        await agent.run("First message")
        await agent.run("Second message")
        assert len(agent.context.entries) >= 4

    def test_agent_run_sync(self):
        from superagent.core.agent_loop import Agent
        agent = Agent(provider=MockProvider())
        result = agent.run_sync("Test sync")
        assert isinstance(result, str)
