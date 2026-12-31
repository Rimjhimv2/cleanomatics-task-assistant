import { Router } from 'express';
import * as assistantController from '../controllers/assistantController.js';

const router = Router();

router.post('/chat', assistantController.chat);
router.post('/chat/stream', assistantController.chatStream);

export default router;
