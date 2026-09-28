import fs from "node:fs";
import path from "node:path";
import { inlineToText, parseMarkdown, type Chapter } from "@/lib/book/markdown";
import { BookReader } from "@/components/book/book-reader";

function loadChapters(): Chapter[] {
  const dir = path.join(process.cwd(), "book");
  const files = fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".md"))
    .sort();

  return files.map((file) => {
    const markdown = fs.readFileSync(path.join(dir, file), "utf8");
    const blocks = parseMarkdown(markdown);
    const firstHeading = blocks.find(
      (block) => block.type === "heading" && block.level === 1
    );
    const title =
      firstHeading && firstHeading.type === "heading"
        ? inlineToText(firstHeading.children)
        : file.replace(/\.md$/, "");

    return { slug: file.replace(/\.md$/, ""), title, blocks };
  });
}

export default function HomePage() {
  const chapters = loadChapters();
  return <BookReader chapters={chapters} />;
}
