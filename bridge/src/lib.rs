//! Developer Cypher console and conditional edits on the host's test database.
use coordinode_core::graph::types::Value;
use coordinode_embed::{Database, db::StatementOptions};
use std::{
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::sync::Semaphore;
use tonic::{Code, Request, Response, Status};
use tonic_types::{ErrorDetails, StatusExt};

mod coordinode {
    pub mod v1 {
        pub mod common {
            tonic::include_proto!("coordinode.v1.common");
        }
    }
}
mod inspector {
    pub mod v1 {
        tonic::include_proto!("inspector.v1");
    }
}
use inspector::v1::*;
use inspector_server::{Inspector, InspectorServer};
mod edit;
#[cfg(feature = "panel")]
mod panel;
mod schema;
#[cfg(feature = "panel")]
pub use panel::mount_panel;

type Answer = Result<InspectResponse, Status>;
type Work<'a> = Box<dyn FnOnce(&Database) + Send + 'a>;
type Access = dyn Fn(Work<'_>) + Send + Sync;
pub struct Panel(Arc<Access>, Arc<Semaphore>);

pub fn service(run: impl Fn(Work<'_>) + Send + Sync + 'static) -> InspectorServer<Panel> {
    InspectorServer::new(Panel(Arc::new(run), Arc::new(Semaphore::new(1))))
        .max_decoding_message_size(65536)
}

fn failure(code: Code, reason: &str, message: impl Into<String>) -> Status {
    Status::with_error_details(
        code,
        message,
        ErrorDetails::with_error_info(reason, "inspector.v1", std::collections::HashMap::new()),
    )
}

impl Panel {
    async fn perform<T: Send + 'static>(
        &self,
        work: impl FnOnce(&Database) -> Result<T, Status> + Send + 'static,
    ) -> Result<Response<T>, Status> {
        let permit = self
            .1
            .clone()
            .acquire_owned()
            .await
            .map_err(|_| failure(Code::Unavailable, "CLOSED", "Inspector closed"))?;
        let run = self.0.clone();
        tokio::task::spawn_blocking(move || {
            let _permit = permit;
            let mut answer = None;
            run(Box::new(|db| answer = Some(work(db))));
            answer
                .ok_or_else(|| failure(Code::Internal, "NO_DATABASE", "Database unavailable"))?
                .map(Response::new)
        })
        .await
        .map_err(|e| failure(Code::Internal, "TASK_FAILED", e.to_string()))?
    }
}

#[tonic::async_trait]
impl Inspector for Panel {
    async fn inspect(
        &self,
        request: Request<InspectRequest>,
    ) -> Result<Response<InspectResponse>, Status> {
        self.perform(move |db| execute(db, request.into_inner()))
            .await
    }
    async fn explain(
        &self,
        request: Request<ExplainRequest>,
    ) -> Result<Response<Explanation>, Status> {
        self.perform(move |db| {
            db.explain_cypher(&request.into_inner().query)
                .map(|plan| Explanation { plan })
                .map_err(database_error)
        })
        .await
    }
    async fn schema(&self, _: Request<SchemaRequest>) -> Result<Response<SchemaResponse>, Status> {
        self.perform(schema::catalog).await
    }
    async fn load_node(
        &self,
        request: Request<LoadNodeRequest>,
    ) -> Result<Response<EditableNode>, Status> {
        self.perform(move |db| edit::load(db, request.into_inner().node_id))
            .await
    }
    async fn patch_node(
        &self,
        request: Request<PatchNodeRequest>,
    ) -> Result<Response<Row>, Status> {
        self.perform(move |db| edit::save(db, request.into_inner()))
            .await
    }
}

fn database_error(error: coordinode_embed::DatabaseError) -> Status {
    use coordinode_embed::DatabaseError;
    match error {
        DatabaseError::RevisionMismatch { .. } | DatabaseError::TransactionConflict { .. } => {
            failure(
                Code::Aborted,
                "NODE_CHANGED",
                "Node changed or was removed. Reload to compare before saving.",
            )
        }
        _ => failure(Code::FailedPrecondition, "QUERY_FAILED", error.to_string()),
    }
}

fn options() -> StatementOptions {
    StatementOptions {
        query_memory_limit: Some(16 * 1024 * 1024),
        deadline: Some(Instant::now() + Duration::from_secs(5)),
        ..Default::default()
    }
}
fn execute(db: &Database, request: InspectRequest) -> Answer {
    let parameters = if request.parameters.is_empty() {
        None
    } else {
        Some(
            request
                .parameters
                .into_iter()
                .map(|(k, v)| edit::bind(v).map(|value| (k, value)))
                .collect::<Result<_, _>>()?,
        )
    };
    let start = Instant::now();
    let result = db
        .execute_cypher_shared_with(&request.query, parameters, None, &options())
        .map_err(database_error)?;
    let execution_us = start.elapsed().as_micros() as u64;
    let commit_ts = result.commit_ts();
    let mut response = display(result.rows).map_err(|status| {
        if commit_ts.is_some() {
            failure(status.code(), "COMMITTED_RESULT_LIMIT", "Write committed. Result exceeds the display limit. Query the data instead of repeating the write.")
        } else {
            status
        }
    })?;
    response.commit_ts = commit_ts;
    response.execution_us = execution_us;
    Ok(response)
}

fn display(rows: Vec<std::collections::BTreeMap<String, Value>>) -> Answer {
    let limit = || {
        failure(
            Code::ResourceExhausted,
            "RESULT_LIMIT",
            "Select fewer fields or reduce LIMIT (500 rows, 4 MiB)",
        )
    };
    if rows.len() > 500 {
        return Err(limit());
    }
    let mut response = InspectResponse::default();
    let mut bytes = 0;
    for fields in rows {
        let mut row = Row::default();
        for (key, value) in fields {
            match value {
                Value::Path(path) => {
                    row.paths.insert(
                        key,
                        Path {
                            nodes: path.nodes,
                            rels: path
                                .rels
                                .into_iter()
                                .map(|hop| Hop {
                                    source: hop.source,
                                    target: hop.target,
                                    edge_type: hop.edge_type,
                                    discriminator: hop.discriminator.map(|d| format!("{d:?}")),
                                })
                                .collect(),
                        },
                    );
                }
                other => match edit::scalar(other) {
                    Ok(cell) => {
                        row.scalars.insert(key, cell);
                    }
                    Err(Value::Null) => {
                        row.fields.insert(key, "null".into());
                    }
                    Err(v) => {
                        row.fields.insert(key, format!("{v:?}"));
                    }
                },
            }
        }
        bytes += prost::Message::encoded_len(&row) + 5;
        if bytes > 4 * 1024 * 1024 {
            return Err(limit());
        }
        response.rows.push(row);
    }
    Ok(response)
}
