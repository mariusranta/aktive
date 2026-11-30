import { Pool } from "@neondatabase/serverless";
import { createAccount, RuleError, type Account } from "./model";

function connect() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new RuleError("Account storage is not configured.", 503);
  return new Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000 });
}

export async function accountTransaction<T>(
  owner: string, initialZone: string, useAccount: (account: Account) => T,
) {
  const pool = connect();
  try {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      let result = await client.query<{ state: Account }>(
        "SELECT state FROM aktive_accounts WHERE owner = $1 FOR UPDATE", [owner],
      );
      if (!result.rows.length) {
        await client.query(
          "INSERT INTO aktive_accounts (owner, state) VALUES ($1, $2::jsonb) ON CONFLICT (owner) DO NOTHING",
          [owner, JSON.stringify(createAccount(initialZone))],
        );
        result = await client.query<{ state: Account }>(
          "SELECT state FROM aktive_accounts WHERE owner = $1 FOR UPDATE", [owner],
        );
      }
      const account = result.rows[0].state;
      const revision = account.revision;
      const output = useAccount(account);
      if (account.revision !== revision) {
        await client.query(
          "UPDATE aktive_accounts SET state = $2::jsonb, updated_at = now() WHERE owner = $1",
          [owner, JSON.stringify(account)],
        );
      }
      await client.query("COMMIT");
      return output;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}
