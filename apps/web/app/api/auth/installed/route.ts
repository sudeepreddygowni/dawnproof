import { startGitHub } from '../../../../lib/identity.ts';

export async function GET(request: Request) {
  try {
    return await startGitHub(request, true);
  } catch {
    return new Response(null, {
      status: 303,
      headers: {
        Location: '/login?error=auth',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      },
    });
  }
}
