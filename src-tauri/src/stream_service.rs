// src-tauri/src/stream_service.rs — Async Logcat Streamer & MP4 Screen Recording Controller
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

        let (tx, mut rx) = oneshot::channel::<()>();
        *self.logcat_stop.lock().unwrap() = Some(tx);

        tokio::spawn(async move {
            let mut cmd = Command::new(bin);
            cmd.args(["-s", &target, "logcat", "-v", "time"])
                .stdout(Stdio::piped())
                .stderr(Stdio::null());
            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);

            let Ok(mut child) = cmd.spawn() else {
                return;
            };
            let Some(stdout) = child.stdout.take() else {
                let _ = child.kill().await;
                return;
            };

            let mut reader = BufReader::new(stdout).lines();
            let mut batch: Vec<String> = Vec::new();
            let mut tick = tokio::time::interval(Duration::from_millis(160));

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
                    line_res = reader.next_line() => {
                        match line_res {
                            Ok(Some(line)) => {
                                if !line.trim().is_empty() {
                                    batch.push(line);
                                    if batch.len() >= 120 {
                                        on_lines(std::mem::take(&mut batch));
                                    }
                                }
                            }
                            _ => break,
                        }
                    }
                }
            }
            let _ = child.kill().await;
        });

        Ok(())
    }

    pub fn stop_logcat(&self) {
        if let Some(tx) = self.logcat_stop.lock().unwrap().take() {
            let _ = tx.send(());
        }
    }

    pub async fn clear_logcat(&self, adb: &AdbEngine) -> Result<(), String> {
        adb.run_target_adb(&["logcat", "-c"], 6000, true).await?;
        Ok(())
    }

    pub fn start_screen_record(&self, adb: &AdbEngine, max_seconds: Option<u32>) -> Result<(), String> {
        let mut guard = self.record_state.lock().unwrap();
        if guard.is_some() {
            return Err("Ekran kaydı zaten devam ediyor.".into());
        }
        let bin = adb.get_adb_path();
        let target = adb.get_target();
        if bin.is_empty() || target.is_empty() {
            return Err("Cihaz bağlı değil.".into());
        }

        let dur = max_seconds.unwrap_or(45).clamp(5, 180);
        let ts = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis();
        let remote_path = format!("/sdcard/mibox-rec-{}.mp4", ts);
        let remote_clone = remote_path.clone();

        let (tx, rx) = oneshot::channel::<()>();
        *guard = Some((tx, remote_path));

        tokio::spawn(async move {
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
            .stdout(Stdio::null())
            .stderr(Stdio::null());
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
        let state = self.record_state.lock().unwrap().take();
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
        if let Some((tx, _)) = self.record_state.lock().unwrap().take() {
            let _ = tx.send(());
        }
    }
}
