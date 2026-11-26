import { Request, Response, Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware';
import { AppError } from '../middleware/error.middleware';
import { chatRoutes } from './chat.routes';
import { healthRoutes } from './health.routes';
import { usageRoutes } from './usage.routes';

const router = Router();

router.use('/health', healthRoutes);
router.use('/v1', chatRoutes);
router.use('/v1', usageRoutes);

router.get('/v1/me', authMiddleware, (req: Request, res: Response) => {
  if (!req.apiKey) {
    throw new AppError(401, 'UNAUTHORIZED', 'Unauthorized');
  }

  res.status(200).json({
    id: req.apiKey.id,
    name: req.apiKey.name,
    keyPrefix: req.apiKey.keyPrefix,
    dailyRequestLimit: req.apiKey.dailyRequestLimit,
    rateLimitPerMin: req.apiKey.rateLimitPerMin,
  });
});

export const apiRoutes = router;
