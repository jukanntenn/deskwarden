//! Secret protection layer (spec 04).
//!
//! Long-lived sensitive data in the core process (session key, master
//! password) is wrapped with DPAPI `CryptProtectMemory` so a process-memory
//! dump yields ciphertext rather than plaintext. The implementation mirrors
//! the official Bitwarden Desktop `secure_memory/src/dpapi.rs` (LENGTH|DATA|PAD
//! layout, `CRYPTPROTECTMEMORY_SAME_PROCESS`).
//!
//! # Threat model caveat
//! `SAME_PROCESS` binding means another *same-user* non-admin process still
//! cannot decrypt, but an Admin process can (per the official code's comment
//! citing slowerzs's research). This is the same posture as the official
//! client.

pub mod secret;
pub mod zero;

pub use secret::{SecretBytes, SecretString};
