import { identify } from '../../../lib/identity.ts';
import { act } from '../../../lib/actions.ts';
import { snapshot } from '../../../lib/store.ts';
import { checkOrigin, readBody, respond } from '../../../lib/errors.ts';

export function GET(request: Request) {
  return respond(async () => snapshot(await identify(request.headers.get('cookie') ?? '')));
}
export function POST(request: Request) {
  return respond(async () => {
    checkOrigin(request);
    const owner = await identify(request.headers.get('cookie') ?? '');
    return act(owner, await readBody(request));
  });
}
