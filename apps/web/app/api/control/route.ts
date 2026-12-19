import { identify } from '../../../lib/identity.ts';
import { act } from '../../../lib/actions.ts';
import { snapshot } from '../../../lib/store.ts';
import { checkOrigin, readBody, respond } from '../../../lib/errors.ts';

export function GET(request: Request) {
  return respond(async () => {
    const pages = new URL(request.url).searchParams.getAll('incidentPage');
    const page =
      pages.length === 0
        ? 1
        : pages.length === 1 && /^[1-9]\d{0,2}$/.test(pages[0])
          ? Number(pages[0])
          : 0;
    return snapshot(await identify(request.headers.get('cookie') ?? ''), page);
  });
}
export function POST(request: Request) {
  return respond(async () => {
    checkOrigin(request);
    const owner = await identify(request.headers.get('cookie') ?? '');
    return act(owner, await readBody(request));
  });
}
