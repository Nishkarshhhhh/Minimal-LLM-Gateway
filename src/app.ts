import express, { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AppError, errorMiddleware } from './middleware/error.middleware';
import { requestIdMiddleware } from './middleware/requestId.middleware';
import { apiRoutes } from './routes';

export const app = express();

app.use(helmet());
app.use(requestIdMiddleware);
app.use(express.json({ limit: '1mb' }));

app.use(apiRoutes);

app.use((req: Request, _res: Response, next: NextFunction) => {
  next(
    new AppError(
      404,
      'NOT_FOUND',
      `Route ${req.method} ${req.originalUrl} not found`
    )
  );
});

app.use(errorMiddleware);
