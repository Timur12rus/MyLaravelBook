import { Fragment, type ReactNode } from "react";
import type { Block, Inline, ListItem } from "@/lib/book/markdown";
import { CodeBlock } from "@/components/book/code-block";

export function Markdown({ blocks }: { blocks: Block[] }) {
  return <>{blocks.map((block, i) => renderBlock(block, i, false))}</>;
}

function renderBlock(block: Block, key: React.Key, inQuote: boolean): ReactNode {
  switch (block.type) {
    case "heading": {
      const Tag = `h${block.level}` as "h1" | "h2" | "h3" | "h4";
      const cls =
        block.level === 1
          ? "mb-8 mt-2 text-3xl font-bold tracking-tight text-[hsl(213_55%_25%)] sm:text-4xl dark:text-sky-100"
          : block.level === 2
            ? "mb-4 mt-12 border-b-2 border-primary/15 pb-2 text-2xl font-bold tracking-tight text-[hsl(213_55%_25%)] dark:border-primary/25 dark:text-sky-100"
            : block.level === 3
              ? "mb-3 mt-10 text-xl font-semibold"
              : "mb-2 mt-8 text-lg font-semibold";
      return (
        <Tag key={key} className={cls}>
          {renderInline(block.children)}
        </Tag>
      );
    }

    case "paragraph":
      return (
        <p key={key} className={inQuote ? "my-2 leading-7" : "my-4 leading-7 text-foreground/85"}>
          {renderInline(block.children)}
        </p>
      );

    case "code":
      return <CodeBlock key={key} code={block.code} lang={block.lang} />;

    case "quote":
      return (
        <blockquote
          key={key}
          className="my-6 rounded-r-xl border-l-4 border-primary/60 bg-primary/[0.05] px-5 py-3"
        >
          {block.blocks.map((b, i) => renderBlock(b, `${String(key)}-${i}`, true))}
        </blockquote>
      );

    case "list":
      return renderList(block.items, block.ordered, block.start, key, false);

    case "table":
      return (
        <div key={key} className="my-6 overflow-x-auto rounded-lg border">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                {block.head.map((cell, i) => (
                  <th key={i} className="border-b border-primary/20 bg-primary/[0.07] px-3 py-2 text-left font-semibold text-[hsl(213_55%_28%)] dark:text-sky-100">
                    {renderInline(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r} className="even:bg-muted/30">
                  {row.map((cell, c) => (
                    <td key={c} className="border-t px-3 py-2 align-top leading-6">
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );

    case "hr":
      return (
        <hr
          key={key}
          className="my-10 h-px border-0 bg-gradient-to-r from-transparent via-primary/30 to-transparent"
        />
      );
  }
}

function renderList(
  items: ListItem[],
  ordered: boolean,
  start: number,
  key: React.Key,
  nested: boolean
): ReactNode {
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag
      key={key}
      start={ordered ? start : undefined}
      className={`my-3 space-y-1.5 pl-6 leading-7 text-foreground/90 ${
        ordered ? "list-decimal" : "list-disc"
      } marker:text-primary/60 ${nested ? "mt-1.5" : "my-4"}`}
    >
      {items.map((item, i) => (
        <li key={i}>
          {item.checked !== undefined ? (
            <span className="flex items-start gap-2.5">
              <span
                aria-hidden
                className={`mt-1.5 inline-block h-3.5 w-3.5 shrink-0 rounded-sm border border-border ${
                  item.checked ? "bg-primary" : "bg-background"
                }`}
              />
              <span>{renderInline(item.children)}</span>
            </span>
          ) : (
            renderInline(item.children)
          )}
          {item.items && renderList(item.items, false, 1, `${String(key)}-${i}`, true)}
        </li>
      ))}
    </Tag>
  );
}

function renderInline(inlines: Inline[], keyPrefix = ""): ReactNode {
  return inlines.map((node, i) => {
    const key = `${keyPrefix}${i}`;
    switch (node.t) {
      case "text":
        return <Fragment key={key}>{node.v}</Fragment>;
      case "code":
        return (
          <code
            key={key}
            className="rounded-md bg-primary/[0.08] px-1.5 py-0.5 font-mono text-[0.85em] font-medium text-blue-800 dark:bg-primary/15 dark:text-sky-200"
          >
            {node.v}
          </code>
        );
      case "strong":
        return (
          <strong key={key} className="font-semibold text-foreground">
            {renderInline(node.c, `${key}-`)}
          </strong>
        );
      case "em":
        return <em key={key}>{renderInline(node.c, `${key}-`)}</em>;
      case "link":
        return (
          <a
            key={key}
            href={node.href}
            target={node.href.startsWith("http") ? "_blank" : undefined}
            rel="noopener noreferrer"
            className="font-medium text-primary underline decoration-primary/40 underline-offset-2 transition-colors hover:text-primary/80 dark:text-sky-400 dark:decoration-sky-400/50 dark:hover:text-sky-300"
          >
            {renderInline(node.c, `${key}-`)}
          </a>
        );
    }
  });
}
