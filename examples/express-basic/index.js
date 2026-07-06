const express = require('express');
const { rateLimiter } = require('smart-rate-limiter');

const app = express();
app.use(express.json());

const limiter = rateLimiter({
  max: 100,
  window: '1m',
  redis: process.env.REDIS_URL,
  routeCost: {
    '/api/search': 5,
    '/api/health': 0,
  },
  tiers: {
    free: { max: 100, window: '1m' },
    pro: { max: 1000, window: '1m' },
    enterprise: { max: 10000, window: '1m' },
  },
  identifyTier: (req) => req.headers['x-plan'] || 'free',
  semanticCache: process.env.QDRANT_URL
    ? {
        qdrantUrl: process.env.QDRANT_URL,
        threshold: 0.88,
        ttl: '24h',
        routes: ['/api/search'],
      }
    : undefined,
});

app.use(limiter);

app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.get('/api/search', (req, res) => {
  const q = String(req.query.q || '');
  res.json({ q, results: [`result for "${q}"`] });
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => {
  console.log(`example app listening on http://localhost:${port}`);
});
