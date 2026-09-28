// Лёгкая подсветка кода без внешних зависимостей.
// Регулярки "sticky": сканируем строку слева направо с текущей позиции.

export type Token = { type: string; value: string };

interface Rule {
  type: string;
  re: RegExp;
}

const PHP_KEYWORDS =
  "abstract|array|as|break|callable|case|catch|class|clone|const|continue|declare|default|do|echo|else|elseif|empty|enum|extends|final|finally|fn|for|foreach|function|global|if|implements|include_once|include|instanceof|interface|isset|list|match|namespace|new|or|and|xor|print|private|protected|public|readonly|require_once|require|return|static|switch|throw|trait|try|unset|use|var|while|yield|true|false|null|int|float|string|bool|void|never|mixed|self|parent";

const SQL_KEYWORDS =
  "select|from|where|insert|into|values|update|set|delete|join|left|right|inner|outer|on|as|and|or|not|null|is|in|between|like|order|by|group|having|limit|offset|distinct|count|sum|avg|min|max|create|table|index|unique|primary|key|foreign|references|constraint|cascade|restrict|default|alter|add|column|drop|if|exists|auto_increment|unsigned|charset|engine|begin|commit|rollback|union|all|case|when|then|else|end";

const rules: Record<string, Rule[]> = {
  php: [
    { type: "t", re: /<\?php|<\?=|\?>/y },
    { type: "c", re: /\/\*[\s\S]*?\*\//y },
    { type: "c", re: /(?:\/\/|#)[^\n]*/y },
    { type: "s", re: /'(?:[^'\\]|\\.)*'/y },
    { type: "s", re: /"(?:[^"\\]|\\.)*"/y },
    { type: "v", re: /\$[A-Za-z_]\w*/y },
    { type: "k", re: new RegExp(`\\b(?:${PHP_KEYWORDS})\\b`, "y") },
    { type: "f", re: /[A-Za-z_]\w*(?=\s*\()/y },
    { type: "n", re: /\b\d[\d_]*(?:\.[\d_]+)?\b/y },
  ],
  blade: [
    { type: "c", re: /<!--[\s\S]*?-->|\{\{--[\s\S]*?--\}\}/y },
    { type: "e", re: /\{!![\s\S]*?!!\}/y },
    { type: "e", re: /\{\{[\s\S]*?\}\}/y },
    { type: "k", re: /@[A-Za-z]\w*/y },
    { type: "t", re: /<\/?[A-Za-z][\w-]*|\/?>/y },
    { type: "a", re: /[A-Za-z-][\w-]*(?==)/y },
    { type: "s", re: /"[^"\n]*"|'[^'\n]*'/y },
    { type: "n", re: /#[0-9a-fA-F]{3,8}\b|-?\d+(?:\.\d+)?(?:px|rem|em|%|s|vh|vw)?/y },
  ],
  bash: [
    { type: "c", re: /#[^\n]*/ym },
    { type: "s", re: /"[^"\n]*"|'[^'\n]*'/y },
    { type: "v", re: /\$\{[^}\n]*\}|\$[A-Za-z_]\w*/y },
    {
      type: "f",
      re: /^(?:php|composer|cd|chmod|chown|git|laravel|sudo|apt-get|apt|brew|curl|mkdir|cat|echo|export|source|nano|vim|code|docker|sail|mysql|sqlite3|rm|cp|mv|ls|vendor\/bin\/pint|vendor\/bin\/phpunit)\b/ym,
    },
    { type: "a", re: /(?<=\s|^)--?[A-Za-z][\w-]*/ym },
    { type: "n", re: /\b\d[\d.]*\b/y },
  ],
  sql: [
    { type: "c", re: /--[^\n]*/y },
    { type: "s", re: /'(?:[^']|'')*'/y },
    { type: "k", re: new RegExp(`\\b(?:${SQL_KEYWORDS})\\b`, "iy") },
    {
      type: "f",
      re: /\b(?:int|integer|bigint|smallint|tinyint|varchar|char|text|decimal|numeric|float|double|boolean|bool|timestamp|datetime|date|time|json)\b/iy,
    },
    { type: "n", re: /\b\d+(?:\.\d+)?\b/y },
  ],
  dotenv: [
    { type: "c", re: /#[^\n]*/ym },
    { type: "a", re: /^[A-Z_][A-Z0-9_]*/ym },
    { type: "k", re: /=/y },
    { type: "s", re: /(?<==)[^\n]*/y },
  ],
  json: [
    { type: "a", re: /"(?:[^"\\]|\\.)*"(?=\s*:)/y },
    { type: "s", re: /"(?:[^"\\]|\\.)*"/y },
    { type: "k", re: /\b(?:true|false|null)\b/y },
    { type: "n", re: /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/y },
  ],
  css: [
    { type: "c", re: /\/\*[\s\S]*?\*\//y },
    { type: "s", re: /"[^"\n]*"|'[^'\n]*'/y },
    { type: "a", re: /[a-z-]+(?=\s*:)/y },
    { type: "n", re: /#[0-9a-fA-F]{3,8}\b|-?\d+(?:\.\d+)?(?:px|rem|em|%|s|vh|vw)?/y },
  ],
};

export function tokenize(code: string, lang: string): Token[] {
  const langRules = rules[lang] ?? [];
  if (langRules.length === 0) {
    return [{ type: "p", value: code }];
  }

  const tokens: Token[] = [];
  let plain = "";
  let i = 0;

  const flush = () => {
    if (plain) {
      tokens.push({ type: "p", value: plain });
      plain = "";
    }
  };

  while (i < code.length) {
    let matched = false;
    for (const rule of langRules) {
      rule.re.lastIndex = i;
      const m = rule.re.exec(code);
      if (m && m[0].length > 0) {
        flush();
        tokens.push({ type: rule.type, value: m[0] });
        i += m[0].length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      plain += code[i];
      i++;
    }
  }

  flush();
  return tokens;
}
