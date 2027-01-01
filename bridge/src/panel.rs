use axum::{
    Router,
    http::{StatusCode, header::CONTENT_TYPE},
    response::Html,
    routing::get,
};
use std::path::Path;

/// Mount on a test host serving a Quasar SPA with Material Icons at its root.
/// Attach to the web router after the gRPC-Web layer, before host access checks.
pub fn mount_panel(router: Router, ui: &Path, host: &'static str) -> Router {
    let index = ui.join("index.html");
    let page = get(move || async move {
        let text = tokio::fs::read_to_string(index)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        let name = host
            .replace('&', "&amp;")
            .replace('"', "&quot;")
            .replace('<', "&lt;")
            .replace('>', "&gt;");
        let assets = format!(
            r#"<link rel="stylesheet" href="/__graph/panel.css"><script type="module" data-graph-host="{name}" src="/__graph/panel.js"></script>"#
        );
        Ok::<_, StatusCode>(Html(text.replacen("</head>", &(assets + "</head>"), 1)))
    });
    router
        .route("/", page.clone())
        .route("/index.html", page)
        .route(
            "/__graph/panel.js",
            get(async || {
                (
                    [(CONTENT_TYPE, "text/javascript")],
                    include_str!("../../dist/panel/panel.js"),
                )
            }),
        )
        .route(
            "/__graph/language.js",
            get(async || {
                (
                    [(CONTENT_TYPE, "text/javascript")],
                    include_str!("../../dist/panel/language.js"),
                )
            }),
        )
        .route(
            "/__graph/panel.css",
            get(async || {
                (
                    [(CONTENT_TYPE, "text/css")],
                    include_str!("../../dist/panel/panel.css"),
                )
            }),
        )
}
