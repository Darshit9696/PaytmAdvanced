import fs from "node:fs";
import path from "node:path";

/**
 * Loads root .env values without overwriting variables already set in process.env.
 */
export function loadRootEnvIfPresent() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;

  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

function assertSafeTestDatabase() {
  loadRootEnvIfPresent();

  const candidateUrl = process.env.TEST_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim();
  if (!candidateUrl) {
    console.error(
      "❌ Refusing to run: neither TEST_DATABASE_URL nor DATABASE_URL is configured.\n" +
        '   Set TEST_DATABASE_URL="postgresql://postgres:postgres@localhost:5432/paypulse?sslmode=disable&connection_limit=50&pool_timeout=30&connect_timeout=30".'
    );
    process.exit(1);
  }

  let parsed: URL;
  try {
    parsed = new URL(candidateUrl);
  } catch {
    console.error(
      "❌ Refusing to run: TEST_DATABASE_URL / DATABASE_URL is not a valid URL."
    );
    process.exit(1);
  }

  const host = parsed.hostname.toLowerCase();
  const isLocalHost = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  const isCi = process.env.CI === "true" || process.env.GITHUB_ACTIONS === "true";
  const isCiContainerHost = isCi && (host === "postgres" || host === "db");

  if (!isLocalHost && !isCiContainerHost) {
    console.error(
      `❌ Refusing to run tests/load scripts against remote database host "${parsed.hostname}".\n` +
        "   Tests may only run against localhost / 127.0.0.1 or a CI service container.\n" +
        '   Set TEST_DATABASE_URL (e.g. "postgresql://postgres:postgres@localhost:5432/paypulse?sslmode=disable&connection_limit=50&pool_timeout=30&connect_timeout=30") and retry.'
    );
    process.exit(1);
  }

  // Ensure PrismaClient uses the validated local/CI test database URL
  process.env.DATABASE_URL = candidateUrl;
  if (process.env.TEST_DATABASE_URL?.trim()) {
    process.env.DIRECT_URL = process.env.TEST_DIRECT_URL?.trim() || candidateUrl;
  }
}

assertSafeTestDatabase();
