import { readBody, respond } from '../../../lib/errors.ts';
import { dispatch } from '../../../lib/transport.ts';

export function POST(request: Request) {
  return respond(async () =>
    dispatch(request.headers.get('authorization'), await readBody(request, 2_000_000)),
  );
}
