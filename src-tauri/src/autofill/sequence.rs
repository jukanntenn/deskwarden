//! The set of fill actions the overlay can trigger (spec 06 §3.2).
//!
//! The frontend sends one of these as the `action` argument to
//! `autofill_inject`. The default (configurable in settings) is
//! `UsernameThenPassword`.

use serde::Deserialize;

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AutofillAction {
    Username,
    Password,
    UsernameThenPassword,
}

impl AutofillAction {
    /// Returns `(username, password)` inclusion flags.
    pub fn includes(&self) -> (bool, bool) {
        match self {
            AutofillAction::Username => (true, false),
            AutofillAction::Password => (false, true),
            AutofillAction::UsernameThenPassword => (true, true),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deserializes_snake_case() {
        let a: AutofillAction = serde_json::from_str("\"username_then_password\"").unwrap();
        assert_eq!(a, AutofillAction::UsernameThenPassword);
        assert_eq!(a.includes(), (true, true));
    }

    #[test]
    fn username_only() {
        assert_eq!(AutofillAction::Username.includes(), (true, false));
        assert_eq!(AutofillAction::Password.includes(), (false, true));
    }
}
