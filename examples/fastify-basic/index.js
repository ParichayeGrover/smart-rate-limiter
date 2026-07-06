const Fastify = require('fastify');
const { fastifyRateLimiter } = require('smart-rate-limiter');

async function main() {
  const app = Fastify({ logger: true });

  await app.register(fastifyRateLimiter({
    max: 50,
    window: '30s',
    redis: process.env.REDIS_URL,
  }));

  app.get('/api/search', async (request, _reply) => {
    const q = request.query.q || '';
    return { q, results: [`result for "${q}"`] };
  });

  const port = Number(process.env.PORT || 3000);
  await app.listen({ port, host: '0.0.0.0' });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
