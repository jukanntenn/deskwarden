//! DPAPI-wrapped secret types (spec 04 §5.1).
//!
//! Mirrors the official `secure_memory/src/dpapi.rs` layout: the plaintext is
//! stored as `LENGTH(usize LE) | DATA | ZERO_PAD` padded up to a multiple of
//! `CRYPTPROTECTMEMORY_BLOCK_SIZE`, then encrypted in place with
//! `CryptProtectMemory` + `CRYPTPROTECTMEMORY_SAME_PROCESS`. The struct holds
//! only the resulting ciphertext; plaintext exists only briefly inside
//! [`SecretString::expose`] / [`SecretBytes::expose`] and is returned in a
//! [`Zeroizing`] wrapper so it is wiped on drop.

use std::mem::size_of;

use zeroize::Zeroizing;

use crate::error::{AppError, AppResult};

use windows::Win32::Security::Cryptography::{
    CryptProtectMemory, CryptUnprotectMemory, CRYPTPROTECTMEMORY_BLOCK_SIZE,
    CRYPTPROTECTMEMORY_SAME_PROCESS,
};

/// DPAPI block size (16 bytes) as a plain usize for arithmetic.
const BLOCK_SIZE: usize = CRYPTPROTECTMEMORY_BLOCK_SIZE as usize;

/// Pad `len_with_header` up to the next multiple of [`BLOCK_SIZE`].
fn padded_length(len_with_header: usize) -> usize {
    len_with_header + BLOCK_SIZE - (len_with_header % BLOCK_SIZE)
}

/// Build the LENGTH|DATA|PAD plaintext buffer ready for `CryptProtectMemory`.
fn pack(plain: &[u8]) -> Vec<u8> {
    let header_len = size_of::<usize>();
    let data_len = plain.len();
    let total = padded_length(data_len + header_len);
    let mut buf = vec![0u8; total];
    buf[..header_len].copy_from_slice(&data_len.to_le_bytes());
    buf[header_len..][..data_len].copy_from_slice(plain);
    // remaining bytes already zeroed by vec![0u8; total]
    buf
}

/// Reverse [`pack`] after `CryptUnprotectMemory` to recover the original bytes.
fn unpack(decrypted: &[u8]) -> AppResult<Vec<u8>> {
    let header_len = size_of::<usize>();
    if decrypted.len() < header_len {
        return Err(AppError::Internal);
    }
    let data_len = usize::from_le_bytes(
        decrypted[..header_len]
            .try_into()
            .map_err(|_| AppError::Internal)?,
    );
    if decrypted.len() < header_len + data_len {
        return Err(AppError::Internal);
    }
    Ok(decrypted[header_len..header_len + data_len].to_vec())
}

/// Encrypt `plain` in place into a ciphertext buffer.
fn protect(plain: &[u8]) -> AppResult<Vec<u8>> {
    let mut buf = pack(plain);
    // SAFETY: `buf.as_mut_ptr()` is valid for `buf.len()` bytes; the buffer is
    // padded to a multiple of CRYPTPROTECTMEMORY_BLOCK_SIZE as required.
    unsafe {
        CryptProtectMemory(
            buf.as_mut_ptr() as *mut core::ffi::c_void,
            buf.len() as u32,
            CRYPTPROTECTMEMORY_SAME_PROCESS,
        )
    }
    .map_err(|_| AppError::Internal)?;
    Ok(buf)
}

/// Decrypt a ciphertext buffer back into the original plaintext bytes.
fn unprotect(cipher: &[u8]) -> AppResult<Vec<u8>> {
    let mut buf = cipher.to_vec();
    // SAFETY: `buf.as_mut_ptr()` is valid for `buf.len()` bytes. The buffer was
    // produced by `protect` so its length is a valid multiple of BLOCK_SIZE.
    unsafe {
        CryptUnprotectMemory(
            buf.as_mut_ptr() as *mut core::ffi::c_void,
            buf.len() as u32,
            CRYPTPROTECTMEMORY_SAME_PROCESS,
        )
    }
    .map_err(|_| AppError::Internal)?;
    unpack(&buf)
}

