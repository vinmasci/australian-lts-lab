import 'server-only';

// NODE_ENV is also "production" on hosted previews. Trust the deployment
// environment, never the incoming host, origin or a client-supplied header.
export function liveCommunity(): boolean {
  return process.env.VERCEL_ENV === 'production'
    && (!process.env.VERCEL_TARGET_ENV || process.env.VERCEL_TARGET_ENV === 'production')
    && process.env.VERCEL === '1'
    && process.env.NODE_ENV === 'production';
}

export function readOnlyCommunity(): boolean {
  // Handler tests use memory only. Neither external store permits this exception.
  const memoryTest = process.env.NODE_ENV === 'test' && !process.env.VERCEL && !process.env.VERCEL_ENV;
  return !liveCommunity() && !memoryTest;
}

export function readOnlyResponse(): Response {
  return Response.json({ error: 'This map is read-only. Contributions are available on AusBUG.' },
    { status: 403, headers: { 'Cache-Control': 'no-store' } });
}
