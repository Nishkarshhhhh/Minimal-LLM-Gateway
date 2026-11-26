import { NextFunction, Request, Response } from 'express';
import { z, ZodSchema } from 'zod';
import { env } from '../config/env';
import { AppError } from './error.middleware';

export const chatCompletionSchema = z.object({
  model: z.string().min(1).default(env.DEFAULT_MODEL),
  messages: z
    .array(
      z.object({
        role: z.enum(['system', 'user', 'assistant']),
        content: z.string().min(1, 'Message content cannot be empty'),
      })
    )
    .min(1, 'At least one message is required'),
  temperature: z.number().min(0).max(2).optional(),
  max_tokens: z.number().int().positive().optional(),
  stream: z
    .literal(false, {
      errorMap: () => ({
        message: 'Streaming is not supported; stream must be false or omitted',
      }),
    })
    .optional(),
});

export type ValidatedChatCompletionBody = z.infer<typeof chatCompletionSchema>;

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);

    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        path: issue.path.join('.') || 'body',
        message: issue.message,
      }));

      next(
        new AppError(
          400,
          'VALIDATION_ERROR',
          'Request body validation failed',
          details
        )
      );
      return;
    }

    req.body = parsed.data;
    next();
  };
}
