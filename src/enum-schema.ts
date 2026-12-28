import { Type } from "typebox";

// Use a flat JSON Schema enum for Pi providers, preserving literal inference.
export function StringEnum<const T extends readonly string[]>(values: T, options: { description?: string } = {}) {
  return Type.Unsafe<T[number]>({ type: "string", enum: [...values], ...options });
}
