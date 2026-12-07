import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export function Streamdown({ children }: { children?: string }) {
  return <div className="a2-md">
    <ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown>
  </div>;
}
