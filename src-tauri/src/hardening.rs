//! Process hardening (spec 04 §3.4).
//!
//! Behind the `hardening` feature (default OFF). Calls
//! `secmem_proc::harden_process()`, which tightens the process DACL. The
//! feature is opt-in because Tauri's core process and WebView2 are separate
//! processes communicating over IPC, and tightening the core DACL could break
//! that channel (Microsoft WebView2 ACL docs warn modifying the WebView2 data
//! folder ACL can break the sandbox). Enable only after verifying IPC still
//! works on the target Windows build.

#[cfg(feature = "hardening")]
pub fn init() {
    match secmem_proc::harden_process() {
        Ok(()) => tracing::info!("process hardening applied"),
        Err(e) => tracing::warn!(error = ?e, "process hardening failed (memory may be accessible)"),
    }
}

#[cfg(not(feature = "hardening"))]
pub fn init() {
    tracing::info!("process hardening disabled (hardening feature off)");
}
