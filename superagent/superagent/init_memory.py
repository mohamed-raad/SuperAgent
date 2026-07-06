"""Initialize memory system — loads existing Graphify graph, LLM Wiki, and Obsidian vault data."""

from __future__ import annotations

import logging
from pathlib import Path

logger = logging.getLogger(__name__)


def init_memory_system():
    """Discover and connect all memory layers to the orchestrator."""
    from .memory.orchestrator import global_orchestrator
    from .memory.graph_store import GraphStore
    from .memory.wiki_vault import WikiVault
    from .memory.llm_wiki_cache import LLMWikiCache
    from .memory.session_search import SessionSearch
    from .memory.vector_store import VectorStore

    root = Path(__file__).resolve().parent.parent

    # 1. Graph Store — load AGK's Graphify output if it exists
    graphify_path = root / "AGK" / "graphify-out" / "graph.json"
    if graphify_path.exists():
        graph_store = GraphStore()
        graph_store.load_from_file(graphify_path)
        global_orchestrator.register_layer(graph_store, priority=2)
        logger.info(f"Loaded Graphify graph: {graphify_path}")

    # 2. Wiki Vault — create or load wiki directory
    wiki_path = root / "superagent" / "data" / "wiki"
    wiki_path.mkdir(parents=True, exist_ok=True)
    wiki_vault = WikiVault(wiki_path)
    global_orchestrator.register_layer(wiki_vault, priority=3)
    logger.info(f"Initialized wiki vault: {wiki_path}")

    # 3. LLM Wiki Cache — load AGK's existing wiki data
    llm_wiki_dir = root / "AGK" / "data" / "wiki"
    if llm_wiki_dir.exists():
        llm_cache = LLMWikiCache()
        llm_cache.load_directory(llm_wiki_dir)
        global_orchestrator.register_layer(llm_cache, priority=4)
        logger.info(f"Loaded LLM Wiki cache: {llm_wiki_dir}")

    # 4. Session Search — SQLite FTS5
    sessions_dir = root / "superagent" / "data"
    sessions_dir.mkdir(parents=True, exist_ok=True)
    session_db = sessions_dir / "sessions.db"
    session_search = SessionSearch()
    session_search.connect(session_db)
    global_orchestrator.register_layer(session_search, priority=0)
    logger.info(f"Connected session search: {session_db}")

    # 5. Vector Store — ChromaDB
    vector_store = VectorStore(collection_name="superagent_memory")
    global_orchestrator.register_layer(vector_store, priority=1)
    logger.info("Initialized vector store (ChromaDB)")

    logger.info(f"Memory system initialized with {global_orchestrator.layer_count} layers")
    return global_orchestrator
