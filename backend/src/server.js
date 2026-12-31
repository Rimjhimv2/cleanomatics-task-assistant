import { getConfig } from './config/env.js';
import { createApp } from './app.js';

const config = getConfig();
const app = createApp();

app.listen(config.port, () => {
  console.info(
    `[server] Cleanomatics Task Assistant API running on http://localhost:${config.port} (docs: /api/docs, provider: ${config.llmProvider})`
  );
});
