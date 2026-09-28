// Минимальный парсер Markdown для учебника: покрывает подмножество,
// которым написана книга (заголовки, списки, таблицы, цитаты, фенсы).

export type Inline =
  | { t: "text"; v: string }
  | { t: "code"; v: string }
  | { t: "strong"; c: Inline[] }
  | { t: "em"; c: Inline[] }
  | { t: "link"; href: string; c: Inline[] };

export type ListItem = {
  children: Inline[];
  checked?: boolean;
  items?: ListItem[];
};

export type Block =
  | { type: "heading"; level: number; children: Inline[] }
  | { type: "paragraph"; children: Inline[] }
  | { type: "code"; lang: string; code: string }
  | { type: "quote"; blocks: Block[] }
  | { type: "list"; ordered: boolean; start: number; items: ListItem[] }
  | { type: "table"; head: Inline[][]; rows: Inline[][][] }
  | { type: "hr" };

export type Chapter = {
  slug: string;
  title: string;
  blocks: Block[];
};

interface RawItem {
  text: string;
  checked?: boolean;
  subs: RawItem[];
}

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  return parseBlockLines(lines);
}

function parseBlockLines(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    const fence = line.match(/^(\s*)```(\S*)\s*$/);
    if (fence) {
      // Блок мог быть записан с отступом внутри пункта списка — убираем его из кода.
      const dedent = fence[1].length
        ? new RegExp(`^ {1,${fence[1].length}}`)
        : null;
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        code.push(dedent ? lines[i].replace(dedent, "") : lines[i]);
        i++;
      }
      i++; // закрывающий фенс или конец файла
      blocks.push({ type: "code", lang: fence[2] || "text", code: code.join("\n") });
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      blocks.push({
        type: "heading",
        level: heading[1].length,
        children: parseInline(heading[2].trim()),
      });
      i++;
      continue;
    }

    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }

    if (/^\s*>/.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        inner.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      blocks.push({ type: "quote", blocks: parseBlockLines(inner) });
      continue;
    }

    if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const head = splitTableRow(line);
      const rows: Inline[][][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push({ type: "table", head, rows });
      continue;
    }

    if (/^(\s*)([-*+]|\d+[.)])\s+/.test(line)) {
      const list = parseListAt(lines, i);
      blocks.push({
        type: "list",
        ordered: list.ordered,
        start: list.startNum,
        items: toListItems(list.items),
      });
      i = list.end;
      continue;
    }

    const para: string[] = [];
    while (i < lines.length && lines[i].trim()) {
      const l = lines[i];
      if (
        para.length > 0 &&
        (/^\s*```/.test(l) ||
          /^#{1,6}\s/.test(l) ||
          /^\s*>/.test(l) ||
          /^\s*\|/.test(l) ||
          /^(\s*)([-*+]|\d+[.)])\s+/.test(l) ||
          /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(l))
      ) {
        break;
      }
      para.push(l.trim());
      i++;
    }
    if (para.length > 0) {
      blocks.push({ type: "paragraph", children: parseInline(para.join(" ")) });
    }
  }

  return blocks;
}

function indentOf(line: string): number {
  return line.match(/^ */)?.[0].length ?? 0;
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/.test(line);
}

function splitTableRow(line: string): Inline[][] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => parseInline(cell.trim()));
}

function parseListAt(
  lines: string[],
  start: number
): { items: RawItem[]; ordered: boolean; startNum: number; end: number } {
  const baseIndent = indentOf(lines[start]);
  const marker = lines[start].trim().match(/^([-*+]|\d+[.)])\s+/);
  const ordered = marker ? /^\d/.test(marker[1]) : false;
  const startNum = ordered ? parseInt(lines[start].trim(), 10) || 1 : 1;

  const items: RawItem[] = [];
  let i = start;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) break;

    const m = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (m) {
      const indent = m[1].length;
      if (indent < baseIndent) break;
      if (indent >= baseIndent + 2) {
        // Вложенный список — относится к предыдущему элементу.
        const sub = parseListAt(lines, i);
        if (items.length > 0) {
          items[items.length - 1].subs.push(...sub.items);
        }
        i = sub.end;
        continue;
      }
      const raw: RawItem = { text: m[3], subs: [] };
      const checkbox = raw.text.match(/^\[( |x|X)\]\s*(.*)$/);
      if (checkbox) {
        raw.checked = checkbox[1].toLowerCase() === "x";
        raw.text = checkbox[2];
      }
      items.push(raw);
      i++;
      continue;
    }

    // Строка-продолжение элемента (с отступом глубже уровня списка).
    // Фенс кода продолжением не является — закрываем список, блок обработает верхний уровень.
    if (items.length > 0 && indentOf(line) >= baseIndent + 2 && !/^\s*```/.test(line)) {
      const last = items[items.length - 1];
      if (last.subs.length === 0) {
        last.text += " " + line.trim();
        i++;
        continue;
      }
    }
    break;
  }

  return { items, ordered, startNum, end: i };
}

function toListItems(raw: RawItem[]): ListItem[] {
  return raw.map((item) => ({
    children: parseInline(item.text),
    checked: item.checked,
    items: item.subs.length > 0 ? toListItems(item.subs) : undefined,
  }));
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let buf = "";
  let i = 0;

  const flushText = () => {
    if (buf) {
      out.push({ t: "text", v: buf });
      buf = "";
    }
  };

  while (i < text.length) {
    const ch = text[i];

    if (ch === "`") {
      const end = text.indexOf("`", i + 1);
      if (end > i + 1) {
        flushText();
        out.push({ t: "code", v: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    if (ch === "*" && text[i + 1] === "*") {
      const end = text.indexOf("**", i + 2);
      if (end > i + 2) {
        flushText();
        out.push({ t: "strong", c: parseInline(text.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }

    if (ch === "*") {
      const end = text.indexOf("*", i + 1);
      const inner = end > i + 1 ? text.slice(i + 1, end) : "";
      if (inner.trim() && !inner.startsWith(" ") && !inner.endsWith(" ")) {
        flushText();
        out.push({ t: "em", c: parseInline(inner) });
        i = end + 1;
        continue;
      }
    }

    if (ch === "[") {
      const m = /^\[([^\]]+)\]\(([^)\s]+)\)/.exec(text.slice(i));
      if (m) {
        flushText();
        out.push({ t: "link", href: m[2], c: parseInline(m[1]) });
        i += m[0].length;
        continue;
      }
    }

    buf += ch;
    i++;
  }

  flushText();
  return out;
}

export function inlineToText(inlines: Inline[]): string {
  return inlines
    .map((node) => {
      switch (node.t) {
        case "text":
          return node.v;
        case "code":
          return node.v;
        case "strong":
        case "em":
        case "link":
          return inlineToText(node.c);
      }
    })
    .join("");
}
