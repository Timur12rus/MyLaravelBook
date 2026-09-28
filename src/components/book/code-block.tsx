"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { tokenize } from "@/lib/book/highlight";

const LANG_DOTS: Record<string, string> = {
  php: "bg-indigo-400",
  blade: "bg-rose-400",
  bash: "bg-emerald-400",
  sql: "bg-sky-400",
  dotenv: "bg-amber-400",
  json: "bg-orange-300",
  css: "bg-blue-400",
  text: "bg-slate-300",
};

const LANG_LABELS: Record<string, string> = {
  php: "PHP",
  blade: "Blade",
  bash: "Терминал",
  sql: "SQL",
  dotenv: ".env",
  json: "JSON",
  css: "CSS",
  text: "Схема",
};

export function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const [copied, setCopied] = useState(false);
  const tokens = tokenize(code, lang);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // буфер обмена недоступен (например, в незащищённом контексте) — молча игнорируем
    }
  };

  return (
    <div className="code-block my-6 overflow-hidden rounded-xl border border-slate-800 shadow-md shadow-slate-900/10">
      <div className="flex items-center justify-between border-b border-white/10 bg-white/[0.05] px-4 py-1.5">
        <span className="code-lang flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-slate-400">
          <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${LANG_DOTS[lang] ?? "bg-slate-300"}`} />
          {LANG_LABELS[lang] ?? lang}
        </span>
        <button
          type="button"
          onClick={copy}
          aria-label="Скопировать код"
          className="no-print flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/10 hover:text-slate-100"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-relaxed text-slate-200">
        <code>
          {tokens.map((tok, i) =>
            tok.type === "p" ? (
              tok.value
            ) : (
              <span key={i} className={`tk-${tok.type}`}>
                {tok.value}
              </span>
            )
          )}
        </code>
      </pre>
    </div>
  );
}
