/** A table of facts in a reply. Column headers and reading order stay available at narrow widths. */
export function Table({ title, headings, cells }: { title?: string; headings: readonly string[]; cells: readonly (readonly string[])[] }) {
  if (!headings.length) return null;
  return (
    <div className="min-w-0 overflow-x-auto rounded-settings border border-divider">
      <table className="w-full border-collapse text-start text-sm">
        {title && <caption className="px-3 py-2 text-start font-medium">{title}</caption>}
        <thead className="bg-fill-subtle text-muted-foreground">
          <tr>{headings.map((heading, column) => <th key={column} scope="col" className="px-3 py-2 text-start font-medium">{heading}</th>)}</tr>
        </thead>
        <tbody>
          {cells.map((row, index) => (
            <tr key={index} className="border-t border-divider">
              {row.map((value, column) => <td key={column} className="px-3 py-2 align-top wrap-anywhere">{value}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
