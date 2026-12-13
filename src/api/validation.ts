import { z } from 'zod';
import { logger } from '@/utils/logger';

export function validateOrWarn<T>(schema: z.ZodSchema<T>, data: unknown, label: string): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issuePaths = result.error.issues
      .slice(0, 5)
      .map((issue) => issue.path.join('.') || 'root');
    logger.warn({
      event: 'step',
      module: 'validation',
      function: 'validateOrWarn',
      input: label,
      status: 'failed',
      error: `Validation warning (${label}): ${issuePaths.join(', ')}`,
    });
    return data as T;
  }
  return result.data;
}

export function validateOrDefault<T>(schema: z.ZodSchema<T>, data: unknown, defaultVal: T): T {
  const result = schema.safeParse(data);
  return result.success ? result.data : defaultVal;
}
