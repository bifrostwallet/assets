import * as fs from "node:fs";
import { droppedCoingeckoIds, droppedCoingeckoIdsReport, fetchCoinList } from "../coingeckoIds.js";
import { isMain } from "../isMain.js";

/**
 * Fail when CoinGecko no longer lists a coingeckoId the catalog uses.
 * Run nightly, not on pull requests: it depends on CoinGecko's live coin list.
 * A coin list that cannot be fetched fails the run too, so a silent night is a clean night.
 */
async function checkCoingeckoIds(fetchImpl: typeof fetch = fetch): Promise<number> {
  const dropped = droppedCoingeckoIds(await fetchCoinList(fetchImpl));
  const report = droppedCoingeckoIdsReport(dropped);
  console.info(report);
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) fs.appendFileSync(summaryPath, report);
  return dropped.length;
}

if (isMain(import.meta.url)) {
  checkCoingeckoIds().then(
    (count) => {
      if (count > 0) process.exitCode = 1;
    },
    (error: unknown) => {
      console.error(
        `❌ CoinGecko ids not checked: ${error instanceof Error ? error.message : String(error)}`,
      );
      process.exitCode = 1;
    },
  );
}

export default checkCoingeckoIds;
