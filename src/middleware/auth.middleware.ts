import { NextFunction, Request, Response } from 'express';
import { apiKeyRepository } from '../repositories/apiKey.repository';
import { hashApiKey } from '../utils/crypto';
import { AppError } from './error.middleware';

export async function authMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError(
        401,
        'UNAUTHORIZED',
        'Missing or malformed Authorization header'
      );
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new AppError(
        401,
        'UNAUTHORIZED',
        'Missing or malformed Authorization header'
      );
    }

    const keyHash = hashApiKey(token);
    const apiKey = await apiKeyRepository.findActiveByHash(keyHash);

    if (
      !apiKey ||
      !apiKey.isActive ||
      (apiKey.expiresAt && apiKey.expiresAt <= new Date())
    ) {
      throw new AppError(
        401,
        'UNAUTHORIZED',
        'Invalid, revoked, or expired API key'
      );
    }

    req.apiKey = apiKey;
    next();
  } catch (err) {
    next(err);
  }
}
