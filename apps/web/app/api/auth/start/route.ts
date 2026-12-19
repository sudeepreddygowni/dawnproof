import { respond } from "../../../../lib/errors.ts";
import { startGitHub } from "../../../../lib/identity.ts";

export async function GET(request: Request) {
  return respond(() => startGitHub(request));
}
