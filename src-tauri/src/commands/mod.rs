//! Tauri command layer.
//!
//! Each domain exposes thin command wrappers here. The full handler list is
//! assembled inline via `tauri::generate_handler!` in `lib.rs` (the macro
//! expands to a concrete closure type that cannot be wrapped in `impl Fn`
//! without losing its dispatch metadata).

pub mod autofill;
pub mod overlay;
pub mod settings;
pub mod updater;
pub mod vault;
