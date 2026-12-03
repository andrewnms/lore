use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::State;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;
use tokio::sync::oneshot;

const KEYCHAIN_SERVICE: &str = "com.dru.lore";
const RUN_ALLOWED: [&str; 4] = ["ffmpeg", "gh", "git", "say"];

/// An app opened from Finder gets a bare PATH, so `claude` (a Node script)
/// would not find `node`: borrow the PATH of the person's login shell, as
/// Pin Board's engine.rs does.
struct Tools {
    path: String,
    claude: Option<PathBuf>,
}

impl Tools {
    fn detect() -> Self {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
        let path = std::process::Command::new(&shell)
            .args(["-lc", "printenv PATH"])
            .output()
            .ok()
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
            .filter(|p| !p.is_empty())
            .unwrap_or_else(|| std::env::var("PATH").unwrap_or_default());
        let home = std::env::var("HOME").unwrap_or_default();
        let claude = std::env::var("LORE_CLAUDE").ok().map(PathBuf::from).filter(|p| p.is_file()).or_else(|| {
            let known = [format!("{home}/.claude/local/claude"), format!("{home}/.local/bin/claude")];
            known.iter().map(PathBuf::from).find(|p| p.is_file()).or_else(|| on_path(&path, "claude"))
        });
        Self { path, claude }
    }

    fn find(&self, name: &str) -> PathBuf {
        on_path(&self.path, name).unwrap_or_else(|| PathBuf::from(name))
    }
}

