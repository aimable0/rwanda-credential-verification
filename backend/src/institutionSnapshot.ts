import fs from "fs/promises";
import path from "path";
import { query } from "./db";
import { logger } from "./logger";

// A copy of the institutions table (code, name, wallet, status) kept on disk so that
// verification can still bind an on-chain issuer to an institution when PostgreSQL is
// down. It is rewritten after every HEC decision and on server start.

export interface SnapshotInstitution {
  code: string;
  name: string;
  walletAddress: string | null;
  status: string;
}

/** INSTITUTIONS_SNAPSHOT_PATH overrides the location (the tests use a temp file). */
export function snapshotPath(): string {
  return (
    process.env.INSTITUTIONS_SNAPSHOT_PATH ||
    path.resolve(__dirname, "../data/institutions-snapshot.json")
  );
}

/**
 * Reads every institution from the database and rewrites the snapshot file.
 * Best-effort: any failure is logged and swallowed, so callers never fail because
 * of it. Returns true when the file was written.
 */
export async function refreshInstitutionSnapshot(): Promise<boolean> {
  const file = snapshotPath();
  try {
    const result = await query(
      "SELECT code, name, wallet_address, accreditation_status FROM institutions ORDER BY code ASC",
    );
    const snapshot: SnapshotInstitution[] = result.rows.map((r: any) => ({
      code: r.code,
      name: r.name,
      walletAddress: r.wallet_address ?? null,
      status: r.accreditation_status,
    }));
    await fs.mkdir(path.dirname(file), { recursive: true });
    // Write to a temporary file and rename it, so a reader never sees half a file.
    const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(snapshot, null, 2) + "\n", "utf8");
    await fs.rename(tmp, file);
    return true;
  } catch (err) {
    logger.warn("Could not write the institution snapshot", { file }, err);
    return false;
  }
}

/** The snapshot's contents, or null when the file is missing or unreadable. */
export async function loadInstitutionSnapshot(): Promise<
  SnapshotInstitution[] | null
> {
  const file = snapshotPath();
  try {
    const parsed = JSON.parse(await fs.readFile(file, "utf8"));
    if (!Array.isArray(parsed)) throw new Error("Snapshot is not an array");
    return parsed as SnapshotInstitution[];
  } catch (err) {
    logger.warn("Could not read the institution snapshot", { file }, err);
    return null;
  }
}
