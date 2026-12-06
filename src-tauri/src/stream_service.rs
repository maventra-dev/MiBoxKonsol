// src-tauri/src/stream_service.rs — Crash-Proof Lossy-UTF8 Logcat Streamer & MP4 Screen Recording Controller
use crate::adb_engine::AdbEngine;
use crate::paths::{ensure_storage_dirs, screenshot_dir};
use chrono::Utc;
use std::process::Stdio;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::oneshot;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub struct StreamService {
    logcat_stop: Mutex<Option<oneshot::Sender<()>>>,
    record_state: Mutex<Option<(oneshot::Sender<()>, String)>>,
}

impl StreamService {
    pub fn new() -> Self {
        Self {
            logcat_stop: Mutex::new(None),
            record_state: Mutex::new(None),
        }
    }

    pub fn start_logcat<F>(&self, adb: &AdbEngine, on_lines: F) -> Result<(), String>
    where
        F: Fn(Vec<String>) + Send + 'static,
    {
        self.stop_logcat();
        let bin = adb.get_adb_path();
        let target = adb.get_target();
        if bin.is_empty() || target.is_empty() {
            return Err("Logcat akışı için önce cihaza bağlanın.".into());
        }

        let args = vec![
            "-s".to_string(),
            target,
            "logcat".to_string(),
            "-v".to_string(),
            "time".to_string(),
            "-T".to_string(),
            "200".to_string(),
        ];
        self.spawn_byte_line_stream(bin, args, on_lines)
    }

    /// Spawns a child process on Tauri's global async runtime (safe from ANY thread, never panics)
    /// and reads stdout via `read_until(b'\n')` + `from_utf8_lossy` so non-UTF-8 Android HAL bytes
    /// never break or crash the stream, while throttling emissions to ~4.5 Hz to protect WebView2.
    pub fn spawn_byte_line_stream<F>(
        &self,
        program: String,
        args: Vec<String>,
        on_lines: F,
    ) -> Result<(), String>
    where
        F: Fn(Vec<String>) + Send + 'static,
    {
        self.stop_logcat();
        let (tx, mut rx) = oneshot::channel::<()>();
        *self.logcat_stop.lock().unwrap_or_else(|e| e.into_inner()) = Some(tx);

        tauri::async_runtime::spawn(async move {
            let mut cmd = Command::new(&program);
            cmd.args(&args)
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .kill_on_drop(true);
            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);

            let Ok(mut child) = cmd.spawn() else {
                return;
            };
            let Some(stdout) = child.stdout.take() else {
                let _ = child.kill().await;
                return;
            };

            let mut reader = BufReader::new(stdout);
            let mut raw_line: Vec<u8> = Vec::with_capacity(512);
            let mut batch: Vec<String> = Vec::with_capacity(128);
            let mut tick = tokio::time::interval(Duration::from_millis(220));
            tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

            loop {
                tokio::select! {
                    _ = &mut rx => {
                        let _ = child.kill().await;
                        break;
                    }
                    _ = tick.tick() => {
                        if !batch.is_empty() {
                            on_lines(std::mem::take(&mut batch));
                        }
                    }
                    read_res = reader.read_until(b'\n', &mut raw_line) => {
                        match read_res {
                            Ok(0) => {
                                if !batch.is_empty() {
                                    on_lines(std::mem::take(&mut batch));
                                }
                                break;
                            }
                            Ok(_) => {
                                let text = String::from_utf8_lossy(&raw_line)
                                    .trim_end_matches(&['\r', '\n'][..])
                                    .to_string();
                                raw_line.clear();
                                if !text.trim().is_empty() {
                                    batch.push(text);
                                    // Bound burst buffer so a ringbuffer storm never floods IPC
                                    if batch.len() > 350 {
                                        let excess = batch.len() - 300;
                                        batch.drain(0..excess);
                                    }
                                }
                            }
                            Err(_) => {
                                raw_line.clear();
                                break;
                            }
                        }
                    }
                }
            }
            let _ = child.kill().await;
        });

