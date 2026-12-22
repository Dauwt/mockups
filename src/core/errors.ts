/** Exit codes from CONTRACT.md §9. */
export const EXIT = {
  ok: 0,
  usage: 1,
  validation: 2,
  timeout: 3,
  notFound: 4,
  conflict: 5,
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

export class MockupsError extends Error {
  readonly code: ExitCode;
  readonly details: string[];

  constructor(code: ExitCode, message: string, details: string[] = []) {
    super(message);
    this.name = "MockupsError";
    this.code = code;
    this.details = details;
  }
}

export const usageError = (message: string, details?: string[]) => new MockupsError(EXIT.usage, message, details);
export const validationError = (message: string, details?: string[]) =>
  new MockupsError(EXIT.validation, message, details);
export const notFoundError = (message: string, details?: string[]) => new MockupsError(EXIT.notFound, message, details);
export const conflictError = (message: string, details?: string[]) => new MockupsError(EXIT.conflict, message, details);
