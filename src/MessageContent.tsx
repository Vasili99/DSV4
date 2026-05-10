import { useRef, useState, useCallback } from "react";
import hljs from "highlight.js";
import "highlight.js/styles/vs2015.css";

function renderContent(text: string) {
  const parts: Array<{
    type: "text" | "code";
    content: string;
    lang?: string;
  }> = [];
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
        return (
          <span key={i} style={{ whiteSpace: "pre-wrap" }}>
            {p.content}
          </span>
        );
      })}
    </div>
  );
}

function CopyIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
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

  const copyBtn = (
    <button className="code-copy-btn" onClick={handleCopy}>
      {copied ? (
        <>
          <CheckIcon /> Copied
        </>
      ) : (
        <>
          <CopyIcon /> Copy
        </>
      )}
    </button>
  );

  return (
    <div className="code-block">
      <div className="code-header">
        <span className="code-lang">{lang || "auto"}</span>
        {copyBtn}
      </div>
      <pre className="code-pre">
        <code ref={codeRef} dangerouslySetInnerHTML={{ __html: highlighted }} />
      </pre>
      <div className="code-footer">{copyBtn}</div>
    </div>
  );
}
