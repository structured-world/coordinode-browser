use super::coordinode::v1::common::{PropertyValue, Timestamp, property_value::Value as Scalar};
use super::{
    Code, Database, EditableNode, PatchNodeRequest, Row, Status, TypeResolver, database_error,
    display, failure, options,
};
use coordinode_core::graph::{node::NodeId, types::Value};
use std::collections::{BTreeMap, HashMap};

fn parameters(id: u64) -> Result<HashMap<String, Value>, Status> {
    let id = i64::try_from(id)
        .map_err(|_| failure(Code::InvalidArgument, "NODE_ID", "Invalid Cypher node ID"))?;
    Ok(HashMap::from([("node".to_owned(), Value::Int(id))]))
}

pub(super) fn load(db: &Database, id: u64) -> Result<EditableNode, Status> {
    let (mut result, hold) = db
        .execute_cypher_shared_held(
            "MATCH (n) WHERE id(n) = $node RETURN properties(n) AS attrs",
            Some(parameters(id)?),
            None,
            &options(),
        )
        .map_err(database_error)?;
    let Some(Value::Map(fields)) = result.rows.pop().and_then(|mut row| row.remove("attrs")) else {
        return Err(failure(Code::NotFound, "NO_NODE", "Node no longer exists"));
    };
    let revision = db
        .node_version_held(&hold, NodeId::from_raw(id))
        .map_err(database_error)?
        .filter(|&rev| rev != 0)
        .ok_or_else(|| {
            failure(
                Code::FailedPrecondition,
                "NO_REVISION",
                "No committed node version",
            )
        })?;
    let properties = fields
        .into_iter()
        .filter_map(|(key, value)| scalar(value).ok().map(|v| (key, v)))
        .collect();
    Ok(EditableNode {
        revision: revision.to_be_bytes().to_vec(),
        properties,
    })
}

pub(super) fn save(
    db: &Database,
    request: PatchNodeRequest,
    resolve: Option<TypeResolver>,
) -> Result<Row, Status> {
    let invalid = || {
        failure(
            Code::InvalidArgument,
            "INVALID_PATCH",
            "Change existing scalar properties without changing their type",
        )
    };
    if request.changes.is_empty() {
        return Err(invalid());
    }
    let id = request.node_id;
    let version = u64::from_be_bytes(request.revision.try_into().map_err(|_| invalid())?);
    let mut params = parameters(id)?;
    let mut changes = BTreeMap::new();
    for (name, cell) in request.changes {
        let value = bind(cell)?;
        changes.insert(name, value);
    }
    let opts = options();
    let tx = db.begin_transaction().map_err(database_error)?;
    // A failed statement ends the transaction. Local validation failures need explicit rollback.
    let mut rows = db
        .execute_in_transaction_with(
            tx,
            "MATCH (n) WHERE id(n) = $node RETURN properties(n) AS attrs",
            Some(params.clone()),
            &opts,
        )
        .map_err(database_error)?;
    let valid = match rows.pop().and_then(|mut row| row.remove("attrs")) {
        Some(Value::Map(fields)) => changes.iter().all(|(k, v)| {
            fields
                .get(k)
                .is_some_and(|old| core::mem::discriminant(old) == core::mem::discriminant(v))
        }),
        _ => false,
    };
    if !valid || version == 0 {
        db.rollback_transaction(tx).map_err(database_error)?;
        return Err(invalid());
    }
    if let Err(e) = db.expect_node_version(tx, NodeId::from_raw(id), Some(version)) {
        db.rollback_transaction(tx).map_err(database_error)?;
        return Err(database_error(e));
    }
    params.insert("patch".into(), Value::Map(changes));
    let rows = db
        .execute_in_transaction_with(
            tx,
            "MATCH (n) WHERE id(n) = $node SET n += $patch RETURN n",
            Some(params),
            &opts,
        )
        .map_err(database_error)?;
    let row = display(rows, resolve).and_then(|mut result| result.rows.pop().ok_or_else(invalid));
    match row {
        Ok(row) => {
            db.commit_transaction(tx).map_err(database_error)?;
            Ok(row)
        }
        Err(e) => {
            db.rollback_transaction(tx).map_err(database_error)?;
            Err(e)
        }
    }
}

pub(super) fn scalar(value: Value) -> Result<PropertyValue, Value> {
    let scalar = match value {
        Value::String(s) => Scalar::StringValue(s),
        Value::Int(n) => Scalar::IntValue(n),
        Value::Float(x) => Scalar::FloatValue(x),
        Value::Bool(b) => Scalar::BoolValue(b),
        Value::Timestamp(unix_micros) => Scalar::TimestampValue(Timestamp { unix_micros }),
        other => return Err(other),
    };

    Ok(PropertyValue {
        value: Some(scalar),
    })
}

pub(super) fn bind(cell: PropertyValue) -> Result<Value, Status> {
    let invalid = || {
        failure(
            Code::InvalidArgument,
            "INVALID_SCALAR",
            "Expected a finite scalar parameter",
        )
    };
    let value = match cell.value.ok_or_else(invalid)? {
        Scalar::StringValue(s) => Value::String(s),
        Scalar::IntValue(n) => Value::Int(n),
        Scalar::FloatValue(x) if x.is_finite() => Value::Float(x),
        Scalar::BoolValue(b) => Value::Bool(b),
        Scalar::TimestampValue(t) => Value::Timestamp(t.unix_micros),
        _ => return Err(invalid()),
    };

    Ok(value)
}
