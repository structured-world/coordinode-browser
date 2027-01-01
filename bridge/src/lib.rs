//! Developer Cypher console and conditional edits on the host's test database.
use coordinode_core::graph::types::Value;
use coordinode_embed::{Database, db::StatementOptions};
use std::{
    collections::BTreeMap,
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
pub use inspector::v1::NodeType;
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
type TypeResolver = fn(ProjectedNode<'_>) -> Option<NodeType>;

/// A node in a query result, scoped to its own projected columns.
pub struct ProjectedNode<'a> {
    pub label: &'a str,
    variable: &'a str,
    fields: &'a BTreeMap<String, Value>,
}

impl ProjectedNode<'_> {
    fn property(&self, key: &str) -> Option<&Value> {
        self.fields.get(&format!("{}.{key}", self.variable))
    }

    pub fn text(&self, key: &str) -> Option<&str> {
        match self.property(key)? {
            Value::String(value) => Some(value),
            _ => None,
        }
    }

    pub fn integer(&self, key: &str) -> Option<i64> {
        match self.property(key)? {
            Value::Int(value) => Some(*value),
            _ => None,
        }
    }
}

pub struct Panel {
    access: AccessMode,
    run: Arc<Access>,
    gate: Arc<Semaphore>,
    resolve: Option<TypeResolver>,
}
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum AccessMode {
    ReadOnly,
    ReadWrite,
}

