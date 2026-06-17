import { useEffect, useMemo, useState } from "react";
import "./styles.css";
import { getDesktopProbe, readProbeDocument, writeProbeDocument, type DesktopProbe, type ProbeDocument } from "./tauri";

type CommandState = "idle" | "loading" | "ready" | "error";

const fallbackText = "Minflow Tauri spike write test";

function formatTime(value: number): string {
  if (value <= 0) {
    return "尚未写入";
  }

  return new Date(value).toLocaleString("zh-CN");
}

export default function App() {
  const [probe, setProbe] = useState<DesktopProbe | null>(null);
  const [document, setDocument] = useState<ProbeDocument | null>(null);
  const [draft, setDraft] = useState(fallbackText);
  const [state, setState] = useState<CommandState>("idle");
  const [error, setError] = useState<string | null>(null);

  const canSave = useMemo(() => draft.trim().length > 0 && state !== "loading", [draft, state]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setState("loading");
      setError(null);

      try {
        const [nextProbe, nextDocument] = await Promise.all([getDesktopProbe(), readProbeDocument()]);

        if (cancelled) {
          return;
        }

        setProbe(nextProbe);
        setDocument(nextDocument);
        setDraft(nextDocument.content || fallbackText);
        setState("ready");
      } catch (err) {
        if (cancelled) {
          return;
        }

        setError(err instanceof Error ? err.message : String(err));
        setState("error");
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSave() {
    setState("loading");
    setError(null);

    try {
      const nextDocument = await writeProbeDocument(draft);
      setDocument(nextDocument);
      setState("ready");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setState("error");
    }
  }

  return (
    <main className="app-shell">
      <section className="workspace">
        <div className="masthead">
          <p className="eyebrow">Phase 0</p>
          <h1>Minflow Tauri Spike</h1>
          <p className="summary">验证 WebView2 窗口、Rust command、安全本地读写和静态前端构建链路。</p>
        </div>

        <div className="grid">
          <section className="panel">
            <div className="panel-heading">
              <h2>运行状态</h2>
              <span className={`status status-${state}`}>{state}</span>
            </div>
            <dl className="facts">
              <div>
                <dt>Runtime</dt>
                <dd>{probe?.runtime ?? "检测中"}</dd>
              </div>
              <div>
                <dt>Data dir</dt>
                <dd>{probe?.dataDir ?? "检测中"}</dd>
              </div>
              <div>
                <dt>Probe file</dt>
                <dd>{probe?.probeFile ?? "检测中"}</dd>
              </div>
              <div>
                <dt>Updated</dt>
                <dd>{formatTime(document?.updatedAtMs ?? 0)}</dd>
              </div>
            </dl>
            {error ? <p className="error">{error}</p> : null}
          </section>

          <section className="panel">
            <div className="panel-heading">
              <h2>本地写入</h2>
            </div>
            <textarea value={draft} onChange={(event) => setDraft(event.target.value)} />
            <button type="button" onClick={handleSave} disabled={!canSave}>
              写入 Spike 数据目录
            </button>
          </section>
        </div>

        <section className="policy">
          <h2>密钥策略</h2>
          <p>{probe?.settingsPolicy ?? "真实 API Key 不进入这个 Spike 页面；最终方案只允许 Rust command 返回脱敏元数据。"}</p>
        </section>
      </section>
    </main>
  );
}
