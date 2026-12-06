// src-tauri/src/sanitize.rs — Privacy-Safe Log Masking & Input Validators
use once_cell::sync::Lazy;
use regex::Regex;
use std::env;

static IPV4_PORT_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?\b").unwrap());
static SERIAL_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"\b[A-Z0-9]{10,20}\b").unwrap());
static PKG_RE: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$").unwrap());
static HOST_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^[A-Za-z0-9._:-]+$").unwrap());

pub fn sanitize_text(input: &str, extra_secrets: &[String]) -> String {
    if input.is_empty() {
        return String::new();
    }
    let mut out = input.to_string();

    if let Ok(user) = env::var("USERNAME").or_else(|_| env::var("USER")) {
        let u = user.trim();
        if u.len() >= 2 {
            if let Ok(re) = Regex::new(&format!("(?i){}", regex::escape(u))) {
                out = re.replace_all(&out, "<kullanici>").to_string();
            }
        }
    }

    for sec in extra_secrets {
        let s = sec.trim();
        if s.len() >= 3 {
            if let Ok(re) = Regex::new(&format!("(?i){}", regex::escape(s))) {
                out = re.replace_all(&out, "<cihaz>").to_string();
            }
        }
    }

    out = IPV4_PORT_RE
        .replace_all(&out, |caps: &regex::Captures| {
            let m = &caps[0];
            if m == "127.0.0.1" || m == "0.0.0.0" || m == "8.8.8.8" || m == "1.1.1.1" {
                m.to_string()
            } else if m.contains(':') {
                "<yerel-ip>:<port>".to_string()
            } else {
                "<yerel-ip>".to_string()
            }
        })
        .to_string();

    out = SERIAL_RE
        .replace_all(&out, |caps: &regex::Captures| {
            let tok = &caps[0];
            if tok.chars().all(|c| c.is_ascii_uppercase()) {
                tok.to_string()
            } else {
                "<seri-no>".to_string()
            }
        })
        .to_string();

    out
}

pub fn is_valid_package_name(pkg: &str) -> bool {
    let t = pkg.trim();
    !t.is_empty() && t.len() <= 180 && !t.contains(':') && PKG_RE.is_match(t)
}

pub fn is_valid_host_or_target(target: &str) -> bool {
    let t = target.trim();
    !t.is_empty() && t.len() <= 255 && HOST_RE.is_match(t)
}
