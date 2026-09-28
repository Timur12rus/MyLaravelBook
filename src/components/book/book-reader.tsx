"use client";

import { useEffect, useState } from "react";
import { BookOpen, Printer } from "lucide-react";
import type { Chapter } from "@/lib/book/markdown";
import { Markdown } from "@/components/book/markdown";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";

export function BookReader({ chapters }: { chapters: Chapter[] }) {
  const [active, setActive] = useState(chapters[0]?.slug ?? "");
  const current = chapters.find((ch) => ch.slug === active);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [active]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="no-print sticky top-0 z-40 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <BookOpen className="h-4 w-4" />
            </span>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold">BBoard — учебник по PHP и Laravel</p>
              <p className="hidden truncate text-xs text-muted-foreground sm:block">
                {current?.title}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-8 items-center gap-2 rounded-full bg-primary px-3.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
            >
              <Printer className="h-4 w-4" />
              <span className="hidden sm:inline">Сохранить в PDF</span>
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-6xl gap-10 px-4">
        <aside className="no-print sticky top-14 hidden max-h-[calc(100vh-3.5rem)] w-64 shrink-0 self-start overflow-y-auto py-8 lg:block">
          <p className="mb-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Оглавление
          </p>
          <nav className="space-y-1">
            {chapters.map((ch, i) => (
              <button
                key={ch.slug}
                type="button"
                onClick={() => setActive(ch.slug)}
                className={cn(
                  "block w-full rounded-lg px-3 py-2 text-left text-sm leading-snug transition-colors",
                  active === ch.slug
                    ? "bg-primary/10 font-medium text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <span className="mr-2 font-mono text-xs opacity-60">
                  {String(i).padStart(2, "0")}
                </span>
                {ch.title}
              </button>
            ))}
          </nav>
        </aside>

        <main className="min-w-0 flex-1 pb-24">
          <div className="no-print sticky top-14 z-30 -mx-4 mb-8 border-b bg-background/95 px-4 py-3 backdrop-blur lg:hidden">
            <select
              value={active}
              onChange={(e) => setActive(e.target.value)}
              aria-label="Выбор главы"
              className="w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
            >
              {chapters.map((ch) => (
                <option key={ch.slug} value={ch.slug}>
                  {ch.title}
                </option>
              ))}
            </select>
          </div>

          <div className="book-content max-w-3xl">
            {chapters.map((ch) => (
              <article
                key={ch.slug}
                aria-hidden={active !== ch.slug}
                className={cn("chapter", active === ch.slug && "is-active")}
              >
                <Markdown blocks={ch.blocks} />
              </article>
            ))}
          </div>
        </main>
      </div>
    </div>
  );
}
