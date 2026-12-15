"use client";
import { useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
export type GridRow = Record<string, unknown>;
export function display(value: unknown) {
  return value === null || value === undefined
    ? "—"
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);
}
export default function DataGrid({
  rows,
  columns,
  selected: selectedProp,
  onSelect: onSelectProp,
  rowKey,
  onSort,
  sort,
  direction = "asc",
  empty = "No records in this view.",
  label = "Records",
  selectable = true,
  rowActions,
  actionsLabel = "Export",
}: {
  rows: GridRow[];
  actionsLabel?: string;
  rowActions?: (row: GridRow) => ReactNode;
  columns: string[];
  selected?: Set<string>;
  onSelect?: (selected: Set<string>) => void;
  rowKey?: (row: GridRow) => string;
  onSort?: (column: string) => void;
  sort?: string;
  direction?: string;
  empty?: string;
  label?: string;
  selectable?: boolean;
}) {
  const [internalSelection, setInternalSelection] = useState(new Set<string>());
  const selected = selectedProp ?? internalSelection;
  const onSelect = onSelectProp ?? setInternalSelection;
  const [filters, setFilters] = useState<Record<string, string>>({}),
    [localSort, setSort] = useState(""),
    [localDirection, setDirection] = useState(1);
  const visible = useMemo(() => {
    const result = rows.filter((row) =>
      Object.entries(filters).every(
        ([key, value]) =>
          !value ||
          display(row[key]).toLowerCase().includes(value.toLowerCase()),
      ),
    );
    if (localSort && !onSort)
      result.sort(
        (a, b) =>
          display(a[localSort]).localeCompare(
            display(b[localSort]),
            undefined,
            { numeric: true },
          ) * localDirection,
      );
    return result;
  }, [rows, filters, localSort, localDirection, onSort]);
  const key = (row: GridRow, index: number) =>
    rowKey ? rowKey(row) : String(row.id ?? row.name ?? row.table ?? index);
  const all =
    visible.length > 0 &&
    visible.every((row, index) => selected?.has(key(row, index)));
  return (
    <div className="grid-wrap">
      <div className="grid-caption">
        <span>{label}</span>
        <span>
          {visible.length.toLocaleString()} shown
          {selected?.size ? ` · ${selected.size} selected` : ""} · column
          filters apply to this loaded view
        </span>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {selectable && (
                <th className="check-cell">
                  <input
                    aria-label="Select this page"
                    type="checkbox"
                    checked={all}
                    onChange={() =>
                      onSelect(all ? new Set() : new Set(visible.map(key)))
                    }
                  />
                </th>
              )}
              {columns.map((column) => (
                <th key={column}>
                  <button
                    className="column-sort"
                    onClick={() => {
                      if (onSort) onSort(column);
                      else {
                        setDirection(
                          localSort === column ? -localDirection : 1,
                        );
                        setSort(column);
                      }
                    }}
                  >
                    {column.replaceAll("_", " ")}
                    {(sort || localSort) === column ? (
                      (onSort ? direction === "asc" : localDirection === 1) ? (
                        <ArrowUp size={13} />
                      ) : (
                        <ArrowDown size={13} />
                      )
                    ) : (
                      <ArrowUpDown size={13} />
                    )}
                  </button>
                </th>
              ))}
              {rowActions && <th>{actionsLabel}</th>}
            </tr>
            <tr className="column-filters">
              {selectable && <th />}
              {columns.map((column) => (
                <th key={column}>
                  <input
                    aria-label={`Filter ${column}`}
                    placeholder="Filter…"
                    value={filters[column] || ""}
                    onChange={(e) => {
                      setFilters({ ...filters, [column]: e.target.value });
                      onSelect?.(new Set());
                    }}
                  />
                </th>
              ))}
              {rowActions && <th />}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, index) => (
              <tr
                key={key(row, index)}
                className={selected?.has(key(row, index)) ? "selected" : ""}
              >
                {selectable && (
                  <td className="check-cell">
                    <input
                      type="checkbox"
                      aria-label={`Select record ${index + 1}`}
                      checked={selected?.has(key(row, index)) || false}
                      onChange={() => {
                        const next = new Set(selected);
                        const id = key(row, index);
                        if (next.has(id)) next.delete(id);
                        else next.add(id);
                        onSelect(next);
                      }}
                    />
                  </td>
                )}
                {columns.map((column) => (
                  <td key={column}>
                    <span title={display(row[column])}>
                      {display(row[column])}
                    </span>
                  </td>
                ))}
                {rowActions && <td>{rowActions(row)}</td>}
              </tr>
            ))}
            {!visible.length && (
              <tr>
                <td
                  colSpan={
                    columns.length + (selectable ? 1 : 0) + (rowActions ? 1 : 0)
                  }
                  className="empty-cell"
                >
                  {empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
