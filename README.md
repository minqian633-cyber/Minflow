# Minflow

Minflow is a standalone local infinite canvas project.

## Start

```bash
npm install
npm run dev
```

The default local URL is:

```text
http://127.0.0.1:3020/studio/workflow
```

## Build

```bash
npm run build
npm run start
```

`npm run start` also uses port `3020` by default.

## Environment

Create `.env.local` from `.env.example` and fill in local values. Do not commit `.env.local`.

Required for real AI generation:

- `COMFLY_API_BASE_URL`
- `COMFLY_API_KEY`

Optional Minflow storage paths:

- `MINFLOW_ASSET_HISTORY_ROOT`
- `MINFLOW_IMAGE_ROOT`
- `MINFLOW_ASSET_MEDIA_ROOT`
- `MINFLOW_HISTORY_MEDIA_ROOT`
- `MINFLOW_DETAIL_PROMPT_ROOT`
- `MINFLOW_REVERSE_IMAGE_PROMPT_PATH`

## Data Boundaries

- Runtime JSON data defaults to `.minflow-data/asset-history`.
- Runtime image media defaults to `D:\AI\Minflow-images`.
- Generated public assets use `public/minflow-*` folders.
- Prompt files live in `tishici/` inside this project.

The project intentionally does not depend on its source workspace at runtime.
