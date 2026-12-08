import { useTable, type TableProps } from "../../../shared/a2ui/table";
import { ArrowDown, ArrowDownUp, ArrowUp } from "../icons";
import { Button } from "./button";
import { Input } from "./input";
import { WebLink } from "./web-link";

/** A table of facts in a reply. Column headers and reading order stay available at narrow widths. */
export function Table({ title, columns, cells, searchable }: TableProps) {
  const table = useTable({ columns, cells, searchable });
  if (!columns.length) return null;
  return (
    <div className="min-w-0 rounded-settings border border-divider">
      {searchable && (
        <div className="p-2">
          <Input type="search" aria-label={title ? `Search ${title}` : "Search table"} placeholder="Search table" value={table.query} onValueChange={table.search} />
        </div>
      )}
      <div className="overflow-x-auto rounded-settings">
        <table className="w-full border-collapse text-start text-sm">
          {title && <caption className="px-3 py-2 text-start font-medium">{title}</caption>}
          <thead className="bg-fill-subtle text-muted-foreground">
            <tr>{columns.map(({ key, label, sortable }, column) => {
              const direction = table.sort?.key === key ? table.sort.direction : undefined;
              const Icon = direction === "ascending" ? ArrowUp : direction === "descending" ? ArrowDown : ArrowDownUp;
              return (
                <th key={column} scope="col" aria-sort={direction} className="px-3 py-2 text-start font-medium">
                  {sortable ? (
                    <Button size="inline" variant="ghost" aria-label={`Sort by ${label}`} onClick={() => table.order(key)}>
                      {label}<Icon className="size-3.5" />
                    </Button>
                  ) : label}
                </th>
              );
            })}</tr>
          </thead>
          <tbody>
            {table.rows.map((row, index) => (
              <tr key={index} className="border-t border-divider">
                {row.map((cell, column) => <td key={column} className="px-3 py-2 align-top wrap-anywhere"><WebLink text={cell.text} href={cell.href} /></td>)}
              </tr>
            ))}
            {searchable && !table.rows.length && (
              <tr><td colSpan={columns.length} className="px-3 py-2 text-muted-foreground"><span role="status">No matching rows</span></td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
