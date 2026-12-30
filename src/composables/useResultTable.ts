import { computed, ref } from "vue";
import { tableRows, type Row } from "../graph/graph";

export function useResultTable(rows: () => Row[]) {
  const table = computed(() => tableRows(rows()));
  const columns = computed(() => [
    ...new Set(table.value.flatMap((r) => Object.keys(r))),
  ]);
  const rowFilter = ref("");
  const sortBy = ref<{ field: string; descending: boolean }>();
  const collation = new Intl.Collator(undefined, { numeric: true });
  function sortColumn(field: string) {
    if (sortBy.value?.field !== field)
      sortBy.value = { field, descending: false };
    else if (!sortBy.value.descending) sortBy.value.descending = true;
    else sortBy.value = undefined;
  }
  const shownRows = computed(() => {
    const q = rowFilter.value.toLowerCase(),
      sort = sortBy.value;
    const filtered = table.value.filter(
      (row) =>
        !q || Object.values(row).some((v) => v.toLowerCase().includes(q)),
    );
    if (!sort) return filtered;
    const { field, descending } = sort;
    return filtered.sort((a, b) => {
      const av = a[field],
        bv = b[field];
      if (av === undefined || bv === undefined)
        return Number(bv !== undefined) - Number(av !== undefined);
      return (descending ? -1 : 1) * collation.compare(av, bv);
    });
  });
  function resetTable() {
    rowFilter.value = "";
    sortBy.value = undefined;
  }
  return {
    table,
    columns,
    sortBy,
    sortColumn,
    shownRows,
    rowFilter,
    resetTable,
  };
}