        Ok(())
    }

    pub fn stop_logcat(&self) {
        if let Some(tx) = self.logcat_stop.lock().unwrap_or_else(|e| e.into_inner()).take() {
            let _ = tx.send(());
        }
    }

    pub async fn clear_logcat(&self, adb: &AdbEngine) -> Result<(), String> {
        adb.run_target_adb(&["logcat", "-c"], 6000, true).await?;
        Ok(())
    }

    pub fn start_screen_record(&self, adb: &AdbEngine, max_seconds: Option<u32>) -> Result<(), String> {
        let mut guard = self.record_state.lock().unwrap_or_else(|e| e.into_inner());
        if guard.is_some() {
            return Err("Ekran kaydı zaten devam ediyor.".into());
        }
        let bin = adb.get_adb_path();
        let target = adb.get_target();
        if bin.is_empty() || target.is_empty() {
            return Err("Cihaz bağlı değil.".into());
        }

        let dur = max_seconds.unwrap_or(45).clamp(5, 180);
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        let remote_path = format!("/sdcard/mibox-rec-{}.mp4", ts);
        let remote_clone = remote_path.clone();

        let (tx, rx) = oneshot::channel::<()>();
        *guard = Some((tx, remote_path));
        drop(guard);

        tauri::async_runtime::spawn(async move {
            let mut cmd = Command::new(bin);
            cmd.args([
                "-s",
                &target,
                "shell",
                "screenrecord",
                "--bit-rate",
                "6000000",
                "--time-limit",
                &dur.to_string(),
                &remote_clone,
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true);
            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);

            if let Ok(mut child) = cmd.spawn() {
                tokio::select! {
                    _ = rx => {
                        let _ = child.kill().await;
                    }
                    _ = child.wait() => {}
                }
            }
        });

        Ok(())
    }

    pub async fn stop_and_pull_screen_record(&self, adb: &AdbEngine) -> Result<String, String> {
        let state = self.record_state.lock().unwrap_or_else(|e| e.into_inner()).take();
        let Some((tx, remote)) = state else {
            return Err("Aktif ekran kaydı bulunamadı.".into());
        };
        let _ = adb
            .run_shell("pkill -INT screenrecord 2>/dev/null || killall -2 screenrecord 2>/dev/null", 5000, false)
            .await;
        tokio::time::sleep(Duration::from_millis(1200)).await;
        let _ = tx.send(());

        ensure_storage_dirs();
        let stamp = Utc::now().format("%Y-%m-%dT%H-%M-%S").to_string();
        let local_mp4 = screenshot_dir().join(format!("mibox-video-{}.mp4", stamp));
        let local_str = local_mp4.to_string_lossy().to_string();
        adb.pull_file(&remote, &local_str).await?;
        let _ = adb.delete_remote(&remote).await;
        Ok(local_str)
    }

    pub fn dispose_all(&self) {
        self.stop_logcat();
        if let Some((tx, _)) = self.record_state.lock().unwrap_or_else(|e| e.into_inner()).take() {
            let _ = tx.send(());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex as StdMutex};

    #[test]
    fn streams_lines_and_survives_sync_thread_spawn_without_panic() {
        // Call `spawn_byte_line_stream` from a plain OS thread WITHOUT an entered Tokio reactor,
        // proving `tauri::async_runtime::spawn` never panics like `tokio::spawn` did!
        let svc = Arc::new(StreamService::new());
        let collected = Arc::new(StdMutex::new(Vec::<String>::new()));
        let col_clone = collected.clone();
        let svc_clone = svc.clone();

        let handle = std::thread::spawn(move || {
            #[cfg(windows)]
            let (prog, args) = (
                "cmd.exe".to_string(),
                vec!["/C".into(), "echo E/MiBoxTest: line_one && echo W/MiBoxTest: line_two".into()],
            );
            #[cfg(not(windows))]
            let (prog, args) = (
                "sh".to_string(),
                vec!["-c".into(), "echo 'E/MiBoxTest: line_one'; echo 'W/MiBoxTest: line_two'".into()],
            );

            svc_clone
                .spawn_byte_line_stream(prog, args, move |lines| {
                    col_clone.lock().unwrap().extend(lines);
                })
                .expect("stream spawn must succeed");
        });

        handle.join().expect("calling from sync OS thread must NEVER panic");
        std::thread::sleep(Duration::from_millis(650));
        svc.stop_logcat();

        let lines = collected.lock().unwrap();
        assert!(lines.iter().any(|l| l.contains("line_one")), "got: {:?}", *lines);
        assert!(lines.iter().any(|l| l.contains("line_two")), "got: {:?}", *lines);
    }

    #[test]
    fn survives_non_utf8_bytes_and_high_volume_burst_offline() {
        let svc = Arc::new(StreamService::new());
        let collected = Arc::new(StdMutex::new(Vec::<String>::new()));
        let col_clone = collected.clone();

        // Emit raw invalid UTF-8 bytes (0xFF, 0xFE, 0x80) followed by 250 rapid lines via node stdout pipe
        let js_cmd = "process.stdout.write(Buffer.from([69,47,72,65,76,58,32,255,254,128,32,111,107,10])); for(let i=1;i<=250;i++){process.stdout.write('I/BurstTest: item_'+i+'\\n');}";
        svc.spawn_byte_line_stream(
            "node".into(),
            vec!["-e".into(), js_cmd.into()],
            move |lines| {
                col_clone.lock().unwrap().extend(lines);
            },
        )
        .expect("binary burst stream must spawn");

        std::thread::sleep(Duration::from_millis(800));
        svc.stop_logcat();

        let lines = collected.lock().unwrap();
        assert!(
            lines.iter().any(|l| l.contains("E/HAL:") && l.contains("ok")),
            "stream must survive invalid UTF-8 bytes, got {} lines",
            lines.len()
        );
        assert!(
            lines.iter().any(|l| l.contains("item_250")),
            "stream must deliver final line after burst, got {} lines",
            lines.len()
        );
    }
}
