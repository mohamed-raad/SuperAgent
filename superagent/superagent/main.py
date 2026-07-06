"""SuperAgent CLI entry point — interactive chat, server mode, tool management."""

from __future__ import annotations

import argparse
import asyncio
import logging
import os
import sys
from pathlib import Path

from dotenv import load_dotenv


def load_env():
    env_path = Path(__file__).resolve().parent.parent / ".env"
    if env_path.exists():
        load_dotenv(env_path)
    load_dotenv()


def setup_logging(verbose: bool = False):
    level = logging.DEBUG if verbose else logging.INFO
    logging.basicConfig(
        level=level,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        datefmt="%H:%M:%S",
    )


def main():
    load_env()
    parser = argparse.ArgumentParser(prog="superagent", description="SuperAgent — Unified AI Agent")
    parser.add_argument("-v", "--verbose", action="store_true", help="Enable debug logging")
    sub = parser.add_subparsers(dest="command", help="Available commands")

    sub.add_parser("chat", help="Start interactive chat session")
    sub.add_parser("server", help="Start web server (dashboard + AGK control panel)")
    sub.add_parser("version", help="Show version")

    for name, help_text in [("tools", "List available tools"), ("health", "Check AGK health")]:
        p = sub.add_parser(name, help=help_text)

    args = parser.parse_args()

    if not args.command:
        parser.print_help()
        return

    setup_logging(verbose=args.verbose)

    if args.command == "version":
        from superagent import __version__
        print(f"SuperAgent v{__version__}")
        print(f"Python {sys.version}")

    elif args.command == "chat":
        _run_chat()

    elif args.command == "server":
        _run_server()

    elif args.command == "tools":
        asyncio.run(_list_tools())

    elif args.command == "health":
        asyncio.run(_check_health())


def _init_system():
    from .core.tool_registry import discover_tools
    from .init_memory import init_memory_system
    from .skills.manager import global_skill_manager
    from .skills.learner import global_curator
    from .core.event_bus import global_bus

    discover_tools()
    init_memory_system()
    global_skill_manager.discover()

    try:
        learned = global_curator.list_skills()
        if learned:
            logger.info(f"Learned skills: {len(learned)}")
    except Exception:
        pass


def _run_chat():
    _init_system()
    from .core.agent_loop import Agent, AgentConfig
    from .memory.orchestrator import global_orchestrator
    from .skills.manager import global_skill_manager

    from .skills.learner import global_curator

    agent = Agent(
        AgentConfig(),
        memory_orchestrator=global_orchestrator,
        skill_manager=global_skill_manager,
        skill_curator=global_curator,
    )

    print("SuperAgent interactive chat. Type /exit to quit, /help for commands.")
    print()
    while True:
        try:
            user_input = input("You: ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            break

        if not user_input:
            continue
        if user_input in ("/exit", "/quit"):
            break
        if user_input == "/help":
            print("Commands: /exit, /quit, /help, /memory, /skills")
            continue
        if user_input == "/memory":
            layers = global_orchestrator.list_layers()
            print(f"Memory layers ({len(layers)}):")
            for l in layers:
                print(f"  - {l['name']} (priority {l['priority']})")
            continue
        if user_input == "/skills":
            sm = global_skill_manager
            skills = sm.list()
            print(f"Skills ({len(skills)}):")
            for s in skills:
                print(f"  - {s.name}: {s.description}")
            continue

        response = agent.run_sync(user_input)
        print(f"Agent: {response}")
        print()


def _run_server():
    from .web.server import start_server
    start_server()


async def _list_tools():
    from .core.tool_registry import discover_tools, registry
    discover_tools()
    tools = registry.list_tools()
    print(f"Available tools ({len(tools)}):")
    for t in tools:
        available = not t.check_fn or t.check_fn()
        status = "[OK]" if available else "[  ]"
        print(f"  {status} {t.name:30s} [{t.toolset}] {t.description}")


async def _check_health():
    from .core.providers import global_router
    ok = await global_router.check_agk_health()
    if ok:
        print("AGK: healthy")
        try:
            models = await global_router.list_models()
            print(f"Models available: {len(models)}")
            for m in models[:5]:
                print(f"  - {m.get('id', '?')}")
        except Exception:
            pass
    else:
        print("AGK: not available (check AGK_BASE_URL)")
        print(f"Fallback direct provider configured")


if __name__ == "__main__":
    main()
