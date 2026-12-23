#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::path::PathBuf;
use tauri::Manager;

fn state_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("找不到应用数据目录：{e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("创建应用数据目录失败：{e}"))?;
    Ok(dir.join("state.json"))
}

/// 状态自动保存：前端把 localStorage 状态 dump 成 JSON 写到应用数据目录
#[tauri::command]
fn save_state(app: tauri::AppHandle, text: String) -> Result<(), String> {
    let path = state_path(&app)?;
    // 先写临时文件再改名，避免写一半关机损坏状态
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(|e| format!("保存状态失败：{e}"))?;
    // Windows 上 rename 不能覆盖已有文件，失败时先删旧文件再改名
    if fs::rename(&tmp, &path).is_err() {
        let _ = fs::remove_file(&path);
        fs::rename(&tmp, &path).map_err(|e| format!("保存状态失败：{e}"))?;
    }
    Ok(())
}

/// 启动读回状态；没有文件返回空字符串
#[tauri::command]
fn load_state(app: tauri::AppHandle) -> Result<String, String> {
    let path = state_path(&app)?;
    if !path.exists() {
        return Ok(String::new());
    }
    fs::read_to_string(&path).map_err(|e| format!("读取状态失败：{e}"))
}

/// 保存分类结构/导出：弹系统保存对话框直接写文件，返回保存路径（取消返回空）
#[tauri::command]
fn save_text_file(name: String, text: String) -> Result<String, String> {
    let Some(path) = rfd::FileDialog::new()
        .set_file_name(&name)
        .save_file()
    else {
        return Ok(String::new());
    };
    fs::write(&path, text).map_err(|e| format!("写入文件失败：{e}"))?;
    Ok(path.to_string_lossy().to_string())
}

/// 拖入文件读取（路径来自原生拖放事件）
#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("读取文件失败：{e}"))
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .invoke_handler(tauri::generate_handler![
            save_state,
            load_state,
            save_text_file,
            read_text_file
        ])
        .run(tauri::generate_context!())
        .expect("果果资产画布启动失败");
}
