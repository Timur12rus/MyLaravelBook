"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { BookOpen, Printer } from "lucide-react";
import type { Chapter } from "@/lib/book/markdown";
import { Markdown } from "@/components/book/markdown";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";

export function BookReader({ chapters }: { chapters: Chapter[] }) {
  const [active, setActive] = useState(chapters[0]?.slug ?? "");
  const [progress, setProgress] = useState(0);
  const current = chapters.find((ch) => ch.slug === active);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [active]);

  useEffect(() => {
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setProgress(max > 0 ? Math.min(1, window.scrollY / max) : 0);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="no-print sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur-xl">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-sky-400 text-primary-foreground shadow-sm shadow-primary/30">
              <BookOpen className="h-4 w-4" />
            </span>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-bold tracking-tight">
                BBoard <span className="font-medium text-muted-foreground">· PHP и Laravel</span>
              </p>
              <p className="truncate text-xs text-muted-foreground">{current?.title}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-8 items-center gap-2 rounded-full bg-primary px-3.5 text-sm font-medium text-primary-foreground shadow-sm shadow-primary/30 transition-all hover:bg-primary/90 hover:shadow-md hover:shadow-primary/30 active:scale-[0.98]"
            >
              <Printer className="h-4 w-4" />
              <span className="hidden sm:inline">Сохранить в PDF</span>
            </button>
          </div>
        </div>
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-gradient-to-r from-primary to-sky-400 transition-transform duration-150"
          style={{ transform: `scaleX(${progress})` }}
        />
      </header>

      <div className="mx-auto flex w-full max-w-6xl gap-10 px-4">
        <aside className="no-print sticky top-14 hidden max-h-[calc(100vh-3.5rem)] w-64 shrink-0 self-start overflow-y-auto py-8 lg:block book-toc">
          <div className="mb-6 overflow-hidden rounded-2xl bg-gradient-to-br from-primary via-primary to-sky-500 p-4 text-primary-foreground shadow-lg shadow-primary/25">
            <BookOpen className="mb-8 h-6 w-6 opacity-80" />
            <p className="text-base font-bold leading-tight">BBoard</p>
            <p className="mt-1 text-xs leading-snug opacity-85">
              Современный PHP и Laravel на практике
            </p>
            <p className="mt-3 border-t border-white/20 pt-2 text-[11px] font-medium uppercase tracking-wider opacity-70">
              Учебник-практикум
            </p>
          </div>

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
                    ? "bg-primary/10 font-medium text-primary ring-1 ring-primary/20"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <span
                  className={cn(
                    "mr-2 font-mono text-xs",
                    active === ch.slug ? "text-primary/80" : "opacity-50"
                  )}
                >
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
              className="w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none transition-shadow focus:ring-2 focus:ring-primary/40"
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
                {ch.slug === "00-titul" && (
                  <Image
                    src="/book-cover.webp"
                    alt="Обложка книги BBoard: редактор кода и доска объявлений в голубых тонах"
                    width={1200}
                    height={800}
                    priority
                    className="mb-10 w-full rounded-2xl border border-border/70 shadow-lg shadow-primary/10"
                  />
                )}
                <Markdown blocks={ch.blocks} />
              </article>
            ))}
          </div>
        </main>
      </div>
    </div>
  );
}
