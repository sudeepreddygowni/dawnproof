import { identify } from '../../../../lib/identity.ts';
import { respond } from '../../../../lib/errors.ts';
import { download } from '../../../../lib/reports.ts';

export function GET(request: Request, context: { params: Promise<{ shift: string }> }) {
  return respond(async () =>
    download(
      await identify(request.headers.get('cookie') ?? ''),
      (await context.params).shift,
      new URL(request.url).searchParams.get('format'),
    ),
  );
}
