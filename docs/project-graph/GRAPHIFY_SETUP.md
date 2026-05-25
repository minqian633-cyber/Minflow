# Graphify setup for Minflow

## Status

- Graphify is installed as a local tool through `uv`.
- Minflow uses Graphify only as an optional advisory project graph tool.
- Graphify output is generated output and is not committed by default.
- The local `graphify` command is not currently on PATH; use `uvx --from graphifyy graphify` until PATH is configured.

## Backend setup

Confirmed from Graphify 0.8.18 CLI and installed source audit:

- CLI-documented `extract` backends: `gemini`, `kimi`, `claude`, `openai`, `deepseek`, `ollama`.
- Source-present backend branches also include `bedrock` and `claude-cli`, but they are not listed in the `extract` usage line.
- `gemini`: `GEMINI_API_KEY` or `GOOGLE_API_KEY`; optional model override `GRAPHIFY_GEMINI_MODEL`.
- `kimi`: `MOONSHOT_API_KEY`.
- `claude`: `ANTHROPIC_API_KEY`.
- `openai`: `OPENAI_API_KEY`; optional model override `GRAPHIFY_OPENAI_MODEL`.
- `deepseek`: `DEEPSEEK_API_KEY`; optional model override `GRAPHIFY_DEEPSEEK_MODEL`.
- `ollama`: `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, optional `OLLAMA_API_KEY`.
- `bedrock`: source checks `AWS_PROFILE`, `AWS_REGION`, `AWS_DEFAULT_REGION`, or `AWS_ACCESS_KEY_ID`; optional model override `GRAPHIFY_BEDROCK_MODEL`.
- General tuning environment variables found in source include `GRAPHIFY_API_TIMEOUT`, `GRAPHIFY_MAX_WORKERS`, `GRAPHIFY_MAX_OUTPUT_TOKENS`, `GRAPHIFY_OLLAMA_NUM_CTX`, `GRAPHIFY_OLLAMA_KEEP_ALIVE`, `GRAPHIFY_OLLAMA_PARALLEL`, and `GRAPHIFY_CLAUDE_CLI_PARALLEL`.

Do not store real keys in the repository. Do not read or commit `.env.local`. Prefer temporary shell environment variables or a user-local secret manager.

## Safe scan policy

- Do not scan `.env*`.
- Do not scan `.minflow-data`.
- Do not scan `.next`.
- Do not scan `node_modules`.
- Do not scan `.codex-runlogs`.
- Do not scan `.playwright-cli`.
- Do not scan `logs`.
- Do not scan `public/minflow-*`.
- Do not scan real generated images or private user assets.

Graphify also supports `.graphifyignore`, falls back to `.gitignore`, has `--exclude` support in `extract`, and has hard-coded skips for common generated directories such as `node_modules`, `.next`, `graphify-out`, and `.graphify`.

## Output policy

These are generated outputs and must not be committed unless Min explicitly approves:

- `graphify-out/`
- `graph.html`
- `graph.json`
- `GRAPH_REPORT.md`
- `.graphify/`

`graphify extract <path>` writes to `<path>/graphify-out/` by default. With `--out DIR`, it writes to `<DIR>/graphify-out/`.

## Command notes

- `graphify extract <path>` performs initial extraction. It runs AST extraction for code and semantic LLM extraction for documents, papers, and images.
- `graphify update <path>` re-extracts code files and is documented as no-LLM.
- `graphify query "<question>"` reads an existing `graphify-out/graph.json`; it does not create a graph by itself.
- Pure AST / no-LLM behavior is confirmed for code-only update paths. A docs-only initial extraction still needs a configured LLM backend.

## Controlled code-only smoke plan

The first real Minflow smoke test must scan only a tiny, explicit code subset. Do not scan the full project.

First candidate:

- `src/lib/api-settings-resolver.ts`

Why this file:

- Single source file.
- Recently completed and easy to reason about.
- Should not contain secrets.
- Related to a key project capability.
- Useful for validating AST dependency and symbol extraction.
- Avoids large canvas components and the full Agent routing chain.

Later candidates, not part of the first run:

- `src/lib/workflow-agent/visual-task-gateway.ts`
- `src/lib/workflow-agent/final-image-prompt-validator.ts`
- `scripts/verify-api-settings.mjs`

Do not use these as the first Graphify project-code smoke target:

- `src/components/workflow/WorkflowCanvas.tsx`
- `src/lib/workflow-agent/`
- `src/`
- Project root `.`

`WorkflowCanvas.tsx` is too large and central for the first Graphify pass. The whole `workflow-agent` directory and whole `src/` tree cross too many feature boundaries and make it harder to distinguish Graphify/tool issues from real architecture complexity.

## Controlled output and rollback

- First-run output must go under `.codex-runlogs/graphify-controlled-output/` when the command supports an explicit output directory.
- `.codex-runlogs/` is ignored by git, but Graphify may skip ignored input paths; therefore project-code smoke tests should point to a single real source file or a clearly approved small source directory, not to copied code under `.codex-runlogs/`.
- Any Graphify output must remain uncommitted.
- Do not move generated output into `docs/project-graph/`.
- Before and after every smoke test, run `git status --short` and `git diff --stat`.
- If root-level `graphify-out/`, `graph.html`, `graph.json`, `GRAPH_REPORT.md`, or `.graphify/` appears unexpectedly, stop and report the paths before doing anything else.

## Next step

- Run a tiny backend smoke test only after backend env is configured.
- A pure AST code-only smoke test can be done separately on a small safe code fixture.
- Do not run full-project extraction until exclude scope is confirmed.
