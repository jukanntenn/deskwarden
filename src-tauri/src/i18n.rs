//! Backend i18n for the system tray (spec 14 §3.4).
//!
//! The tray menu cannot use the frontend's react-i18next; it is built in Rust
//! and needs its own localized strings. This module loads hard-coded
//! translations for the supported languages (en, zh) and picks the system
//! language by default. Switching the language at runtime rebuilds the tray
//! menu (spec 14 §3.6 persists the choice in the store).

use std::collections::HashMap;

/// Translations for the tray menu items.
#[derive(Debug, Clone)]
pub struct TrayTranslations {
    pub show: String,
    pub lock: String,
    pub logout: String,
    pub quit: String,
}

/// Backend-side error copy. The structured `AppError` code is the primary
/// contract with the frontend; these strings exist for any backend-rendered
/// surface (future toast from Rust, etc.) and to mirror the frontend's
/// `errors` namespace (spec 14 §3.4).
#[derive(Debug, Clone)]
pub struct ErrorTranslations {
    pub two_factor_required: String,
    pub auth_failed: String,
}

/// Aggregated backend translations.
#[derive(Debug, Clone)]
pub struct Translations {
    pub tray: TrayTranslations,
    pub errors: ErrorTranslations,
}

/// Detect the system language: prefer `deskwarden-lang` from the store if set,
/// else the OS UI language, else default to English.
pub fn resolve_language(preferred: Option<&str>) -> String {
    if let Some(lang) = preferred {
        if matches!(lang, "en" | "zh") {
            return lang.to_string();
        }
    }
    let sys = get_system_language();
    if sys.starts_with("zh") {
        "zh".to_string()
    } else {
        "en".to_string()
    }
}

/// Best-effort system UI language detection on Windows.
pub fn get_system_language() -> String {
    #[cfg(windows)]
    {
        // GetUserPreferredUILanguages returns a null-separated list of
        // language tags; take the first one (e.g. "en-US", "zh-CN").
        use windows::Win32::Globalization::GetUserPreferredUILanguages;
        let mut buf: Vec<u16> = vec![0u16; 256];
        let mut num = 0u32;
        let mut size = 0u32;
        // SAFETY: `buf` is a writable buffer of `buf.len()` u16s; we pass
        // valid out-pointers for the counts.
        let ok = unsafe {
            GetUserPreferredUILanguages(
                0,
                &mut num,
                Some(windows::core::PWSTR(buf.as_mut_ptr())),
                &mut size,
            )
        };
        if ok.is_ok() && num > 0 {
            let first: String = buf
                .iter()
                .take_while(|&&c| c != 0)
                .filter_map(|&c| char::from_u32(c as u32))
                .collect();
            return first;
        }
    }
    std::env::var("LANG")
        .unwrap_or_else(|_| "en".to_string())
        .split(['_', '-'])
        .next()
        .unwrap_or("en")
        .to_string()
}

/// Load translations for `lang`. Unknown langs fall back to English.
pub fn load_translations(lang: &str) -> Translations {
    let tray_en = en_tray();
    let tray_zh = zh_tray();
    let tray_map: HashMap<&str, TrayTranslations> =
        [("en", tray_en), ("zh", tray_zh)].into_iter().collect();
    let errors_en = en_errors();
    let errors_zh = zh_errors();
    let errors_map: HashMap<&str, ErrorTranslations> =
        [("en", errors_en), ("zh", errors_zh)].into_iter().collect();
    let lang = if matches!(lang, "en" | "zh") {
        lang
    } else {
        "en"
    };
    Translations {
        tray: tray_map[lang].clone(),
        errors: errors_map[lang].clone(),
    }
}

fn en_tray() -> TrayTranslations {
    TrayTranslations {
        show: "Show".into(),
        lock: "Lock".into(),
        logout: "Log out".into(),
        quit: "Quit".into(),
    }
}

fn zh_tray() -> TrayTranslations {
    TrayTranslations {
        show: "显示".into(),
        lock: "锁定".into(),
        logout: "登出".into(),
        quit: "退出".into(),
    }
}

fn en_errors() -> ErrorTranslations {
    ErrorTranslations {
        two_factor_required: "Two-factor authentication required".into(),
        auth_failed: "Authentication failed".into(),
    }
}

fn zh_errors() -> ErrorTranslations {
    ErrorTranslations {
        two_factor_required: "需要双因素认证".into(),
        auth_failed: "认证失败".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn en_translations_present() {
        let t = load_translations("en");
        assert_eq!(t.tray.show, "Show");
        assert_eq!(t.tray.lock, "Lock");
        assert_eq!(t.tray.logout, "Log out");
        assert_eq!(t.tray.quit, "Quit");
        assert_eq!(
            t.errors.two_factor_required,
            "Two-factor authentication required"
        );
        assert_eq!(t.errors.auth_failed, "Authentication failed");
    }

    #[test]
    fn zh_translations_present() {
        let t = load_translations("zh");
        assert_eq!(t.tray.show, "显示");
        assert_eq!(t.tray.quit, "退出");
        assert_eq!(t.errors.two_factor_required, "需要双因素认证");
        assert_eq!(t.errors.auth_failed, "认证失败");
    }

    #[test]
    fn unknown_lang_falls_back_to_en() {
        let t = load_translations("fr");
        assert_eq!(t.tray.show, "Show");
    }

    #[test]
    fn resolve_language_respects_preference() {
        assert_eq!(resolve_language(Some("zh")), "zh");
        assert_eq!(resolve_language(Some("en")), "en");
        // Unknown preference is ignored; falls through to system/default.
        let r = resolve_language(Some("fr"));
        assert!(r == "en" || r == "zh", "got {r}");
    }
}
