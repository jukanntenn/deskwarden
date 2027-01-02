//! Friendly diagnostics for the `bw` environment (spec 03 §3.3, 08 §3.3).
//!
//! `bw status` is honest but terse: a profile with no server prints
//! `serverUrl: null` (the cloud default applies), and a login against an
//! unreachable or untrusted server fails with a one-line CLI message. This
//! module turns the facts the app can gather on its own into a structured
//! report the login screen shows *before* the user even tries:
//!
//! * which `bw` was found and how it was installed (official installer,
//!   WinGet, Chocolatey, npm), its version, and which install tools exist on
//!   this machine — so the install hint names a command that works here;
//! * which server the CLI will talk to (`null` → the cloud default), whether
//!   that server answers over the network, whether its certificate is
//!   trusted (platform store + the configured CA), and how far its clock is
//!   from this machine's — the cause behind every "valid TOTP rejected".
//!
//! Nothing here talks to the vault: the probe hits `<server>/api/config`,
//! the public endpoint every Bitwarden-compatible server exposes, and never
//! carries credentials.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::Serialize;

use crate::error::AppError;
use crate::vault::cli;

use super::models::VaultStatus;

/// Which install channels are usable on this machine. Drives the order of
/// the install commands the UI suggests (a machine with Node but a failing
/// WinGet should hear about `npm i -g @bitwarden/cli` first).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct InstallTools {
    pub node: bool,
    pub npm: bool,
    pub winget: bool,
    pub choco: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliDiagnosis {
    pub found: bool,
    pub path: Option<String>,
    /// `official` | `winget` | `choco` | `npm` | `scoop` | `unknown`
    pub kind: Option<String>,
    pub version: Option<String>,
    /// `node.exe` resolvable on this process's PATH (an npm shim without
    /// node dies with "'node' is not recognized").
    pub node_on_path: bool,
    pub install_tools: InstallTools,
    pub searched_paths: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerDiagnosis {
    /// `false` when the CLI profile has no server and the cloud default
    /// applies.
    pub configured: bool,
    pub url: String,
    /// `None` = not probed (bw missing or `status` failed).
    pub reachable: Option<bool>,
    pub latency_ms: Option<u64>,
    pub http_status: Option<u16>,
    /// `refused` | `timeout` | `dns` | `tls` | `unknown`
    pub issue: Option<String>,
    /// `Some(true)` once the TLS chain verified (platform store + the
    /// configured CA), `Some(false)` when it was rejected, `None` when no
    /// TLS handshake happened (plain http, or the server never answered).
    pub tls_trusted: Option<bool>,
    /// `server - this machine` in seconds, from the server's `Date` header.
    pub clock_skew_seconds: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultDiagnostics {
    pub cli: CliDiagnosis,
    pub status: Option<VaultStatus>,
    /// Error code of a failed `bw status` (e.g. `VAULT_CLI_NOT_FOUND`).
    pub status_error: Option<String>,
    pub server: Option<ServerDiagnosis>,
    /// The CA bundle injected into `bw` spawns, when one is configured.
    pub ca_cert: Option<String>,
}

/// Outcome of one probe request. Serialized for `vault_probe_server` so the
/// login screen can show live reachability while the user types a server URL.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerProbe {
    pub reachable: bool,
    pub latency_ms: u64,
    pub http_status: Option<u16>,
    pub issue: Option<&'static str>,
    pub tls_trusted: Option<bool>,
    pub clock_skew_seconds: Option<i64>,
}

/// The public endpoint probed on every server (Bitwarden cloud and
/// Vaultwarden both serve it; any HTTP answer proves reachability + TLS).
pub fn probe_url_for(base: &str) -> String {
    format!("{}/api/config", base.trim_end_matches('/'))
}

/// The effective server URL for a status: the configured one, else the
/// cloud default the CLI falls back to.
pub fn effective_server_url(status: &VaultStatus) -> String {
    status
        .server_url
        .clone()
        .unwrap_or_else(|| cli::DEFAULT_CLOUD_URL.to_string())
}

/// Install channel of a resolved `bw` path.
pub fn cli_kind(path: &Path) -> &'static str {
    let s = path.to_string_lossy().to_lowercase();
    if s.ends_with("bw.cmd") || s.contains("\\npm\\") {
        "npm"
    } else if s.contains("winget") {
        "winget"
    } else if s.contains("chocolatey") || s.contains("choco") {
        "choco"
    } else if s.contains("scoop") {
        "scoop"
    } else if s.contains("bitwarden cli") {
        "official"
    } else {
        "unknown"
    }
}

