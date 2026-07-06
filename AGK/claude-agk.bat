@echo off
claude --settings "{\"env\":{\"ANTHROPIC_BASE_URL\":\"http://localhost:8080\",\"ANTHROPIC_AUTH_TOKEN\":\"agk\",\"ANTHROPIC_API_KEY\":\"\",\"CLAUDE_CODE_ATTRIBUTION_HEADER\":\"0\",\"CLAUDE_CODE_ENABLE_TELEMETRY\":\"0\"}}" --model agk/agk --bare --exclude-dynamic-system-prompt-sections %*
