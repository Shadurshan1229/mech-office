import { useEffect, useMemo, useState } from "react";
import { FileText, FileX } from "lucide-react";
import { Button } from "../../components/Button";
import { Segmented } from "../../components/Segmented";
import { formatJson, longestLine } from "../../lib/codeText";
import { toEngineError } from "../../lib/engine";
import { fileName } from "../../lib/format";
import { previewPicture, previewText, type PreviewFile, type TextFile } from "./api";
import { CodePreview } from "./CodePreview";
import { copyText } from "./copy";
import { MarkdownPreview } from "./MarkdownPreview";
import { Message } from "./Message";

type View = "formatted" | "original";

/** Markdown, code and plain text: the file, and a bar to choose how it looks. */
export function TextPreview({ file, onFacts }: { file: PreviewFile; onFacts: (facts: string) => void }) {
  const [content, setContent] = useState<TextFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [wrap, setWrap] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);
  const name = fileName(file.path);
  const markdown = file.kind === "markdown";

  useEffect(() => {
    let current = true;
    previewText().then(
      (text) => current && setContent(text),
      (e) => current && setError(toEngineError(e).message),
    );
    return () => {
      current = false;
    };
  }, []);

  const text = content?.text ?? "";
  const json = useMemo(() => (/\.json$/i.test(name) ? formatJson(text) : null), [name, text]);
  const longest = useMemo(() => longestLine(text), [text]);

  if (error) return <Message icon={FileX} title="This file cannot be shown" text={error} error />;
  if (!content) return <div className="flex-1 bg-bg-raised" />;
  if (!text.trim()) return <Message icon={FileText} title="This file is empty" />;

  // JSON on one long line is written for machines. Files that are already laid out stay as they are.
  const shown = view ?? (markdown || (json !== null && longest > 300) ? "formatted" : "original");
  const page = markdown && shown === "formatted";
  const code = shown === "formatted" && json !== null ? json : text;
  const wrapped = wrap ?? (markdown || longestLine(code) > 400 || /\.(txt|log)$/i.test(name));

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-px bg-border-default">
      <div className="flex shrink-0 items-center gap-2 bg-bg-base py-1 pr-1.5 pl-3">
        {(markdown || json !== null) && (
          <div className="w-56">
            <Segmented
              label="View"
              value={shown}
              options={[
                { value: "formatted", label: "Formatted" },
                { value: "original", label: markdown ? "Source" : "As saved" },
              ]}
              onChange={setView}
            />
          </div>
        )}
        {content.cut && <p className="t-body-sm m-0 text-text-secondary">Only the first 4 MB are shown.</p>}
        <span className="flex-1" />
        {!page && (
          <Button variant={wrapped ? "secondary" : "ghost"} aria-pressed={wrapped} onClick={() => setWrap(!wrapped)}>
            Wrap lines
          </Button>
        )}
        <Button variant="ghost" onClick={() => copyText(code, setCopied)}>
          {copied ? "Copied" : markdown ? "Copy source" : "Copy all"}
        </Button>
      </div>
      <div className="flex min-h-0 flex-1">
        {page ? (
          <MarkdownPreview text={text} findPicture={previewPicture} onFacts={onFacts} />
        ) : (
          <CodePreview key={shown} name={name} text={code} wrap={wrapped} onFacts={onFacts} />
        )}
      </div>
    </div>
  );
}
