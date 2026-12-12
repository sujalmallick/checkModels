import { syncLiveModels } from "@/lib/sync/live-sync";

async function main() {
  const replace = process.argv.includes("--replace");
  console.log("Syncing live models from OpenRouter and Artificial Analysis...");
  const result = await syncLiveModels({ replace });
  console.log(
    `Live sync complete: ${result.modelsSynced} models synced (${result.aaMatched} matched with Artificial Analysis benchmarks).`,
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