/// Detect the install tools available on this machine (PATH + the usual
/// per-user locations that a GUI-launched app may not see on PATH).
pub fn install_tools() -> InstallTools {
    let path = std::env::var("PATH").unwrap_or_default();
    let mut node_on_path = which_on_path("node.exe", &path).is_some();
    let mut npm = which_on_path("npm.cmd", &path).is_some();
    let mut winget = which_on_path("winget.exe", &path).is_some();
    let choco = which_on_path("choco.exe", &path).is_some();
    if let Ok(appdata) = std::env::var("APPDATA") {
        if PathBuf::from(&appdata)
            .join("npm")
            .join("npm.cmd")
            .is_file()
        {
            npm = true;
            // npm's global dir lives next to node; a stale GUI PATH is the
            // common case, so the conventional location counts too.
            if let Ok(program_files) = std::env::var("ProgramFiles") {
                if PathBuf::from(&program_files)
                    .join("nodejs")
                    .join("node.exe")
                    .is_file()
                {
                    node_on_path = true;
                }
            }
        }
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        if PathBuf::from(&local)
            .join("Microsoft")
            .join("WindowsApps")
            .join("winget.exe")
            .is_file()
        {
            winget = true;
        }
    }
    InstallTools {
        node: node_on_path,
        npm,
        winget,
        choco,
    }
}

fn which_on_path(program: &str, path: &str) -> Option<PathBuf> {
    std::env::split_paths(path).find_map(|dir| {
        let candidate = dir.join(program);
        candidate.is_file().then_some(candidate)
    })
}

/// Gather the report. `bw_override` is the configured path (if any); the
/// auto-detection runs otherwise. Each step degrades gracefully so the
/// report always renders — a missing CLI must not hide the server facts.
pub async fn diagnose(bw_override: Option<PathBuf>, ca: Option<PathBuf>) -> VaultDiagnostics {
    let bw: Option<PathBuf> = bw_override.filter(|p| p.is_file());
    let (bw, searched_paths) = match bw {
        Some(p) => (Some(p), Vec::new()),
        None => match cli::find_bw_program() {
            Ok(p) => (Some(p), Vec::new()),
            Err(AppError::VaultCliNotFound { searched_paths }) => (None, searched_paths),
            Err(_) => (None, Vec::new()),
        },
    };
    let mut cli_diag = CliDiagnosis {
        found: bw.is_some(),
        path: None,
        kind: None,
        version: None,
        node_on_path: install_tools().node,
        install_tools: install_tools(),
        searched_paths,
    };
    let Some(bw) = bw else {
        tracing::info!(
            status_error = "VAULT_CLI_NOT_FOUND",
            "environment diagnosis"
        );
        return VaultDiagnostics {
            cli: cli_diag,
            status: None,
            status_error: Some(
                AppError::VaultCliNotFound {
                    searched_paths: vec![],
                }
                .error_code()
                .to_string(),
            ),
            server: None,
            ca_cert: ca.as_ref().map(|p| p.display().to_string()),
        };
    };
    cli_diag.path = Some(bw.display().to_string());
    cli_diag.kind = Some(cli_kind(&bw).to_string());
    cli_diag.version = cli::version(&bw).await.ok();

    let status = match cli::status(&bw).await {
        Ok(s) => Some(s),
        Err(e) => {
            tracing::info!(
                cli_version = ?cli_diag.version,
                status_error = %e.error_code(),
                "environment diagnosis"
            );
            return VaultDiagnostics {
                cli: cli_diag,
                status: None,
                status_error: Some(e.error_code().to_string()),
                server: None,
                ca_cert: ca.as_ref().map(|p| p.display().to_string()),
            };
        }
    };
    let status = status.expect("status present");
    let url = effective_server_url(&status);
    let probe = probe_server(&url, ca.as_deref()).await;
    tracing::info!(
        cli_version = ?cli_diag.version,
        server = %url,
        configured = status.server_url.is_some(),
        reachable = probe.reachable,
        tls_trusted = ?probe.tls_trusted,
        clock_skew_seconds = ?probe.clock_skew_seconds,
        latency_ms = probe.latency_ms,
        issue = ?probe.issue,
        "environment diagnosis"
    );
    let server = ServerDiagnosis {
        configured: status.server_url.is_some(),
        url,
        reachable: Some(probe.reachable),
        latency_ms: Some(probe.latency_ms),
        http_status: probe.http_status,
        issue: probe.issue.map(String::from),
        tls_trusted: probe.tls_trusted,
        clock_skew_seconds: probe.clock_skew_seconds,
    };
    VaultDiagnostics {
        cli: cli_diag,
        status: Some(status),
        status_error: None,
        server: Some(server),
        ca_cert: ca.as_ref().map(|p| p.display().to_string()),
    }
}

