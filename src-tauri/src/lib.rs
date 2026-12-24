use std::sync::Arc;
use tauri::{ipc::InvokeBody, AppHandle, State};

pub mod hardware;
pub mod session;

use hardware::service::BalanceBoardService;
use hardware::types::BoardStatus;
use session::{BalanceSession, SavedSessionSummary};

fn decode_percent_header(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((hi << 4) | lo) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

#[tauri::command]
fn get_system_status() -> String {
    "PatientBalanceAI Native Engine Active".into()
}

#[tauri::command]
async fn get_balance_board_status(
    service: State<'_, Arc<BalanceBoardService>>,
) -> Result<BoardStatus, String> {
    Ok(service.get_status().await)
}

#[tauri::command]
async fn scan_and_connect_balance_board(
    app: AppHandle,
    service: State<'_, Arc<BalanceBoardService>>,
) -> Result<(), String> {
    let svc = service.inner().clone();
    svc.scan_and_connect(app)
        .await
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
async fn direct_hid_connect(
    app: AppHandle,
    service: State<'_, Arc<BalanceBoardService>>,
) -> Result<(), String> {
    let svc = service.inner().clone();
    svc.direct_hid_connect(app)
        .await
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
async fn disconnect_balance_board(
    app: AppHandle,
    service: State<'_, Arc<BalanceBoardService>>,
) -> Result<(), String> {
    service.disconnect(&app).await;
    Ok(())
}

#[tauri::command]
async fn tare_balance_board(service: State<'_, Arc<BalanceBoardService>>) -> Result<(), String> {
    service.tare().await;
    Ok(())
}

#[tauri::command]
async fn save_balance_session(
    app: AppHandle,
    session: BalanceSession,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || session::save_session(&app, session))
        .await
        .map_err(|e| format!("Failed to join session save task: {e}"))?
}

#[tauri::command]
async fn load_balance_session(
    app: AppHandle,
    session_id: String,
) -> Result<BalanceSession, String> {
    tokio::task::spawn_blocking(move || session::load_session(&app, &session_id))
        .await
        .map_err(|e| format!("Failed to join session load task: {e}"))?
}

#[tauri::command]
async fn list_saved_sessions(
    app: AppHandle,
) -> Result<Vec<SavedSessionSummary>, String> {
    tokio::task::spawn_blocking(move || session::list_sessions(&app))
        .await
        .map_err(|e| format!("Failed to join session list task: {e}"))?
}

#[tauri::command]
async fn save_pdf_report(
    app: AppHandle,
    filename: String,
    pdf_bytes: Vec<u8>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || session::save_pdf_report(&app, &filename, &pdf_bytes))
        .await
        .map_err(|e| format!("Failed to join PDF save task: {e}"))?
}

#[tauri::command]
async fn save_text_report(
    app: AppHandle,
    filename: String,
    contents: String,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || session::save_text_report(&app, &filename, &contents))
        .await
        .map_err(|e| format!("Failed to join text report save task: {e}"))?
}

#[tauri::command]
async fn save_download_file(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let header_name = request
        .headers()
        .get("x-filename")
        .and_then(|v| v.to_str().ok())
        .map(decode_percent_header);

    match request.body() {
        InvokeBody::Raw(bytes) => {
            let filename = header_name.ok_or_else(|| "Missing x-filename header".to_string())?;
            let data = bytes.clone();
            tokio::task::spawn_blocking(move || session::save_download_file(&filename, &data))
                .await
                .map_err(|e| format!("Failed to join download write task: {e}"))?
        }
        InvokeBody::Json(value) => {
            let filename = value
                .get("filename")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing filename in payload".to_string())?
                .to_string();
            let arr = value
                .get("fileBytes")
                .and_then(|v| v.as_array())
                .ok_or_else(|| "Missing fileBytes in payload".to_string())?;
            let mut data = Vec::with_capacity(arr.len());
            for item in arr {
                let b = item
                    .as_u64()
                    .ok_or_else(|| "Invalid byte in fileBytes".to_string())?;
                data.push(u8::try_from(b).map_err(|_| "Byte out of range".to_string())?);
            }
            tokio::task::spawn_blocking(move || session::save_download_file(&filename, &data))
                .await
                .map_err(|e| format!("Failed to join download write task: {e}"))?
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    env_logger::init();
    let service = Arc::new(BalanceBoardService::default());

    tauri::Builder::default()
        .manage(service)
        .invoke_handler(tauri::generate_handler![
            get_system_status,
            get_balance_board_status,
            scan_and_connect_balance_board,
            direct_hid_connect,
            disconnect_balance_board,
            tare_balance_board,
            save_balance_session,
            load_balance_session,
            list_saved_sessions,
            save_pdf_report,
            save_text_report,
            save_download_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running PatientBalanceAI application");
}
