# Minflow

Minflow is a standalone local infinite canvas project.

## Start

```bash
npm install
npm run dev
```

The default local URL is:

```text
http://127.0.0.1:3020/canvas/projects
```

The desktop entry should open the project list at `/canvas/projects`. Individual canvases remain available under `/canvas/project/[projectId]`.

## Build

```bash
npm run build
npm run start
```

`npm run start` also uses port `3020` by default.

## Desktop / Windows Portable

Development desktop run:

```bash
npm run desktop:dev
```

Build a Windows portable exe:

```bash
npm run desktop:dist
```

Create a distributable portable folder after `desktop:dist`:

```bash
npm run portable:package
```

Optional zip:

```bash
npm run portable:package -- --zip
```

The distributable folder is:

```text
Minflow-portable/
  Minflow.exe
  data/
    projects/
  README-使用说明.txt
```

Desktop data locations:

- Development mode: `.minflow-data/projects`
- Portable mode: `data/projects` next to the portable exe
- Non-portable packaged mode: Electron `app.getPath("userData")/data/projects`

Important:

- Do not delete `data/projects` when updating a portable copy.
- The portable package script creates an empty `data/projects` folder and does not copy `.minflow-data/projects`.
- To send existing projects to another computer, manually copy selected project json files into `Minflow-portable/data/projects`.
- API keys should not be hardcoded into the app. Use local configuration until a dedicated settings UI exists.

## Environment

Create `.env.local` from `.env.example` and fill in local values. Do not commit `.env.local`.

Required for real AI generation:

- `COMFLY_API_BASE_URL`
- `COMFLY_API_KEY`

Optional Minflow storage paths:

- `MINFLOW_ASSET_HISTORY_ROOT`
- `MINFLOW_DATA_ROOT`
- `MINFLOW_PROJECT_STORE_DIR`
- `MINFLOW_IMAGE_ROOT`
- `MINFLOW_ASSET_MEDIA_ROOT`
- `MINFLOW_HISTORY_MEDIA_ROOT`
- `MINFLOW_DETAIL_PROMPT_ROOT`
- `MINFLOW_REVERSE_IMAGE_PROMPT_PATH`

## Data Boundaries

- Canvas project files are saved locally under the resolved project data directory.
- In development, the default project directory is `.minflow-data/projects/{projectId}.json`.
- In Windows portable desktop builds, the default project directory is `data/projects` next to the exe.
- Do not manually delete `.minflow-data`; deleting it can remove local canvas projects.
- Browser `localStorage` is still kept as a compatibility backup, but the resolved project data directory is the local file store.
- When moving to another computer or backing up work, include the relevant `projects` data directory.
- Runtime JSON data defaults to `.minflow-data/asset-history`.
- Runtime image media defaults to `D:\AI\Minflow-images`.
- Generated public assets use `public/minflow-*` folders.
- Prompt files live in `tishici/` inside this project.

## Maintenance Scripts

The migration scripts in `scripts/` are manual maintenance tools. They are intentionally not listed as npm scripts because they can modify local runtime data.

- `scripts/migrate-history-media.mjs` migrates embedded history media into `MINFLOW_IMAGE_ROOT` / `MINFLOW_HISTORY_MEDIA_ROOT` and updates the resolved asset-history `history.json`. It creates `history.backup.json` if no backup exists.
- `scripts/migrate-asset-thumbnails.mjs` creates or reuses asset thumbnails under `MINFLOW_IMAGE_ROOT` / `MINFLOW_ASSET_MEDIA_ROOT` and updates the resolved asset-history `assets.json`. It creates `assets.backup.json` if no backup exists.

Before running either script manually, confirm the target data root and image root. Do not run them as part of normal dev, build, lint, or verification flows.

The project intentionally does not depend on its source workspace at runtime.
