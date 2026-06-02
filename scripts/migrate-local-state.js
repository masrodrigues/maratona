const fs = require("node:fs/promises");
const path = require("node:path");

const SUPABASE_URL = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const DB_PATH = path.join(__dirname, "..", "data", "db.json");

async function main() {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY antes de migrar.");
  }

  const payload = JSON.parse(await fs.readFile(DB_PATH, "utf8"));
  const response = await fetch(`${SUPABASE_URL}/rest/v1/app_state?on_conflict=id`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify({
      id: "main",
      payload,
      updated_at: new Date().toISOString(),
    }),
  });

  if (!response.ok) {
    throw new Error(`Falha ao migrar dados: ${response.status} ${await response.text()}`);
  }

  console.log("Dados locais enviados para o Supabase.");
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
