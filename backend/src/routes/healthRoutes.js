import { Router } from 'express';
import { getConfig } from '../config/env.js';

const router = Router();

router.get('/', (_req, res) => {
  const cfg = getConfig();
  res.status(200).json({
    status: 'ok',
    service: 'cleanomatics-task-assistant-backend',
    storage: 'in-memory',
    llmProvider: cfg.llmProvider,
    relevanceThreshold: cfg.relevanceThreshold,
    forceToolFailure: cfg.forceToolFailure,
    timestamp: new Date().toISOString(),
  });
});

export default router;
