import { createApp } from './app.js';

const app = await createApp();
await app.listen(3000, '0.0.0.0');
