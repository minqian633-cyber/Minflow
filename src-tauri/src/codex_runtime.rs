use serde::Serialize;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

const VERSION_TIMEOUT_MS: u64 = 6_000;
const WINDOWS_CODEX_EXECUTABLE_EXTENSIONS: [&str; 4] = [".cmd", ".exe", ".bat", ".com"];

#[derive(Debug)]
struct CommandOutput {
    code: i32,
    stdout: String,
    stderr: String,
}

#[derive(Debug)]
struct ResolvedCodexPath {
    path: String,
    search_path: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexSidecarInfo {
    pub found: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub error: Option<String>,
}

fn env_value(name: &str) -> Option<String> {
    env::var_os(name).map(|value| value.to_string_lossy().to_string())
}

fn path_delimiter() -> &'static str {
    if cfg!(windows) {
        ";"
    } else {
        ":"
    }
}

fn add_path_entries(parts: &mut Vec<String>, value: Option<String>) {
    if let Some(value) = value {
        for item in value.split(path_delimiter()) {
            let item = item.trim();
            if !item.is_empty() && !parts.iter().any(|existing| existing == item) {
                parts.push(item.to_string());
            }
        }
    }
}

fn path_parts() -> Vec<String> {
    let mut parts = Vec::new();

    if cfg!(windows) {
        for root in [env_value("ProgramFiles"), env_value("ProgramFiles(x86)")]
            .into_iter()
            .flatten()
        {
            let node_path = PathBuf::from(root).join("nodejs");
            let node_path = node_path.to_string_lossy().to_string();
            if !parts.iter().any(|existing| existing == &node_path) {
                parts.push(node_path);
            }
        }
        add_path_entries(&mut parts, env_value("PATH"));
        add_path_entries(&mut parts, env_value("Path"));
    } else {
        for dir in [
            "/opt/homebrew/bin",
            "/opt/homebrew/sbin",
            "/usr/local/bin",
            "/usr/local/sbin",
            "/usr/bin",
            "/bin",
        ] {
            parts.push(dir.to_string());
        }
        add_path_entries(&mut parts, env_value("PATH"));
    }

    parts
}

fn normalize_windows_codex_path(candidate: &str) -> Option<String> {
    let clean = candidate.trim().trim_matches('"').to_string();
    if clean.is_empty() {
        return None;
    }

    let ext = Path::new(&clean)
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| format!(".{}", value.to_ascii_lowercase()))
        .unwrap_or_default();
    if WINDOWS_CODEX_EXECUTABLE_EXTENSIONS.contains(&ext.as_str()) {
        return Some(clean);
    }

    let stem = if ext == ".ps1" {
        clean.trim_end_matches(&ext).to_string()
    } else {
        clean.clone()
    };
    for executable_ext in WINDOWS_CODEX_EXECUTABLE_EXTENSIONS {
        let executable_path = format!("{stem}{executable_ext}");
        if Path::new(&executable_path).exists() {
            return Some(executable_path);
        }
    }

    if ext.is_empty() {
        None
    } else {
        Some(clean)
    }
}

fn first_windows_codex_path(output: &str) -> String {
    let candidates = output
        .lines()
        .filter_map(normalize_windows_codex_path)
        .collect::<Vec<_>>();
    candidates
        .iter()
        .find(|candidate| Path::new(candidate).exists())
        .cloned()
        .or_else(|| candidates.first().cloned())
        .unwrap_or_default()
}

fn command_with_args(file: &str, args: &[&str]) -> (String, Vec<String>) {
    let lower = file.to_ascii_lowercase();
    if cfg!(windows) && (lower.ends_with(".cmd") || lower.ends_with(".bat")) {
        let mut next_args = vec!["/d".to_string(), "/c".to_string(), file.to_string()];
        next_args.extend(args.iter().map(|value| (*value).to_string()));
        ("cmd.exe".to_string(), next_args)
    } else {
        (
            file.to_string(),
            args.iter().map(|value| (*value).to_string()).collect(),
        )
    }
}

