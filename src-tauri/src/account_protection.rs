use anyhow::{Context, Result};
use std::ptr::{null, null_mut};
use windows_sys::Win32::Foundation::LocalFree;
use windows_sys::Win32::Security::Cryptography::{
    CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
};

/// DPAPI uses the current Windows user (never machine scope) and has no
/// Credential Manager password-size limit. The caller persists ciphertext only.
pub(super) fn transform(input: &[u8], encrypt: bool) -> Result<Vec<u8>> {
    anyhow::ensure!(!input.is_empty(), "Faltan los datos de la cuenta.");
    let source = CRYPT_INTEGER_BLOB { cbData: input.len().try_into()?, pbData: input.as_ptr().cast_mut() };
    let mut output = CRYPT_INTEGER_BLOB::default();
    // The input is borrowed read-only for this call. On success DPAPI transfers
    // one LocalAlloc buffer to the caller; copy it before freeing it.
    unsafe {
        let ok = if encrypt {
            CryptProtectData(&source, null(), null(), null(), null(), CRYPTPROTECT_UI_FORBIDDEN, &mut output)
        } else {
            CryptUnprotectData(&source, null_mut(), null(), null(), null(), CRYPTPROTECT_UI_FORBIDDEN, &mut output)
        };
        if ok == 0 {
            return Err(std::io::Error::last_os_error()).context("Windows no pudo proteger o leer la sesión de ChatGPT");
        }
        let bytes = if output.cbData == 0 { Vec::new() } else {
            std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec()
        };
        LocalFree(output.pbData.cast());
        Ok(bytes)
    }
}
