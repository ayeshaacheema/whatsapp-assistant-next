import { z } from "zod";

// .strict() rejects unknown keys, so a client cannot slip in extra fields such as
// "from" (whose books to write into) -- that is decided by the session only.
export const LoginBody = z.object({
  phone: z.string().regex(/^92\d{10}$/, "Phone must look like 923001234567"),
  pin: z.string().regex(/^\d{4,6}$/, "PIN must be 4 to 6 digits"),
}).strict();

export const SimulateTextBody = z.object({
  text: z.string().trim().min(1, "text is required").max(500, "text must be 500 characters or less"),
}).strict();

export const TtsBody = z.object({
  text: z.string().trim().min(1).max(1000),
}).strict();

export const OwnerParam = z.string().regex(/^92\d{10}$/);
