import { z } from "zod";
import {
  checkOrigin,
  Problem,
  readBody,
  respond,
} from "../../../lib/errors.ts";
import { signOut } from "../../../lib/identity.ts";

export async function POST(request: Request) {
  return respond(async () => {
    checkOrigin(request);
    if (!z.strictObject({}).safeParse(await readBody(request, 256)).success) {
      throw new Problem(400, "Expected an empty JSON object.");
    }
    return signOut(request);
  });
}
