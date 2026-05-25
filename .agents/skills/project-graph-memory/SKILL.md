# Project Graph Memory Skill

Use this skill when working on Minflow tasks that affect architecture, Agent routing, AI runtime, canvas behavior, image generation, API settings, web search, knowledge graph, or project memory.

## Purpose

This skill helps Codex use project graph context before editing high-impact Minflow areas. It is an advisory workflow. It must not become a hard dependency.

## Required behavior

Before editing high-impact code:

1. Identify the feature domain:
   - agent-routing
   - normal-chat
   - image-question
   - text-to-image
   - reference-image-generation
   - current-image-delta
   - correction
   - visual-brief
   - visual-task-gateway
   - api-settings
   - ai-runtime
   - canvas-history
   - canvas-persistence
   - canvas-image-editing
   - crop
   - outpaint
   - web-search
   - knowledge-graph
   - project-memory

2. Read graph/project context if available:
   - docs/project-graph/README.md
   - docs/project-graph/feature-map.md
   - docs/project-graph/agent-routing-map.md
   - docs/project-graph/api-settings-map.md
   - docs/project-graph/canvas-image-map.md
   - docs/project-graph/ai-runtime-map.md
   - Graphify output only if it exists and is safe to read

3. Read the actual source files after reading the graph. Graph files are advisory only.

4. Preserve fallback paths:
   - tool unavailable must not block normal user intent
   - web unavailable must fall back to normal_chat when possible
   - API settings incomplete must fall back to env when designed
   - Graphify unavailable must fall back to rg / source reading / docs
   - graph stale or missing must not block the task

5. Never treat generated graph data as authoritative if it conflicts with source code.

6. Before changes, summarize:
   - feature domain
   - likely entry files
   - old paths that must not break
   - fallback behavior to preserve
   - files intentionally not touched

7. After changes, update project graph docs only if the task changed architecture, routing, API relationships, or feature relationships. Do not update graph docs for trivial UI/text changes.

## Safety boundaries

Do not read, include, output, or commit secrets, tokens, cookies, private configs, runtime data, generated user images, or private user assets.

Do not scan:
- .env*
- .minflow-data
- .next
- node_modules
- .codex-runlogs
- .playwright-cli
- logs
- public/minflow-*

## Principle

AGENTS.md is the project rule source.
This skill is the project graph workflow.
Graphify is only a graph tool.
Source code and tests remain the source of truth.
