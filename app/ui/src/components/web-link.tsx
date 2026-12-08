/** A link in a widget follows the application's usual chat link routing. */
export function WebLink({ href, text }: { href?: string; text: string }) {
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" className="rounded-control text-link underline-offset-link wrap-anywhere hover:underline focus-visible:focus-ring">
      {text || href}
    </a>
  ) : <span>{text}</span>;
}
