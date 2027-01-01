use super::{CatalogEntry, CatalogResponse};
use super::{Database, SchemaEntry, SchemaResponse, Status, database_error};
use std::collections::BTreeMap;

pub(super) fn definitions(db: &Database) -> Result<CatalogResponse, Status> {
    let indexes = coordinode_query::index::ops::list_index_definitions(db.engine())
        .map_err(|error| super::failure(tonic::Code::Internal, "CATALOG_READ", error.to_string()))?
        .into_iter()
        .map(|index| {
            let d = index.descriptor;
            CatalogEntry {
                name: d.name,
                label: d.label,
                properties: d.properties,
                kind: format!("{:?}", d.index_type),
                state: format!("{:?}", d.state),
            }
        })
        .collect();
    let constraints = db
        .constraints()
        .map_err(database_error)?
        .into_iter()
        .map(|entry| {
            let c = entry.constraint;
            CatalogEntry {
                name: Some(c.name),
                label: entry.label,
                properties: c.properties,
                kind: format!("{:?}", c.kind),
                state: format!("{:?}", c.state),
            }
        })
        .collect();
    Ok(CatalogResponse {
        indexes,
        constraints,
    })
}

pub(super) fn catalog(db: &Database) -> Result<SchemaResponse, Status> {
    let mut labels = BTreeMap::new();
    for schema in db.label_schemas().map_err(database_error)? {
        let name = schema.name;
        labels.insert(
            name.clone(),
            SchemaEntry {
                name,
                schema_revision: Some(schema.schema_revision),
                properties: schema.properties.keys().cloned().collect(),
                types: schema
                    .properties
                    .into_iter()
                    .map(|(key, p)| (key, p.property_type.to_string()))
                    .collect(),
                count: Some(0),
                discriminator: None,
            },
        );
    }
    for (name, count) in db.label_counts().map_err(database_error)? {
        labels
            .entry(name.clone())
            .or_insert_with(|| SchemaEntry {
                name,
                ..Default::default()
            })
            .count = Some(count);
    }
    let mut relationships = BTreeMap::new();
    for schema in db.edge_type_schemas().map_err(database_error)? {
        let discriminator = schema.discriminator().map(|d| d.column.clone());
        let name = schema.name;
        relationships.insert(
            name.clone(),
            SchemaEntry {
                name,
                schema_revision: Some(schema.schema_revision),
                properties: schema.properties.keys().cloned().collect(),
                types: schema
                    .properties
                    .into_iter()
                    .map(|(key, p)| (key, p.property_type.to_string()))
                    .collect(),
                discriminator,
                count: None,
            },
        );
    }
    for name in db.edge_type_names().map_err(database_error)? {
        relationships
            .entry(name.clone())
            .or_insert_with(|| SchemaEntry {
                name,
                ..Default::default()
            });
    }
    Ok(SchemaResponse {
        labels: labels.into_values().collect(),
        relationships: relationships.into_values().collect(),
    })
}