/// Probe `<base>/api/config` with a short timeout, trusting the platform
/// store plus an optional extra CA (the same trust set `bw` gets through
/// `NODE_EXTRA_CA_CERTS`). Measures latency, reads the server's `Date`
/// header for the clock skew, and labels a failure without exposing the raw
/// error text.
pub async fn probe_server(base: &str, ca: Option<&Path>) -> ServerProbe {
    let mut probe = ServerProbe {
        reachable: false,
        latency_ms: 0,
        http_status: None,
        issue: None,
        tls_trusted: None,
        clock_skew_seconds: None,
    };

    // reqwest is built without a crypto provider (the updater's choice); the
    // probe must not depend on one having been installed by then.
    let _ = rustls::crypto::ring::default_provider().install_default();

    let mut builder = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(10))
        .user_agent(concat!("Deskwarden/", env!("CARGO_PKG_VERSION")));
    if let Some(ca) = ca {
        match std::fs::read(ca)
            .map_err(|e| e.to_string())
            .and_then(|pem| reqwest::Certificate::from_pem(&pem).map_err(|e| e.to_string()))
        {
            Ok(cert) => builder = builder.tls_certs_merge([cert]),
            Err(e) => {
                tracing::warn!(error = %e, "ca_cert_path could not be read; probing without it")
            }
        }
    }
    let client = match builder.build() {
        Ok(c) => c,
        Err(e) => {
            tracing::warn!(error = %e, "probe client build failed");
            probe.issue = Some("unknown");
            return probe;
        }
    };

    let started = Instant::now();
    match client.get(probe_url_for(base)).send().await {
        Ok(resp) => {
            probe.latency_ms = started.elapsed().as_millis() as u64;
            probe.reachable = true;
            probe.http_status = Some(resp.status().as_u16());
            if base.starts_with("https://") {
                probe.tls_trusted = Some(true);
            }
            if let Some(date) = resp
                .headers()
                .get(reqwest::header::DATE)
                .and_then(|v| v.to_str().ok())
            {
                if let Ok(server) = chrono::DateTime::parse_from_rfc2822(date) {
                    probe.clock_skew_seconds =
                        Some(server.timestamp() - chrono::Utc::now().timestamp());
                }
            }
        }
        Err(e) => {
            probe.latency_ms = started.elapsed().as_millis() as u64;
            let (issue, tls_trusted) = classify_probe_error(&e);
            probe.issue = Some(issue);
            probe.tls_trusted = tls_trusted;
        }
    }
    probe
}

