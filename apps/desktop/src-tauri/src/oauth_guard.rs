/// Pure-Rust URL and OAuth callback allowlist guard (zero external deps, testable via `rustc --test`).
/// Defends against origin confusion (`CVE-2026-42184`) and unsafe external URI navigation.

pub fn is_allowed_external_url(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed
            .bytes()
            .any(|b| b <= 0x1f || b == 0x7f || b == b'\\')
    {
        return false;
    }

    if let Some(rest) = strip_scheme_ci(trimmed, "https://") {
        return !rest.is_empty() && !rest.starts_with('/') && !rest.contains('@');
    }
    if let Some(rest) = strip_scheme_ci(trimmed, "mailto:") {
        return !rest.is_empty() && rest.contains('@');
    }
    false
}

pub fn is_allowed_oauth_callback(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed
            .bytes()
            .any(|b| b <= 0x1f || b == 0x7f || b == b'\\')
    {
        return false;
    }

    if let Some(rest) = strip_scheme_ci(trimmed, "cianotes://") {
        let path = rest.split(['?', '#']).next().unwrap_or("");
        return path == "auth/callback";
    }

    if let Some(rest) = strip_scheme_ci(trimmed, "http://127.0.0.1:") {
        let before_query = rest.split(['?', '#']).next().unwrap_or("");
        if let Some((port_str, path)) = before_query.split_once('/') {
            if !port_str.is_empty()
                && port_str.bytes().all(|b| b.is_ascii_digit())
                && port_str.parse::<u16>().map(|p| p > 0).unwrap_or(false)
            {
                return path == "auth/callback";
            }
        }
    }

    false
}

fn strip_scheme_ci<'a>(input: &'a str, scheme: &str) -> Option<&'a str> {
    if input.len() < scheme.len() {
        return None;
    }
    let prefix = &input[..scheme.len()];
    if prefix.eq_ignore_ascii_case(scheme) {
        Some(&input[scheme.len()..])
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_only_https_and_mailto_external_urls() {
        assert!(is_allowed_external_url("https://accounts.google.com/o/oauth2/v2/auth"));
        assert!(is_allowed_external_url("HTTPS://example.com/study"));
        assert!(is_allowed_external_url("mailto:student@university.edu"));

        assert!(!is_allowed_external_url("http://example.com"));
        assert!(!is_allowed_external_url("javascript:alert(1)"));
        assert!(!is_allowed_external_url("file:///etc/passwd"));
        assert!(!is_allowed_external_url("data:text/html,<script>alert(1)</script>"));
        assert!(!is_allowed_external_url("cmd://run"));
        assert!(!is_allowed_external_url("https://evil.com\nX-Injected: 1"));
        assert!(!is_allowed_external_url("https://user@evil.com"));
    }

    #[test]
    fn allows_only_deep_link_and_loopback_oauth_callbacks() {
        assert!(is_allowed_oauth_callback("cianotes://auth/callback?code=abc&state=xyz"));
        assert!(is_allowed_oauth_callback("http://127.0.0.1:43123/auth/callback?code=abc"));
        assert!(is_allowed_oauth_callback("http://127.0.0.1:8080/auth/callback"));

        assert!(!is_allowed_oauth_callback("https://evil.com/auth/callback"));
        assert!(!is_allowed_oauth_callback("http://127.0.0.1:0/auth/callback"));
        assert!(!is_allowed_oauth_callback("http://127.0.0.1:8080/other"));
        assert!(!is_allowed_oauth_callback("http://127.0.0.1.evil.com:8080/auth/callback"));
        assert!(!is_allowed_oauth_callback("cianotes://evil/callback"));
        assert!(!is_allowed_oauth_callback("javascript://auth/callback"));
    }
}