/// Bind the inspector to the access granted by the authenticated host.
pub fn service_with_access(
    run: impl Fn(Work<'_>) + Send + Sync + 'static,
    access: AccessMode,
    resolve: Option<TypeResolver>,
) -> InspectorServer<Panel> {
    inspector_service(Arc::new(run), resolve, access)
}

pub fn service(run: impl Fn(Work<'_>) + Send + Sync + 'static) -> InspectorServer<Panel> {
    inspector_service(Arc::new(run), None, AccessMode::ReadWrite)
}

/// Resolve application types from the same projected values as the displayed row.
pub fn service_with_node_types(
    run: impl Fn(Work<'_>) + Send + Sync + 'static,
    resolve: TypeResolver,
) -> InspectorServer<Panel> {
    inspector_service(Arc::new(run), Some(resolve), AccessMode::ReadWrite)
}

fn inspector_service(
    run: Arc<Access>,
    resolve: Option<TypeResolver>,
    access: AccessMode,
) -> InspectorServer<Panel> {
    InspectorServer::new(Panel {
        access,
        run,
        gate: Arc::new(Semaphore::new(1)),
        resolve,
    })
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
            .gate
            .clone()
            .acquire_owned()
            .await
            .map_err(|_| failure(Code::Unavailable, "CLOSED", "Inspector closed"))?;
        let run = self.run.clone();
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

// A sibling origin must not drive the inspector using the developer's browser.
// Native clients do not send Fetch Metadata. Host access controls still apply.
fn check_origin<T>(request: &Request<T>) -> Result<(), Status> {
    if request
        .metadata()
        .get("sec-fetch-site")
        .is_some_and(|site| site != "same-origin")
    {
        return Err(failure(
            Code::PermissionDenied,
            "CROSS_ORIGIN",
            "Open the inspector on the host origin",
        ));
    }
    Ok(())
}

#[tonic::async_trait]
impl Inspector for Panel {
    async fn storage(
        &self,
        request: Request<SchemaRequest>,
    ) -> Result<Response<StorageResponse>, Status> {
        use coordinode_core::graph::stats::StorageStats;
        check_origin(&request)?;
        self.perform(|db| {
            let stats = db.compute_stats().ok_or_else(|| {
                failure(
                    Code::Internal,
                    "STORAGE_STATS",
                    "Cannot read planner statistics",
                )
            })?;
            let approximate_disk_bytes = db
                .engine()
                .disk_space()
                .map_err(|error| failure(Code::Internal, "DISK_SPACE", error.to_string()))?;
            Ok(StorageResponse {
                approximate_disk_bytes,
                nodes: stats.total_node_count(),
                labels: stats.label_count(),
                estimated_fan_out: stats.avg_fan_out(),
            })
        })
        .await
    }
    async fn catalog(
        &self,
        request: Request<SchemaRequest>,
    ) -> Result<Response<CatalogResponse>, Status> {
        check_origin(&request)?;
        self.perform(schema::definitions).await
    }
    async fn inspect(
        &self,
        request: Request<InspectRequest>,
    ) -> Result<Response<InspectResponse>, Status> {
        check_origin(&request)?;
        let resolve = self.resolve;
        let access = self.access;
        self.perform(move |db| {
            let req = request.into_inner();
            if access == AccessMode::ReadOnly
                && !db
                    .statement_traits(&req.query, &|_| None)
                    .is_some_and(|traits| !traits.writes)
            {
                return Err(failure(
                    Code::PermissionDenied,
                    "READ_ONLY",
                    "This inspector only accepts read statements",
                ));
            }
            execute(db, req, resolve)
        })
        .await
    }
    async fn explain(
        &self,
        request: Request<ExplainRequest>,
    ) -> Result<Response<Explanation>, Status> {
        check_origin(&request)?;
        self.perform(move |db| {
            db.explain_cypher(&request.into_inner().query)
                .map(|plan| Explanation { plan })
                .map_err(database_error)
        })
        .await
    }
    async fn schema(
        &self,
        request: Request<SchemaRequest>,
    ) -> Result<Response<SchemaResponse>, Status> {
        check_origin(&request)?;
        self.perform(schema::catalog).await
    }
    async fn load_node(
        &self,
        request: Request<LoadNodeRequest>,
    ) -> Result<Response<EditableNode>, Status> {
        check_origin(&request)?;
        self.perform(move |db| edit::load(db, request.into_inner().node_id))
            .await
    }
    async fn patch_node(
        &self,
        request: Request<PatchNodeRequest>,
    ) -> Result<Response<Row>, Status> {
        check_origin(&request)?;
        if self.access == AccessMode::ReadOnly {
            return Err(failure(
                Code::PermissionDenied,
                "READ_ONLY",
                "This inspector does not allow edits",
            ));
        }
        let resolve = self.resolve;
        self.perform(move |db| edit::save(db, request.into_inner(), resolve))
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
fn execute(db: &Database, request: InspectRequest, resolve: Option<TypeResolver>) -> Answer {
    let parameters = if request.parameters.is_empty() {
        None
    } else {
        Some(
            request
                .parameters
                .into_iter()
                .map(|(k, v)| bind_parameter(v).map(|value| (k, value)))
                .collect::<Result<_, _>>()?,
        )
    };
    let start = Instant::now();
    let result = db
        .execute_cypher_shared_with(&request.query, parameters, None, &options())
        .map_err(database_error)?;
    let execution_us = start.elapsed().as_micros() as u64;
    let commit_ts = result.commit_ts();
    let mut response = display(result.rows, resolve).map_err(|status| {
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

fn bind_parameter(cell: coordinode::v1::common::PropertyValue) -> Result<Value, Status> {
    use coordinode::v1::common::property_value::Value as Parameter;
    if let Some(Parameter::VectorValue(vector)) = cell.value {
        if vector.values.is_empty() || vector.values.iter().any(|v| !v.is_finite()) {
            return Err(failure(
                Code::InvalidArgument,
                "INVALID_VECTOR",
                "Expected a nonempty finite vector",
            ));
        }
        return Ok(Value::Vector(vector.values));
    }
    edit::bind(cell)
}

fn display(rows: Vec<BTreeMap<String, Value>>, resolve: Option<TypeResolver>) -> Answer {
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
        if let Some(resolve) = resolve {
            for (key, value) in &fields {
                let (Some(variable), Value::String(label)) =
                    (key.strip_suffix(".__label__"), value)
                else {
                    continue;
                };
                let node = ProjectedNode {
                    label,
                    variable,
                    fields: &fields,
                };
                if let Some(kind) = resolve(node)
                    && !kind.name.trim().is_empty()
                {
                    row.node_types.insert(variable.to_owned(), kind);
                }
            }
        }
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
