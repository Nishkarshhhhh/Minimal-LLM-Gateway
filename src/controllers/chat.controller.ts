import { NextFunction, Request, Response } from 'express';
import { AppError } from '../middleware/error.middleware';
import { ValidatedChatCompletionBody } from '../middleware/validate.middleware';
import { gatewayService } from '../services/gateway.service';

export async function postChatCompletion(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.apiKey) {
      throw new AppError(401, 'UNAUTHORIZED', 'API key context is missing');
    }

    const body = req.body as ValidatedChatCompletionBody;
    const response = await gatewayService.createChatCompletion(
      {
        model: body.model,
        messages: body.messages,
        temperature: body.temperature,
        max_tokens: body.max_tokens,
      },
      req.requestId,
      req.apiKey
    );

    res.status(200).json(response);
  } catch (err) {
    next(err);
  }
}
