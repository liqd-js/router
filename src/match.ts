
export type Encode = (value: string) => string;
export type Decode = (value: string) => string;

export interface ParseOptions {
  /**
   * A function for encoding input strings.
   */
  encodePath?: Encode;
}

export interface PathToRegexpOptions {
  /**
   * Matches the path completely without trailing characters. (default: `true`)
   */
  end?: boolean;
  /**
   * Allows optional trailing delimiter to match. (default: `true`)
   */
  trailing?: boolean;
  /**
   * Match will be case sensitive. (default: `true`)
   */
  sensitive?: boolean;
  /**
   * The default delimiter for segments. (default: `'/'`)
   */
  delimiter?: string;
}

export interface MatchOptions extends PathToRegexpOptions {
  /**
   * Function for decoding strings for params, or `false` to disable entirely. (default: `decodeURIComponent`)
   */
  decode?: Decode | false;
}

export type ParamData = Partial<Record<string, string | string[]>>;

export interface MatchResult<P extends ParamData> {
  path: string;
  params: P;
}

export type Match<P extends ParamData> = false | MatchResult<P>;

export type MatchFunction<P extends ParamData> = (path: string) => Match<P>;

// --- Internal Implementation ---

const DEFAULT_DELIMITER = "/";
const NOOP_VALUE = (value: string) => value;
const ID_START = /^[$_\p{ID_Start}]$/u;
const ID_CONTINUE = /^[$\u200c\u200d\p{ID_Continue}]$/u;

type TokenType =
  | "{"
  | "}"
  | "wildcard"
  | "param"
  | "char"
  | "escape"
  | "end"
  | "("
  | ")"
  | "["
  | "]"
  | "+"
  | "?"
  | "!";

interface LexToken {
  type: TokenType;
  index: number;
  value: string;
  regexp?: string;
}

const SIMPLE_TOKENS: Record<string, TokenType> = {
  "{": "{",
  "}": "}",
  "(": "(",
  ")": ")",
  "[": "[",
  "]": "]",
  "+": "+",
  "?": "?",
  "!": "!",
};

function escape(str: string) {
  return str.replace(/[.+*?^${}()[\]|/\\]/g, "\\$&");
}

interface Text {
  type: "text";
  value: string;
}

interface Parameter {
  type: "param";
  name: string;
  regexp?: string;
}

interface Wildcard {
  type: "wildcard";
  name: string;
}

interface Group {
  type: "group";
  tokens: Token[];
}

type Key = Parameter | Wildcard;
type Keys = Array<Key>;
type Token = Text | Parameter | Wildcard | Group;

class TokenData {
  constructor(
    public readonly tokens: Token[],
    public readonly originalPath?: string,
  ) {}
}

type InternalPath = string | TokenData;

class PathError extends TypeError {
  constructor(
    message: string,
    public readonly originalPath: string | undefined,
  ) {
    let text = message;
    if (originalPath) text += `: ${originalPath}`;
    text += `; visit https://git.new/pathToRegexpError for info`;
    super(text);
  }
}

function parse(str: string, options: ParseOptions = {}): TokenData {
  const { encodePath = NOOP_VALUE } = options;
  const chars = [...str];
  const tokens: Array<LexToken> = [];
  let index = 0;
  let pos = 0;

  function name() {
    let value = "";

    if (ID_START.test(chars[index])) {
      do {
        value += chars[index++];
      } while (ID_CONTINUE.test(chars[index]));
    } else if (chars[index] === '"') {
      let quoteStart = index;

      while (index++ < chars.length) {
        if (chars[index] === '"') {
          index++;
          quoteStart = 0;
          break;
        }

        if (chars[index] === "\\") index++;

        value += chars[index];
      }

      if (quoteStart) {
        throw new PathError(`Unterminated quote at index ${quoteStart}`, str);
      }
    }

    if (!value) {
      throw new PathError(`Missing parameter name at index ${index}`, str);
    }

    return value;
  }

  while (index < chars.length) {
    const value = chars[index];
    const type = SIMPLE_TOKENS[value];

    if (type) {
      tokens.push({ type, index: index++, value });
    } else if (value === "\\") {
      tokens.push({ type: "escape", index: index++, value: chars[index++] });
    } else if (value === ":") {
      const paramIndex = index++;
      const paramName = name();
      let regexp: string | undefined;

      if (chars[index] === "(") {
        let open = 1;
        const regexpIndex = index;
        index++;
        let regexpStr = "";

        while (index < chars.length) {
          const char = chars[index];

          if (char === "\\") {
            regexpStr += char;
            index++;
            if (index < chars.length) {
              regexpStr += chars[index];
            }
            index++;
            continue;
          }

          if (char === ")") {
            open--;
            if (open === 0) {
              index++;
              break;
            }
          } else if (char === "(") {
            open++;
          }

          regexpStr += char;
          index++;
        }

        if (open) {
          throw new PathError(
            `Unclosed regexp parenthesis at index ${regexpIndex}`,
            str,
          );
        }
        regexp = regexpStr;
      }

      tokens.push({ type: "param", index: paramIndex, value: paramName, regexp });
    } else if (value === "*") {
      tokens.push({ type: "wildcard", index: index++, value: name() });
    } else {
      tokens.push({ type: "char", index: index++, value });
    }
  }

  tokens.push({ type: "end", index, value: "" });

  function consumeUntil(endType: TokenType): Token[] {
    const output: Token[] = [];

    while (true) {
      const token = tokens[pos++];
      if (token.type === endType) break;

      if (token.type === "char" || token.type === "escape") {
        let path = token.value;
        let cur = tokens[pos];

        while (cur.type === "char" || cur.type === "escape") {
          path += cur.value;
          cur = tokens[++pos];
        }

        output.push({ type: "text", value: encodePath(path) });
        continue;
      }

      if (token.type === "param") {
        output.push({ type: "param", name: token.value, regexp: token.regexp });
        continue;
      }

      if (token.type === "wildcard") {
        output.push({ type: "wildcard", name: token.value });
        continue;
      }

      if (token.type === "{") {
        output.push({ type: "group", tokens: consumeUntil("}") });
        continue;
      }

      throw new PathError(
        `Unexpected ${token.type} at index ${token.index}, expected ${endType}`,
        str,
      );
    }

    return output;
  }

  return new TokenData(consumeUntil("end"), str);
}

