//! Project access is scoped to directories chosen through the native picker.
use std::{
    collections::HashSet,
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri_plugin_dialog::DialogExt;

#[derive(Default)]
struct Roots(Mutex<HashSet<PathBuf>>);

#[tauri::command]
async fn choose_project(
    app: tauri::AppHandle,
    roots: tauri::State<'_, Roots>,
) -> Result<Option<String>, String> {
    let Some(selected) = app.dialog().file().blocking_pick_folder() else {
        return Ok(None);
    };
    let path = selected.into_path().map_err(|e| e.to_string())?;
    let root = path.canonicalize().map_err(|e| e.to_string())?;
    let label = root.to_str().ok_or("Invalid project path")?.to_owned();
    roots.0.lock().map_err(|_| "Folder unavailable")?.insert(root);
    Ok(Some(label))
}

fn within(root: &Path, relative: &str) -> io::Result<PathBuf> {
    let mut path = root.to_owned();
    for part in relative.split('/') {
        if part.is_empty() || part == "." || part == ".." || part.contains(['\\', ':'])
            || part.ends_with([' ', '.']) {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        path.push(part);
        match path.symlink_metadata() {
            Ok(meta) if meta.file_type().is_symlink() || !path.canonicalize()?.starts_with(root) =>
                return Err(io::ErrorKind::PermissionDenied.into()),
            Err(e) if e.kind()!=io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
    }
    Ok(path)
}

fn load(path: &Path) -> io::Result<Option<String>> {
    match fs::read_to_string(path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind()==io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

fn operate(root:&Path, relative:&str, action:&str, text:Option<String>, expected:Option<String>)
    -> io::Result<Option<String>> {
    let path = within(root, relative)?;
    if action=="mkdir" {
        if !path.is_dir() { fs::create_dir(&path)?; }
        return Ok(None);
    }
    if action=="rmdir" {
        if path.is_dir() && fs::read_dir(&path)?.next().is_none() { fs::remove_dir(&path)?; }
        return Ok(None);
    }
    if relative!="Ligate.project.json" && relative.rsplit('/').next()!=Some("Primers.csv")
        && !relative.ends_with(".ligate") && !relative.ends_with(".ligatenote") {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    if action=="stamp" {
        return match fs::metadata(&path) {
            Ok(info) => Ok(Some(format!("{:?}-{}",info.modified()?,info.len()))),
            Err(e) if e.kind()==io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e),
        };
    }
    let current = load(&path)?;
    if action=="read" { return Ok(current); }
    if current!=expected {
        return Err(io::Error::new(io::ErrorKind::AlreadyExists,"File already exists or changed outside Ligate"));
    }
    if action=="remove" && current.is_some() && relative!="Ligate.project.json" {
        fs::remove_file(path)?;
    } else if action=="write" {
        let content = text.ok_or_else(|| io::Error::from(io::ErrorKind::InvalidInput))?;
        let temp = path.with_extension(format!("ligate-{}.tmp",std::process::id()));
        let mut file=OpenOptions::new().write(true).create_new(true).open(&temp)?;
        let result=(|| -> io::Result<()> {
            file.write_all(content.as_bytes())?;
            file.sync_all()?;
            drop(file);
            if expected.is_none() {
                fs::hard_link(&temp,&path)?;
                fs::remove_file(&temp)?;
            } else {
                fs::rename(&temp,&path)?;
            }
            Ok(())
        })();
        if result.is_err() { let _=fs::remove_file(&temp); }
        result?;
    } else {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    Ok(None)
}

#[tauri::command]
fn project_entries(roots:tauri::State<'_,Roots>, root:String, path:String)
    -> Result<Vec<(String,bool)>,String> {
    let directory=PathBuf::from(root);
    if !roots.0.lock().map_err(|_| "Folder unavailable")?.contains(&directory) {
        return Err("Choose a project folder first".into());
    }
    let dir=if path.is_empty() { directory } else {
        within(&directory,&path).map_err(|e|e.to_string())?
    };
    let mut entries=Vec::new();
    for entry in fs::read_dir(dir).map_err(|e|e.to_string())? {
        let entry=entry.map_err(|e|e.to_string())?;
        let kind=entry.file_type().map_err(|e|e.to_string())?;
        if kind.is_symlink() { continue; }
        entries.push((entry.file_name().to_string_lossy().into_owned(),kind.is_dir()));
    }
    Ok(entries)
}

#[tauri::command]
fn project_file(roots:tauri::State<'_,Roots>, root:String, action:String, path:String,
    text:Option<String>, expected:Option<String>) -> Result<Option<String>,String> {
    let allowed=roots.0.lock().map_err(|_| "Folder unavailable")?;
    let directory=PathBuf::from(root);
    if !allowed.contains(&directory) { return Err("Choose a project folder first".into()); }
    operate(&directory,&path,&action,text,expected).map_err(|e|format!("{path}: {e}"))
}

#[tauri::command]
fn reveal_record(roots:tauri::State<'_,Roots>, root:String, path:String) -> Result<(),String> {
    let directory=PathBuf::from(root);
    if !roots.0.lock().map_err(|_| "Folder unavailable")?.contains(&directory) {
        return Err("Choose a project folder first".into());
    }
    let target=within(&directory,&path).map_err(|e|e.to_string())?;
    if !target.exists() {return Err("Missing file".into());}
    #[cfg(target_os="macos")]
    let result=std::process::Command::new("/usr/bin/open").arg("-R").arg(&target).spawn();
    #[cfg(target_os="windows")]
    let result=std::process::Command::new("explorer.exe").arg("/select,").arg(&target).spawn();
    #[cfg(not(any(target_os="windows",target_os="macos")))]
    let result=std::process::Command::new("xdg-open").arg(target.parent().unwrap_or(&directory)).spawn();
    result.map(|_|()).map_err(|e|e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Roots::default())
        .invoke_handler(tauri::generate_handler![choose_project,project_entries,project_file,reveal_record])
        .run(tauri::generate_context!())
        .expect("error while running Ligate");
}