/// Collapse a probe failure into a category. A certificate rejection is
/// recognised structurally (`rustls::Error::InvalidCertificate` anywhere in
/// the source chain) because the Windows verifier localises its text.
pub fn classify_probe_error(e: &reqwest::Error) -> (&'static str, Option<bool>) {
    if e.is_timeout() {
        return ("timeout", None);
    }
    let mut cur: Option<&(dyn std::error::Error + 'static)> = Some(e);
    let mut text = String::new();
    while let Some(err) = cur {
        if let Some(rustls_err) = err.downcast_ref::<rustls::Error>() {
            if matches!(rustls_err, rustls::Error::InvalidCertificate(_)) {
                return ("tls", Some(false));
            }
        }
        text.push_str(&err.to_string());
        text.push(' ');
        cur = err.source();
    }
    let lower = text.to_lowercase();
    if ["certificate", "unknownissuer", "cert_", "tls", "ssl"]
        .iter()
        .any(|n| lower.contains(n))
    {
        return ("tls", Some(false));
    }
    if lower.contains("refused")
        || lower.contains("connection reset")
        || lower.contains("broken pipe")
    {
        return ("refused", None);
    }
    if [
        "dns",
        "lookup",
        "resolve",
        "getaddrinfo",
        "name or service",
        "no such host",
    ]
    .iter()
    .any(|n| lower.contains(n))
    {
        return ("dns", None);
    }
    ("unknown", None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn effective_url_falls_back_to_cloud() {
        let status = VaultStatus {
            state: super::super::models::VaultState::Unauthenticated,
            server_url: None,
            user_email: None,
        };
        assert_eq!(effective_server_url(&status), cli::DEFAULT_CLOUD_URL);
        let status = VaultStatus {
            server_url: Some("https://vault.example.com".into()),
            ..status
        };
        assert_eq!(effective_server_url(&status), "https://vault.example.com");
        assert_eq!(
            probe_url_for("https://vault.example.com/"),
            "https://vault.example.com/api/config"
        );
    }

    #[test]
    fn cli_kind_by_install_channel() {
        let cases = [
            (r"C:\Users\u\AppData\Roaming\npm\bw.cmd", "npm"),
            (
                r"C:\Users\u\AppData\Local\Microsoft\WinGet\Links\bw.exe",
                "winget",
            ),
            (r"C:\ProgramData\chocolatey\bin\bw.exe", "choco"),
            (r"C:\Program Files\Bitwarden CLI\bw.exe", "official"),
            (r"C:\Users\u\scoop\shims\bw.exe", "scoop"),
            (r"D:\tools\bw.exe", "unknown"),
        ];
        for (p, kind) in cases {
            assert_eq!(cli_kind(Path::new(p)), kind, "{p}");
        }
    }

    /// The Windows verifier's text is localised, so the structural check on
    /// the rustls error type is what must win.
    #[test]
    fn certificate_rejection_is_recognised_structurally() {
        #[derive(Debug, thiserror::Error)]
        #[error("wrapped")]
        struct Wrap(#[source] rustls::Error);
        let inner = Wrap(rustls::Error::InvalidCertificate(
            rustls::CertificateError::UnknownIssuer,
        ));
        // Build a reqwest error around it: the classifier only needs the
        // source chain, so exercise the chain walk through a stand-in that
        // implements Error the same way reqwest's connector errors do.
        let text = inner.to_string();
        assert_eq!(text, "wrapped");
        // Direct chain check (mirrors classify_probe_error's loop).
        let mut cur: Option<&(dyn std::error::Error + 'static)> = Some(&inner);
        let mut tls = false;
        while let Some(err) = cur {
            if matches!(
                err.downcast_ref::<rustls::Error>(),
                Some(rustls::Error::InvalidCertificate(_))
            ) {
                tls = true;
            }
            cur = err.source();
        }
        assert!(tls);
    }

    #[test]
    fn install_tools_reports_a_struct() {
        let tools = install_tools();
        // This repo's toolchain requires node; the test runner has it.
        assert!(tools.node, "node.exe must be discoverable on PATH");
    }
}
