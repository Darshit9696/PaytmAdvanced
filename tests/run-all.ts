import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const testsDir = path.resolve(process.cwd(), "tests");
const testFiles = fs
  .readdirSync(testsDir)
  .filter((name) => name.endsWith(".test.ts"))
  .sort();

if (testFiles.length === 0) {
  console.error("No *.test.ts files found in tests/");
  process.exit(1);
}

console.log(`🧪 Running ${testFiles.length} test suite(s): ${testFiles.join(", ")}\n`);

const failed: string[] = [];

for (const file of testFiles) {
  const fullPath = path.join("tests", file);
  console.log(`\n==================== ${fullPath} ====================`);
  const res = spawnSync("npx", ["tsx", fullPath], {
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  if (res.status !== 0) {
    failed.push(fullPath);
  }
}

console.log("\n==================== TEST SUMMARY ====================");
console.log(`Total suites: ${testFiles.length}, Failed: ${failed.length}`);
if (failed.length > 0) {
  console.error(`Failed suites: ${failed.join(", ")}`);
  process.exit(1);
}
console.log("All test suites passed.");
