import { syncLiveModels } from "@/lib/sync/live-sync";
import { triggerRemoteRevalidate } from "@/lib/sync/remote-revalidate";

async function main() {
  console.log("Syncing live models from OpenRouter and Artificial Analysis...");
  const result = await syncLiveModels();
  console.log(
    `Sync complete: ${result.autoPublishedModels} published, ${result.autoUpdatedPrices} prices updated, ${result.autoFilledSpecs} specs filled; staged ${result.stagedModels} models, ${result.stagedPrices} prices, ${result.stagedScores} scores (${result.aaMatched} matched with AA).`,
  );
  const revalidated = await triggerRemoteRevalidate();
  if (revalidated) {
    console.log("Remote cache revalidation succeeded.");
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
