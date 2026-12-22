/** Argument parsing and output shared by every command. */
import { parseArgs, type ParseArgsConfig } from "node:util";
import { usageError } from "../core/errors.ts";
import { DISPLAYS, THEMES, type Display, type Theme } from "../core/schema.ts";

export type Values = Record<string, string | boolean | string[] | undefined>;
type Options = NonNullable<ParseArgsConfig["options"]>;

let json = false;
export const isJson = () => json;

export const out = (text: string): void => void process.stdout.write(text.endsWith("\n") ? text : `${text}\n`);
export const log = (text: string): void => void process.stderr.write(text.endsWith("\n") ? text : `${text}\n`);
export const emit = (value: unknown, human: () => string): void => out(json ? JSON.stringify(value, null, 2) : human());

/** Every command accepts --set and --json. */
export function parse(args: string[], options: Options = {}): { values: Values; positionals: string[] } {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, strict: true, options: { set: { type: "string" }, json: { type: "boolean" }, ...options } });
  json = Boolean(values.json);
  return { values: values as Values, positionals };
}

export const text = { type: "string" } as const;
export const many = { type: "string", multiple: true } as const;
export const flag = { type: "boolean" } as const;

export const str = (v: Values, key: string) => (typeof v[key] === "string" ? v[key] : undefined);
export const list = (v: Values, key: string) => (Array.isArray(v[key]) ? v[key] : []);

export function required(v: Values, key: string): string {
  const value = str(v, key);
  if (!value) throw usageError(`--${key} is required`);
  return value;
}

export function int(v: Values, key: string): number | undefined {
  const raw = str(v, key);
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) throw usageError(`--${key} must be a whole number`);
  return n;
}

export function oneOf<T extends string>(value: string | undefined, allowed: readonly T[], what: string): T {
  if (!(allowed as readonly (string | undefined)[]).includes(value)) throw usageError(`${what} must be ${allowed.join(" or ")}`);
  return value as T;
}

export const themesOf = (v: Values): Theme[] => list(v, "theme").map((t) => oneOf(t, THEMES, "--theme"));

export const displayFrom = (v: Values): Display | undefined => {
  const value = str(v, "display");
  return value === undefined ? undefined : oneOf(value, DISPLAYS, "--display");
};

export const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

/** Drops undefined values, so optional fields stay absent. */
export function given<T extends Record<string, unknown>>(value: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as { [K in keyof T]?: Exclude<T[K], undefined> };
}
