import { checkDappCatalog } from "../dappCheck.js";
import { isMain } from "../isMain.js";

/**
 * Fail when the dapp catalog is wrong. Contract logos are checked separately.
 */
function checkDapps(): void {
  const { errors } = checkDappCatalog();
  if (errors.length > 0) {
    console.error(`❌ Dapp catalog invalid (${errors.length}):`);
    for (const error of errors) {
      console.error(`  ${error}`);
    }
    process.exitCode = 1;
    return;
  }
  console.info("✅ Dapp catalog valid");
}

if (isMain(import.meta.url)) {
  checkDapps();
}

export default checkDapps;
