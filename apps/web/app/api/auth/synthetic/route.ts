import { checkOrigin, respond } from "../../../../lib/errors.ts";
import { syntheticLogin } from "../../../../lib/identity.ts";

export async function POST(request: Request) {
  return respond(async () => {
    checkOrigin(request);
    const user = new URL(request.url).searchParams.get("user");
    return syntheticLogin(request, user ?? "");
  });
}