fn run_command(file: &str, args: &[&str], search_path: &str, timeout_ms: u64) -> CommandOutput {
    let (file, args) = command_with_args(file, args);
    let mut command = Command::new(file);
    command.args(args);
    command.env("PATH", search_path);
    command.env("Path", search_path);
    command.stdin(Stdio::null());
    command.stdout(Stdio::piped());
    command.stderr(Stdio::piped());

    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            return CommandOutput {
                code: -1,
                stdout: String::new(),
                stderr: error.to_string(),
            };
        }
    };

    let started_at = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if started_at.elapsed() > Duration::from_millis(timeout_ms) => {
                let _ = child.kill();
                let _ = child.wait();
                return CommandOutput {
                    code: -1,
                    stdout: String::new(),
                    stderr: "Command timed out.".to_string(),
                };
            }
            Ok(None) => thread::sleep(Duration::from_millis(25)),
            Err(error) => {
                let _ = child.kill();
                return CommandOutput {
                    code: -1,
                    stdout: String::new(),
                    stderr: error.to_string(),
                };
            }
        }
    }

    match child.wait_with_output() {
        Ok(output) => CommandOutput {
            code: output.status.code().unwrap_or(-1),
            stdout: String::from_utf8_lossy(&output.stdout).to_string(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
        },
        Err(error) => CommandOutput {
            code: -1,
            stdout: String::new(),
            stderr: error.to_string(),
        },
    }
}

fn resolve_codex_path() -> ResolvedCodexPath {
    let search_path = path_parts().join(path_delimiter());

    if cfg!(windows) {
        let output = run_command("where.exe", &["codex"], &search_path, VERSION_TIMEOUT_MS);
        let found = first_windows_codex_path(&output.stdout);
        if output.code == 0 && !found.is_empty() {
            return ResolvedCodexPath {
                path: found,
                search_path,
            };
        }

        let powershell_path = env_value("SystemRoot")
            .map(|root| {
                PathBuf::from(root)
                    .join("System32")
                    .join("WindowsPowerShell")
                    .join("v1.0")
                    .join("powershell.exe")
            })
            .filter(|path| path.exists())
            .map(|path| path.to_string_lossy().to_string())
            .unwrap_or_else(|| "powershell.exe".to_string());
        let powershell_output = run_command(
            &powershell_path,
            &[
                "-NoProfile",
                "-Command",
                "Get-Command codex -All -ErrorAction SilentlyContinue | ForEach-Object Source",
            ],
            &search_path,
            VERSION_TIMEOUT_MS,
        );
        let powershell_found = first_windows_codex_path(&powershell_output.stdout);
        if powershell_output.code == 0 && !powershell_found.is_empty() {
            return ResolvedCodexPath {
                path: powershell_found,
                search_path,
            };
        }
    } else {
        let output = run_command(
            "sh",
            &["-lc", "command -v codex"],
            &search_path,
            VERSION_TIMEOUT_MS,
        );
        let found = output
            .stdout
            .lines()
            .map(str::trim)
            .find(|line| !line.is_empty())
            .unwrap_or("");
        if output.code == 0 && !found.is_empty() {
            return ResolvedCodexPath {
                path: found.to_string(),
                search_path,
            };
        }
    }

    ResolvedCodexPath {
        path: "codex".to_string(),
        search_path,
    }
}

#[tauri::command]
pub fn detect_desktop_codex_sidecar() -> Result<CodexSidecarInfo, String> {
    let resolved = resolve_codex_path();
    let output = run_command(
        &resolved.path,
        &["--version"],
        &resolved.search_path,
        VERSION_TIMEOUT_MS,
    );
    let version = output.stdout.trim().to_string();
    let error = if output.code == 0 {
        String::new()
    } else {
        let message = if output.stderr.trim().is_empty() {
            output.stdout.trim()
        } else {
            output.stderr.trim()
        };
        message.to_string()
    };

    Ok(CodexSidecarInfo {
        found: output.code == 0 || resolved.path != "codex" || fs::metadata(&resolved.path).is_ok(),
        path: Some(resolved.path),
        version: if version.is_empty() {
            None
        } else {
            Some(version)
        },
        error: if error.is_empty() { None } else { Some(error) },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_windows_codex_path_candidates() {
        let normalized = normalize_windows_codex_path(r#""C:\Tools\codex.cmd""#);
        assert_eq!(normalized.as_deref(), Some(r"C:\Tools\codex.cmd"));
    }

    #[test]
    fn first_windows_codex_path_ignores_empty_lines() {
        let found = first_windows_codex_path("\r\nC:\\Tools\\codex.cmd\r\n");
        assert_eq!(found, r"C:\Tools\codex.cmd");
    }
}
