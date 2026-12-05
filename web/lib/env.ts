import { z } from "zod";

const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  NEXT_PUBLIC_API_URL: z.url(),
});

export type PublicEnv = z.infer<typeof schema>;

/**
 * Checks the NEXT_PUBLIC variables the browser code needs. Next.js inlines them at build
 * time, so a missing one must fail the build, not crash a page. Only names are reported,
 * never values.
 */
export function parsePublicEnv(
  source: Record<string, string | undefined>,
): PublicEnv {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  const names = [...new Set(result.error.issues.map((i) => String(i.path[0])))];
  throw new Error(
    `Missing or invalid environment variables: ${names.join(", ")}. Set them in the host's environment settings (see .env.example).`,
  );
}
