// src-tauri/src/network_service.rs — Concurrent Tokio /24 LAN ADB Discovery
use crate::models::LanHostResult;
use regex::Regex;
use std::net::UdpSocket;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::net::TcpStream;
use tokio::sync::{Mutex, Semaphore};
use tokio::time::timeout;

pub fn detect_local_subnet_prefix() -> String {
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(local_addr) = sock.local_addr() {
                let ip = local_addr.ip().to_string();
                let parts: Vec<&str> = ip.split('.').collect();
                if parts.len() == 4 && !ip.starts_with("169.254.") && ip != "127.0.0.1" {
                    return format!("{}.{}.{}.", parts[0], parts[1], parts[2]);
                }
            }
        }
    }
    "192.168.1.".to_string()
}

pub async fn scan_lan_adb_hosts(
    subnet_prefix: &str,
    from_host: u8,
    to_host: u8,
    port: u16,
) -> Result<Vec<LanHostResult>, String> {
    let trimmed = subnet_prefix.trim();
    let clean_prefix = if trimmed.ends_with('.') {
        trimmed.to_string()
    } else {
        format!("{}.", trimmed)
    };
    let re = Regex::new(r"^\d{1,3}\.\d{1,3}\.\d{1,3}\.$").unwrap();
    if !re.is_match(&clean_prefix) {
        return Err("Geçerli bir yerel ağ öneki girin (örn. 192.168.1.).".into());
    }

    let start = from_host.clamp(1, 254);
    let end = to_host.clamp(start, 254);
    let sem = Arc::new(Semaphore::new(44));
    let found = Arc::new(Mutex::new(Vec::new()));
    let mut handles = Vec::new();

    for host in start..=end {
        let ip = format!("{}{}", clean_prefix, host);
        let addr = format!("{}:{}", ip, port);
        let sem_clone = sem.clone();
        let found_clone = found.clone();
        handles.push(tauri::async_runtime::spawn(async move {
            let _permit = sem_clone.acquire().await.ok();
            let t0 = Instant::now();
            if let Ok(Ok(_stream)) = timeout(Duration::from_millis(380), TcpStream::connect(&addr)).await {
                let lat = t0.elapsed().as_millis().max(1) as u64;
                found_clone.lock().await.push(LanHostResult {
                    ip,
                    port,
                    latency_ms: lat,
                });
            }
        }));
    }

    for h in handles {
        let _ = h.await;
    }

    let mut out = found.lock().await.clone();
    out.sort_by_key(|x| x.latency_ms);
    Ok(out)
}
