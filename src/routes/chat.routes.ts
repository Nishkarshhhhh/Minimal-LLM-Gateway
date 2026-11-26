import { Router } from 'express';
import { postChatCompletion } from '../controllers/chat.controller';
import { authMiddleware } from '../middleware/auth.middleware';
import { budgetMiddleware } from '../middleware/budget.middleware';
import { rateLimitMiddleware } from '../middleware/rateLimit.middleware';
import {
  chatCompletionSchema,
  validateBody,
} from '../middleware/validate.middleware';

const router = Router();

router.post(
  '/chat/completions',
  [
    authMiddleware,
    rateLimitMiddleware,
    validateBody(chatCompletionSchema),
    budgetMiddleware,
  ],
  postChatCompletion
);

export const chatRoutes = router;
