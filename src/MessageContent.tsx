import { useRef, useState, useCallback } from "react";
import hljs from "highlight.js";
import "highlight.js/styles/vs2015.css";


function renderContent(text: string) {
  const parts: Array<{ type: "text" | "code"; content: string; lang?: string }> = [];
  const regex = /```(\w*)\n([\s\S]*?)```/g;
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) {
      parts.push({ type: "text", content: text.slice(last, match.index) });
    }
    const lang = match[1] || undefined;
    const code = match[2].replace(/\n$/, "");
    parts.push({ type: "code", content: code, lang });
    last = regex.lastIndex;
  }
  if (last < text.length) {
    parts.push({ type: "text", content: text.slice(last) });
  }
  return parts;
}

export default function MessageContent({ text }: { text: string }) {
  const parts = renderContent(text);

  return (
    <div className="message-content">
      {parts.map((p, i) => {
        if (p.type === "code") {
          return <CodeBlock key={i} code={p.content} lang={p.lang} />;
        }
        return <span key={i} style={{ whiteSpace: "pre-wrap" }}>{p.content}</span>;
      })}
    </div>
  );
}

function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  const codeRef = useRef<HTMLElement>(null);

  const highlighted = lang
    ? hljs.highlight(code, { language: lang }).value
    : hljs.highlightAuto(code).value;

  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [code]);

  return (
    <div className="code-block">
      <div className="code-header">
        <span className="code-lang">{lang || "auto"}</span>
        <button className="code-copy" onClick={handleCopy}>{copied ? "✓ Copied" : "📋 Copy"}</button>
      </div>
      <pre className="code-pre"><code ref={codeRef} dangerouslySetInnerHTML={{ __html: highlighted }} /></pre>
    </div>
  );
}
