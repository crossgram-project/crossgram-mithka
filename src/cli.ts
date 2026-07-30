import path from "node:path";
import process from "node:process";

import { patchMithka, patchMithkaTdjsonHelper } from "./patch.js";

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (command !== "patch-app" && command !== "patch-native-helper") {
    throw new Error(
      "Usage: yarn patch:source --source <Mithka checkout> or " +
        "yarn patch:native-helper --source <mithka-tdjson checkout>",
    );
  }
  const sourceIndex = args.indexOf("--source");
  if (sourceIndex < 0 || !args[sourceIndex + 1]) {
    throw new Error("--source <checkout> is required");
  }
  const root = path.resolve(args[sourceIndex + 1]);
  const result = command === "patch-app"
    ? await patchMithka(root)
    : await patchMithkaTdjsonHelper(root);
  for (const file of result.changedFiles) process.stdout.write(`patched ${file}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  process.exitCode = 1;
});

