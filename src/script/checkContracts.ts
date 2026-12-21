import { validateContractCatalog } from "../contracts.js";
import { isMain } from "../isMain.js";

/**
 * Fail the process when data/contracts does not match the contract schema.
 * Unlike check:tokens, this is a hard gate: names are shown in transaction review.
 * Source records store a project slug. The package build resolves the name and logo.
 */
function checkContracts(): void {
  const contractErrors = validateContractCatalog();
  if (contractErrors.length > 0) {
    console.error(`❌ Contract catalog invalid (${contractErrors.length}):`);
    for (const error of contractErrors) {
      console.error(`  ${error}`);
    }
    process.exitCode = 1;
    return;
  }
  console.info("✅ Contract catalog valid");
}

if (isMain(import.meta.url)) {
  checkContracts();
}

export default checkContracts;
