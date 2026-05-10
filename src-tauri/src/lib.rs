use futures::StreamExt;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::Mutex;

#[derive(Debug, Serialize, Deserialize)]
struct AppConfig {
    deepseek_api_key: String,
}

fn load_api_key() -> String {
    // 1. Next to the running executable (for built exe)
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let p = dir.join("config.json");
            if let Ok(c) = std::fs::read_to_string(&p) {
                if let Ok(cfg) = serde_json::from_str::<AppConfig>(&c) {
                    log::info!("Loaded key from {}", p.display());
                    return cfg.deepseek_api_key;
                }
            }
        }
    }
    // 2. CARGO_MANIFEST_DIR (for cargo run / tauri dev)
    let p2 = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("config.json");
    if let Ok(c) = std::fs::read_to_string(&p2) {
        if let Ok(cfg) = serde_json::from_str::<AppConfig>(&c) {
            log::info!("Loaded key from {}", p2.display());
            return cfg.deepseek_api_key;
        }
    }
    // 3. Env var fallback
    std::env::var("DEEPSEEK_API_KEY").unwrap_or_default()
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatRequest {
    pub messages: Vec<ChatMessage>,
    pub model: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct DeepSeekMessage {
    role: String,
    content: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct DeepSeekRequest {
    model: String,
    messages: Vec<DeepSeekMessage>,
    stream: bool,
}

#[derive(Debug, Serialize, Deserialize)]
struct DeepSeekChoice {
    message: Option<DeepSeekMessage>,
    delta: Option<DeepSeekDelta>,
}

#[derive(Debug, Serialize, Deserialize)]
struct DeepSeekDelta {
    content: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
struct DeepSeekResponse {
    choices: Vec<DeepSeekChoice>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StreamChunk {
    pub content: String,
    pub done: bool,
}

pub struct AppState {
    pub client: reqwest::Client,
    pub api_key: String,
}

#[tauri::command]
async fn chat_completion(
    state: State<'_, Arc<Mutex<AppState>>>,
    request: ChatRequest,
) -> Result<String, String> {
    let (client, api_key) = {
        let s = state.lock().await;
        (s.client.clone(), s.api_key.clone())
    };

    log::info!(
        "chat_completion: {} msgs, model={}",
        request.messages.len(),
        request.model
    );

    let msgs: Vec<DeepSeekMessage> = request
        .messages
        .into_iter()
        .map(|m| DeepSeekMessage {
            role: m.role,
            content: m.content,
        })
        .collect();

    let resp = client
        .post("https://api.deepseek.com/chat/completions")
        .header("Authorization", format!("Bearer {}", api_key))
        .header("Content-Type", "application/json")
        .json(&DeepSeekRequest {
            model: request.model,
            messages: msgs,
            stream: false,
        })
        .send()
        .await
        .map_err(|e| format!("HTTP: {}", e))?;

    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("API {}: {}", status, body));
    }

    let text = resp.text().await.map_err(|e| format!("Read: {}", e))?;
    let data: DeepSeekResponse =
        serde_json::from_str(&text).map_err(|e| format!("Parse: {}", e))?;
    let content = data
        .choices
        .first()
        .and_then(|c| c.message.as_ref())
        .map(|m| m.content.clone())
        .unwrap_or_else(|| "No response".to_string());

    Ok(content)
}

#[tauri::command]
async fn chat_completion_stream(
    app: AppHandle,
    state: State<'_, Arc<Mutex<AppState>>>,
    request: ChatRequest,
) -> Result<(), String> {
    let (client, api_key) = {
        let s = state.lock().await;
        (s.client.clone(), s.api_key.clone())
    };

    let msgs: Vec<DeepSeekMessage> = request
        .messages
        .into_iter()
        .map(|m| DeepSeekMessage {
            role: m.role,
            content: m.content,
        })
        .collect();

    let resp = client
        .post("https://api.deepseek.com/chat/completions")
        .header("Authorization", format!("Bearer {}", api_key))
        .header("Content-Type", "application/json")
        .json(&DeepSeekRequest {
            model: request.model,
            messages: msgs,
            stream: true,
        })
        .send()
        .await
        .map_err(|e| format!("HTTP: {}", e))?;

    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        let _ = app.emit("stream-error", body.clone());
        return Err(format!("API {}: {}", status, body));
    }

    let mut stream = resp.bytes_stream();
    let mut buf = String::new();

    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("Stream: {}", e))?;
        buf.push_str(&String::from_utf8_lossy(&chunk));

        while let Some(nl) = buf.find('\n') {
            let line = buf[..nl].trim().to_string();
            buf = buf[nl + 1..].to_string();

            if line.is_empty() || line.starts_with(':') {
                continue;
            }
            if line == "data: [DONE]" {
                let _ = app.emit(
                    "stream-chunk",
                    StreamChunk {
                        content: String::new(),
                        done: true,
                    },
                );
                return Ok(());
            }
            if let Some(data) = line.strip_prefix("data: ") {
                if let Ok(p) = serde_json::from_str::<DeepSeekResponse>(data) {
                    if let Some(d) = p.choices.first().and_then(|c| c.delta.as_ref()) {
                        if let Some(c) = &d.content {
                            let _ = app.emit(
                                "stream-chunk",
                                StreamChunk {
                                    content: c.clone(),
                                    done: false,
                                },
                            );
                        }
                    }
                }
            }
        }
    }

    let _ = app.emit(
        "stream-chunk",
        StreamChunk {
            content: String::new(),
            done: true,
        },
    );
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let api_key = load_api_key();

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(300))
        .build()
        .expect("Failed to create HTTP client");

    let app_state = Arc::new(Mutex::new(AppState { client, api_key }));

    tauri::Builder::default()
        .manage(app_state)
        .setup(|app| {
            app.handle().plugin(
                tauri_plugin_log::Builder::default()
                    .level(log::LevelFilter::Info)
                    .build(),
            )?;
            log::info!("DeepSeek V4 Pro started");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            chat_completion,
            chat_completion_stream
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