fn on_path(path: &str, name: &str) -> Option<PathBuf> {
    path.split(':').map(|dir| Path::new(dir).join(name)).find(|candidate| candidate.is_file())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RunResult {
    code: i32,
    stdout: String,
    stderr: String,
    ms: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ClaudeInfo {
    path: Option<String>,
    version: Option<String>,
}

async fn execute(mut command: Command, stdin: Option<String>, timeout: Option<Duration>) -> Result<RunResult, String> {
    let started = Instant::now();
    command
        .stdin(if stdin.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let mut child = command.spawn().map_err(|e| e.to_string())?;
    if let (Some(text), Some(mut pipe)) = (stdin, child.stdin.take()) {
        pipe.write_all(text.as_bytes()).await.map_err(|e| e.to_string())?;
        drop(pipe);
    }
    let output = match timeout {
        Some(limit) => tokio::time::timeout(limit, child.wait_with_output())
            .await
            .map_err(|_| format!("Stopped after {} seconds", limit.as_secs()))?,
        None => child.wait_with_output().await,
    }
    .map_err(|e| e.to_string())?;
    Ok(RunResult {
        code: output.status.code().unwrap_or(-1),
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
        ms: started.elapsed().as_millis() as u64,
    })
}

/// Claude runs from an empty folder under the system temp dir, so no
/// CLAUDE.md up the tree is found, and with a clean environment, so nothing
/// from the shell that started Lore leaks into the call.
fn claude_command(tools: &Tools) -> Result<Command, String> {
    let program = tools.claude.clone().ok_or("Claude Code was not found on this Mac")?;
    let cwd = std::env::temp_dir().join("lore-ai");
    std::fs::create_dir_all(&cwd).map_err(|e| e.to_string())?;
    let mut command = Command::new(program);
    command.current_dir(cwd).env_clear().env("PATH", &tools.path).env("LANG", "en_US.UTF-8");
    for key in ["HOME", "USER", "LOGNAME", "SHELL", "TMPDIR"] {
        if let Ok(value) = std::env::var(key) {
            command.env(key, value);
        }
    }
    Ok(command)
}

#[tauri::command]
async fn claude_info(tools: State<'_, Tools>) -> Result<ClaudeInfo, String> {
    let Some(path) = tools.claude.clone() else {
        return Ok(ClaudeInfo { path: None, version: None });
    };
    let mut command = claude_command(&tools)?;
    command.arg("--version");
    let version = execute(command, None, Some(Duration::from_secs(20)))
        .await
        .ok()
        .map(|r| r.stdout.trim().to_string())
        .filter(|v| !v.is_empty());
    Ok(ClaudeInfo { path: Some(path.to_string_lossy().into_owned()), version })
}

/// Each running `claude` call by the id the window gave it. Sending on the
/// channel drops the call's future, and `kill_on_drop` kills the child.
#[derive(Default)]
struct Running(Mutex<HashMap<String, oneshot::Sender<()>>>);

#[tauri::command]
async fn claude(
    tools: State<'_, Tools>,
    running: State<'_, Running>,
    id: String,
    args: Vec<String>,
    stdin: String,
    timeout_ms: u64,
) -> Result<RunResult, String> {
    let mut command = claude_command(&tools)?;
    command.args(args);
    let (stop, stopped) = oneshot::channel();
    running.0.lock().unwrap().insert(id.clone(), stop);
    let result = tokio::select! {
        result = execute(command, Some(stdin), Some(Duration::from_millis(timeout_ms))) => result,
        _ = stopped => Err("stopped".into()),
    };
    running.0.lock().unwrap().remove(&id);
    result
}

#[tauri::command]
fn claude_stop(running: State<'_, Running>, id: String) -> bool {
    running.0.lock().unwrap().remove(&id).is_some_and(|stop| stop.send(()).is_ok())
}

#[tauri::command]
fn which(tools: State<'_, Tools>, program: String) -> Result<Option<String>, String> {
    if program != "node" {
        return Err(format!("Lore does not look for {program}"));
    }
    Ok(on_path(&tools.path, &program).map(|p| p.to_string_lossy().into_owned()))
}

#[tauri::command]
async fn run_program(
    tools: State<'_, Tools>,
    program: String,
    args: Vec<String>,
    cwd: Option<String>,
    stdin: Option<String>,
) -> Result<RunResult, String> {
    if !RUN_ALLOWED.contains(&program.as_str()) {
        return Err(format!("Lore does not run {program}"));
    }
    let mut command = Command::new(tools.find(&program));
    command.args(args).env("PATH", &tools.path);
    if let Some(dir) = cwd {
        command.current_dir(dir);
    }
    execute(command, stdin, None).await
}

fn entry(name: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYCHAIN_SERVICE, name).map_err(|e| e.to_string())
}

#[tauri::command]
fn secret_get(name: String) -> Result<Option<String>, String> {
    match entry(&name)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn secret_set(name: String, value: String) -> Result<(), String> {
    entry(&name)?.set_password(&value).map_err(|e| e.to_string())
}

#[tauri::command]
fn secret_remove(name: String) -> Result<(), String> {
    match entry(&name)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(Tools::detect())
        .manage(Running::default())
        .invoke_handler(tauri::generate_handler![
            claude_info,
            claude,
            claude_stop,
            which,
            run_program,
            secret_get,
            secret_set,
            secret_remove
        ])
        .run(tauri::generate_context!())
        .expect("error while running Lore");
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Runs the real `claude` through the same command the app uses, with the
    /// arguments the TypeScript side builds (`dev/claude-args.ts` writes them).
    #[tokio::test]
    #[ignore]
    async fn claude_answers_through_the_app_command() {
        let file = std::env::var("LORE_ARGS_FILE").expect("LORE_ARGS_FILE");
        let call: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(file).unwrap()).unwrap();
        let args: Vec<String> = serde_json::from_value(call["args"].clone()).unwrap();
        let stdin = call["stdin"].as_str().unwrap().to_string();
        let tools = Tools::detect();
        let mut command = claude_command(&tools).unwrap();
        command.args(args);
        let result = execute(command, Some(stdin), Some(Duration::from_secs(60))).await.unwrap();
        println!("code {} in {} ms: {}", result.code, result.ms, result.stdout);
        let output: serde_json::Value = serde_json::from_str(&result.stdout).unwrap();
        assert_eq!(output["is_error"], false);
        assert!(output["result"].as_str().unwrap().to_lowercase().contains("ready"));
    }
}