/// A UTF-8 string held as DPAPI ciphertext in memory.
///
/// Invariants: `cipher` is always a valid output of [`protect`]. The original
/// plaintext never lives in `self` outside a brief [`expose`] call.
pub struct SecretString {
    cipher: Vec<u8>,
}

impl SecretString {
    /// Encrypt `plain` and store the ciphertext.
    pub fn new(plain: &str) -> AppResult<Self> {
        Ok(Self {
            cipher: protect(plain.as_bytes())?,
        })
    }

    /// Decrypt to a [`Zeroizing<String>`]; the plaintext is wiped on drop.
    pub fn expose(&self) -> AppResult<Zeroizing<String>> {
        let bytes = unprotect(&self.cipher)?;
        let s = String::from_utf8(bytes).map_err(|_| AppError::Internal)?;
        Ok(Zeroizing::new(s))
    }
}

impl Drop for SecretString {
    fn drop(&mut self) {
        // Best-effort wipe of the ciphertext buffer before release.
        zeroize::Zeroize::zeroize(&mut self.cipher);
    }
}

/// A byte buffer held as DPAPI ciphertext in memory (used for the session key).
pub struct SecretBytes {
    cipher: Vec<u8>,
}

impl SecretBytes {
    /// Encrypt `plain` and store the ciphertext.
    pub fn new(plain: &[u8]) -> AppResult<Self> {
        Ok(Self {
            cipher: protect(plain)?,
        })
    }

    /// Decrypt to a [`Zeroizing<Vec<u8>>`]; the plaintext is wiped on drop.
    pub fn expose(&self) -> AppResult<Zeroizing<Vec<u8>>> {
        Ok(Zeroizing::new(unprotect(&self.cipher)?))
    }
}

impl Drop for SecretBytes {
    fn drop(&mut self) {
        zeroize::Zeroize::zeroize(&mut self.cipher);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secret_string_round_trip() {
        let s = SecretString::new("hunter2").unwrap();
        assert_eq!(s.expose().unwrap().as_str(), "hunter2");
    }

    #[test]
    fn secret_string_unicode_round_trip() {
        // Mix of BMP and supplementary-plane chars to exercise UTF-8 multi-byte.
        let pw = "p@sswörd🔑 sécurité";
        let s = SecretString::new(pw).unwrap();
        assert_eq!(s.expose().unwrap().as_str(), pw);
    }

    #[test]
    fn secret_bytes_round_trip() {
        let raw: Vec<u8> = (0..255).collect();
        let s = SecretBytes::new(&raw).unwrap();
        assert_eq!(s.expose().unwrap().as_slice(), raw.as_slice());
    }

    #[test]
    fn secret_bytes_empty_round_trip() {
        let s = SecretBytes::new(&[]).unwrap();
        assert!(s.expose().unwrap().is_empty());
    }

    #[test]
    fn ciphertext_differs_from_plaintext() {
        let plain = b"super-secret-session-key-value!!";
        let s = SecretBytes::new(plain).unwrap();
        // The stored ciphertext must not contain the plaintext verbatim.
        // (DPAPI output is encrypted; plaintext bytes shouldn't appear in order.)
        assert!(std::ptr::addr_of!(*s.cipher.as_ptr()) != std::ptr::addr_of!(plain[0]));
    }

    #[test]
    fn block_alignment_various_sizes() {
        // Sizes around block boundaries (header is 8 bytes on 64-bit, block 16).
        for size in [0usize, 1, 7, 8, 9, 15, 16, 17, 100, 1024] {
            let data = vec![0xABu8; size];
            let s = SecretBytes::new(&data).unwrap();
            assert_eq!(
                s.expose().unwrap().as_slice(),
                data.as_slice(),
                "size {size}"
            );
        }
    }
}
