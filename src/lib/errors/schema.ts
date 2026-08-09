import { z } from 'zod';

/** The shape of an `AppError` serialized from Rust (spec 08 §5.3). */
export const ErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  // Rust serializes `"context": null` for variants without structured
  // context, so the field must accept null as well as undefined.
  context: z.record(z.string(), z.unknown()).nullable().optional(),
  suggestion: z.string().optional(),
});

export type ParsedError = z.infer<typeof ErrorSchema>;

/** Human-readable form of an unknown thrown value (never `[object Object]`). */
function describe(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === 'string') return e;
  if (e == null) return String(e);
  try {
    return JSON.stringify(e);
  } catch {
    return String(e);
  }
}

/** Parse an unknown thrown value into a structured error. */
export function parseError(e: unknown): ParsedError {
  // Tauri invoke rejections pass the serialized AppError through directly.
  const parsed = ErrorSchema.safeParse(e);
  if (parsed.success) return parsed.data;
  // Non-conforming error → wrap as internal.
  return { code: 'INTERNAL_ERROR', message: describe(e) };
}
