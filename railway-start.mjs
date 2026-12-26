// Railway mounts the persistent disk only at runtime. Never seed an ephemeral fallback.
const env = process.env;
function fail(message) {
  console.error(message);
  process.exit(1);
}
if (env.RAILWAY_VOLUME_MOUNT_PATH !== '/data' || env.DATABASE_PATH !== '/data/twiggy.sqlite')
  fail('Mount the Railway volume at /data and set DATABASE_PATH=/data/twiggy.sqlite.');
if (!/^[a-z0-9-]+\.up\.railway\.app$/.test(env.RAILWAY_PUBLIC_DOMAIN ?? '') ||
    env.MCP_PUBLIC_ORIGIN !== 'https://' + env.RAILWAY_PUBLIC_DOMAIN)
  fail('Set MCP_PUBLIC_ORIGIN to the generated Railway HTTPS origin without a trailing slash.');
if (!/^\d+$/.test(env.PORT ?? '') || Number(env.PORT) < 1 || Number(env.PORT) > 65535)
  fail('A valid Railway PORT is required.');
if (env.GEMINI_MODEL !== 'gemini-3.5-flash-lite')
  fail('Set GEMINI_MODEL to the evaluated model gemini-3.5-flash-lite.');
if (!env.GEMINI_API_KEY) console.warn('Gemini disabled. No API key configured.');

env.DATASET_PATH = '/app/data/twiggy_genie_v1';
try {
  await import('./dist/scripts/seed.js');
} catch {
  fail('Catalog seed failed. Check the image, volume permissions, schema and free space.');
}
await import('./dist/src/server.js');
