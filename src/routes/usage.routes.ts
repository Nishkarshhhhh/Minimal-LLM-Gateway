import { Router } from 'express';
import { getUsageLogs, getUsageSummary } from '../controllers/usage.controller';
import { authMiddleware } from '../middleware/auth.middleware';

const router = Router();

router.get('/usage', authMiddleware, getUsageLogs);
router.get('/usage/summary', authMiddleware, getUsageSummary);

export const usageRoutes = router;
