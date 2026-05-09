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
    let config_paths = [
        std::path::PathBuf::from("config.json"),
        std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("config.json"),
    ];
    for path in &config_paths {
        if let Ok(content) = std::fs::read_to_string(path) {
            if let Ok(config) = serde_json::from_str::<AppConfig>(&content) {
                log::info!("Loaded API key from {}", path.display());
                return config.deepseek_api_key;
            }
        }
    }
    log::error!("No config.json found! Set DEEPSEEK_API_KEY env var as fallback.");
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
        "chat_completion: {} messages, model={}",
        request.messages.len(),
        request.model
    );

    let deepseek_messages: Vec<DeepSeekMessage> = request
        .messages
        .into_iter()
        .map(|m| DeepSeekMessage {
            role: m.role,
            content: m.content,
        })
        .collect();

    let api_request = DeepSeekRequest {
        model: request.model,
        messages: deepseek_messages,
        stream: false,
    };

    let response = client
        .post("https://api.deepseek.com/chat/completions")
        .header("Authorization", format!("Bearer {}", api_key))
        .header("Content-Type", "application/json")
        .json(&api_request)
        .send()
        .await
        .map_err(|e| format!("HTTP error: {}", e))?;

    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(format!("API {}: {}", status, body));
    }

    let text = response
        .text()
        .await
        .map_err(|e| format!("Read error: {}", e))?;
    let data: DeepSeekResponse =
        serde_json::from_str(&text).map_err(|e| format!("Parse error: {}", e))?;

    let content = data
        .choices
        .first()
        .and_then(|c| c.message.as_ref())
        .map(|m| m.content.clone())
        .unwrap_or_else(|| "No response".to_string());

    log::info!("Got response: {} chars", content.len());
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

    log::info!(
        "chat_completion_stream: {} messages, model={}",
        request.messages.len(),
        request.model
    );

    let deepseek_messages: Vec<DeepSeekMessage> = request
        .messages
        .into_iter()
        .map(|m| DeepSeekMessage {
            role: m.role,
            content: m.content,
        })
        .collect();

    let api_request = DeepSeekRequest {
        model: request.model,
        messages: deepseek_messages,
        stream: true,
    };

    let response = client
        .post("https://api.deepseek.com/chat/completions")
        .header("Authorization", format!("Bearer {}", api_key))
        .header("Content-Type", "application/json")
        .json(&api_request)
        .send()
        .await
        .map_err(|e| format!("HTTP error: {}", e))?;

    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        let _ = app.emit("stream-error", body.clone());
        return Err(format!("API {}: {}", status, body));
    }

    let mut stream = response.bytes_stream();
    let mut buffer = String::new();

    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("Stream error: {}", e))?;
        buffer.push_str(&String::from_utf8_lossy(&chunk));

        while let Some(nl) = buffer.find('\n') {
            let line = buffer[..nl].trim().to_string();
            buffer = buffer[nl + 1..].to_string();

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
                if let Ok(parsed) = serde_json::from_str::<DeepSeekResponse>(data) {
                    if let Some(delta) = parsed.choices.first().and_then(|c| c.delta.as_ref()) {
                        if let Some(content) = &delta.content {
                            let _ = app.emit(
                                "stream-chunk",
                                StreamChunk {
                                    content: content.clone(),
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
