import { syncLiveModels } from "@/lib/sync/live-sync";

async function main() {
  console.log(
    "Staging live models from OpenRouter and Artificial Analysis into staging_changes...",
  );
  const result = await syncLiveModels();
  console.log(
    `Staging complete: ${result.stagedModels} models, ${result.stagedPrices} prices, ${result.stagedScores} scores staged (${result.aaMatched} matched with AA).`,
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
