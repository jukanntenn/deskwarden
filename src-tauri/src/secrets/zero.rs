//! zeroize helpers (spec 04 §5.1).
//!
//! Re-exports the most-used [`Zeroizing`] wrapper and provides a convenience
//! for clearing a password-bearing buffer.

pub use zeroize::Zeroizing;

/// Wipe a mutable byte slice in place. No-op sized to avoid being optimized
/// away by the compiler (the underlying [`zeroize`] crate handles this).
pub fn wipe(bytes: &mut [u8]) {
    zeroize::Zeroize::zeroize(bytes);
}
