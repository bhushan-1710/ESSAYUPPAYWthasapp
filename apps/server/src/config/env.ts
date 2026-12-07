import { EnvSchema, type EnvConfig } from '@eassyupaay/shared';

/**
 * Validates environment variables at startup using the shared Zod schema.
 */
export function loadEnv(rawEnv: Record<string, string | undefined> = process.env): EnvConfig {
  const result = EnvSchema.safeParse(rawEnv);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return result.data;
}
