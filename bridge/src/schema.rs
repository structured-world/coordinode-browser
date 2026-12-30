use super::{Database, SchemaEntry, SchemaResponse, Status, database_error};
use std::collections::BTreeMap;

pub(super) fn catalog(db: &Database) -> Result<SchemaResponse, Status> {
    let mut labels: BTreeMap<String, _> = db
        .label_schemas()
        .map_err(database_error)?
        .into_iter()
        .map(|s| (s.name, s.properties.into_keys().collect()))
        .collect();
    let counts = db.label_counts().map_err(database_error)?;
    for name in counts.keys() {
        labels.entry(name.clone()).or_default();
    }
    let mut types: BTreeMap<String, _> = db
        .edge_type_schemas()
        .map_err(database_error)?
        .into_iter()
        .map(|s| {
            let key = s.discriminator().map(|d| d.column.clone());
            (s.name, (s.properties.into_keys().collect(), key))
        })
        .collect();
    for name in db.edge_type_names().map_err(database_error)? {
        types.entry(name).or_default();
    }
    Ok(SchemaResponse {
        labels: labels
            .into_iter()
            .map(|(name, properties)| SchemaEntry {
                count: Some(counts.get(&name).copied().unwrap_or(0)),
                discriminator: None,
                name,
                properties,
            })
            .collect(),
        relationships: types
            .into_iter()
            .map(|(name, (properties, discriminator))| SchemaEntry {
                name,
                properties,
                count: None,
                discriminator,
            })
            .collect(),
    })
}
