// Byte-identical suites for historical recipes and receipts only. These do
// not replace the current suites in Playwright or in current-source checks.
import { readArchivedGitSource } from "./archived-git-source.mjs";

export function readHistoricalSvgQualificationSuite() {
  return readArchivedGitSource("51baf25e41ce2fa07b27c4dd05891549bb479ad3", "tests/browser/image-conversions.spec.ts",
    "262ec202fde2f1029bc32a86a4b8d5c5afdb948255bae6b7366baa22d9a15f49");
}
export function readHistoricalPrivacySuite(repaired = true) {
  return repaired ? readArchivedGitSource("7b04529ba6b9a701b8e93fad50f62da68781c0e2", "tests/browser/privacy-offline.spec.ts",
    "1eb56a57f9e41110718747d774dc4607875589ed354496788888b722cc9ef540")
    : readArchivedGitSource("ec9fb511f272352c0641ebf7ad72562350c14142", "tests/browser/privacy-offline.spec.ts",
      "3cf518ffd0d244bec985664bf5eadd670cf2dacd98754a40cbdb2417b0ddfc7e");
}
