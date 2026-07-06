"""Tests for skills/learner.py"""

import json
import tempfile
from pathlib import Path

import pytest
from superagent.skills.learner import (
    InteractionRecord,
    InteractionStore,
    SkillCurator,
    SkillTemplate,
    categorize_message,
    extract_tags,
)


class TestCategorizeMessage:
    def test_coding(self):
        assert categorize_message("write a python function") == "coding"

    def test_communication(self):
        assert categorize_message("send an email to john") == "communication"

    def test_general(self):
        assert categorize_message("what is the weather") == "general"

    def test_case_insensitive(self):
        assert categorize_message("CODE") == "coding"


class TestExtractTags:
    def test_basic(self):
        tags = extract_tags("write a python script")
        assert isinstance(tags, list)
        assert len(tags) > 0

    def test_stopwords_removed(self):
        tags = extract_tags("what is this about")
        for stopword in ["what", "this", "about"]:
            assert stopword not in tags


class TestInteractionStore:
    @pytest.fixture
    def store(self, tmp_path):
        return InteractionStore(store_dir=str(tmp_path))

    def test_add_and_count(self, store):
        record = InteractionRecord(
            user_message="hello",
            agent_response="hi there",
            tools_used=[],
            model="test",
        )
        store.add(record)
        assert store.count() == 1

    def test_recent(self, store):
        for i in range(5):
            store.add(InteractionRecord(
                user_message=f"msg{i}",
                agent_response=f"resp{i}",
                tools_used=[],
                model="test",
            ))
        recent = store.recent(3)
        assert len(recent) == 3
        assert recent[-1].user_message == "msg4"

    def test_by_category(self, store):
        record = InteractionRecord(
            user_message="write code",
            agent_response="ok",
            tools_used=[],
            model="test",
            category="coding",
        )
        store.add(record)
        results = store.by_category("coding")
        assert len(results) == 1

    def test_by_tool(self, store):
        record = InteractionRecord(
            user_message="test",
            agent_response="test",
            tools_used=["web_search", "read_file"],
            model="test",
        )
        store.add(record)
        results = store.by_tool("web_search")
        assert len(results) == 1

    def test_persistence(self, tmp_path):
        store1 = InteractionStore(store_dir=str(tmp_path))
        store1.add(InteractionRecord(
            user_message="persist", agent_response="test",
            tools_used=[], model="test",
        ))
        store2 = InteractionStore(store_dir=str(tmp_path))
        assert store2.count() == 1


class TestSkillCurator:
    @pytest.fixture
    def curator(self, tmp_path):
        skills_dir = tmp_path / "skills"
        store_dir = tmp_path / "data"
        return SkillCurator(skills_dir=str(skills_dir), store_dir=str(store_dir))

    def test_record_interaction(self, curator):
        curator.record_interaction("write a python script", "here is the code", ["terminal"])
        assert curator._store.count() == 1

    def test_debug_output(self, curator):
        for i in range(5):
            curator.record_interaction(
                f"write code for task {i}",
                f"here is code {i}",
                ["terminal"],
            )
        skills = curator.list_skills()
        assert isinstance(skills, list)

    def test_list_skills_empty(self, curator):
        assert curator.list_skills() == []

    def test_get_instructions_block_empty(self, curator):
        assert curator.get_instructions_block() == ""


class TestSkillTemplate:
    def test_defaults(self):
        st = SkillTemplate(name="test", description="test", instructions="do thing")
        assert st.category == "general"
        assert st.confidence == 0.0
        assert st.tags == []