function pathToRegexp(
  path: InternalPath | InternalPath[],
  options: PathToRegexpOptions & ParseOptions = {},
) {
  const {
    delimiter = DEFAULT_DELIMITER,
    end = true,
    sensitive = true,
    trailing = true,
  } = options;
  const keys: Keys = [];
  const flags = sensitive ? "" : "i";
  const sources: string[] = [];

  for (const input of pathsToArray(path, [])) {
    const data = typeof input === "object" ? input : parse(input, options);
    for (const tokens of flatten(data.tokens, 0, [])) {
      sources.push(toRegExpSource(tokens, delimiter, keys, data.originalPath));
    }
  }

  let pattern = `^(?:${sources.join("|")})`;
  if (trailing) pattern += `(?:${escape(delimiter)}$)?`;
  pattern += end ? "$" : `(?=${escape(delimiter)}|$)`;

  const regexp = new RegExp(pattern, flags);
  return { regexp, keys };
}

function pathsToArray(paths: InternalPath | InternalPath[], init: InternalPath[]): InternalPath[] {
  if (Array.isArray(paths)) {
    for (const p of paths) pathsToArray(p, init);
  } else {
    init.push(paths);
  }
  return init;
}

type FlatToken = Text | Parameter | Wildcard;

function* flatten(
  tokens: Token[],
  index: number,
  init: FlatToken[],
): Generator<FlatToken[]> {
  if (index === tokens.length) {
    return yield init;
  }

  const token = tokens[index];

  if (token.type === "group") {
    for (const seq of flatten(token.tokens, 0, init.slice())) {
      yield* flatten(tokens, index + 1, seq);
    }
  } else {
    init.push(token);
  }

  yield* flatten(tokens, index + 1, init);
}

function toRegExpSource(
  tokens: FlatToken[],
  delimiter: string,
  keys: Keys,
  originalPath: string | undefined,
): string {
  let result = "";
  let backtrack = "";
  let isSafeSegmentParam = true;

  for (const token of tokens) {
    if (token.type === "text") {
      result += escape(token.value);
      backtrack += token.value;
      isSafeSegmentParam ||= token.value.includes(delimiter);
      continue;
    }

    if (token.type === "param" || token.type === "wildcard") {
      if (!isSafeSegmentParam && !backtrack) {
        throw new PathError(
          `Missing text before "${token.name}" ${token.type}`,
          originalPath,
        );
      }

      if (token.type === "param") {
        const pattern = token.regexp || `${negate(delimiter, isSafeSegmentParam ? "" : backtrack)}+`;
        result += `(${pattern})`;
      } else {
        result += `([\\s\\S]+)`;
      }

      keys.push(token);
      backtrack = "";
      isSafeSegmentParam = false;
      continue;
    }
  }

  return result;
}

function negate(delimiter: string, backtrack: string): string {
  if (backtrack.length < 2) {
    if (delimiter.length < 2) return `[^${escape(delimiter + backtrack)}]`;
    return `(?:(?!${escape(delimiter)})[^${escape(backtrack)}])`;
  }
  if (delimiter.length < 2) {
    return `(?:(?!${escape(backtrack)})[^${escape(delimiter)}])`;
  }
  return `(?:(?!${escape(backtrack)}|${escape(delimiter)})[\\s\\S])`;
}

export default function matchRoute<P extends ParamData>(
  path: string | string[],
  options: MatchOptions & ParseOptions = {},
): MatchFunction<P> {
  const { decode = decodeURIComponent, delimiter = DEFAULT_DELIMITER } =
    options;
  const { regexp, keys } = pathToRegexp(path, options);

  const decoders = keys.map((key) => {
    if (decode === false) return NOOP_VALUE;
    if (key.type === "param") return decode;
    return (value: string) => value.split(delimiter).map(decode);
  });

  return function match(input: string) {
    const m = regexp.exec(input);
    if (!m) return false;

    const path = m[0];
    const params = Object.create(null) as P;

    for (let i = 1; i < m.length; i++) {
      if (m[i] === undefined) continue;

      const key = keys[i - 1];
      const decoder = decoders[i - 1];
      (params as any)[key.name] = decoder(m[i]);
    }

    return { path, params };
  };
}
