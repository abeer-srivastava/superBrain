import { env } from './env';

/** Accepts REDIS_URL (redis:// or rediss://) or discrete host/port/password. */
export function redisConnection() {
  const e = env();
  if (e.REDIS_URL) {
    const u = new URL(e.REDIS_URL.includes('://') ? e.REDIS_URL : `redis://${e.REDIS_URL}`);
    return {
      host: u.hostname,
      port: u.port ? Number(u.port) : 6379,
      username: u.username ? decodeURIComponent(u.username) : undefined,
      password: u.password ? decodeURIComponent(u.password) : undefined,
      db: u.pathname.length > 1 ? Number(u.pathname.slice(1)) || 0 : 0,
      tls: u.protocol === 'rediss:' || u.hostname.endsWith('upstash.io') ? {} : undefined,
    };
  }
  return {
    host: e.REDIS_HOST.replace(/^\w+:\/\//, ''),
    port: e.REDIS_PORT,
    password: e.REDIS_PASSWORD || undefined,
    tls: e.REDIS_HOST.includes('upstash.io') ? {} : undefined,
  };
}
