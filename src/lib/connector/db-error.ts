// A database error in a connector tool, shown as itself rather than hidden
// behind "couldn't find your profile". Only the Postgres error code goes in
// the message and in connector_calls.error, never the query or any input.

const SAFE_CODE = /^[A-Z0-9]{1,10}$/;

/** The chat message and connector_calls code for a database error. */
export function dbProblem(error: { code?: string | null }): {
  message: string;
  code: string;
} {
  const code =
    error.code && SAFE_CODE.test(error.code) ? error.code : "unknown";
  return {
    message: `Forkcast's database refused this request (error ${code}). The server may be missing a database migration; nothing was saved.`,
    code: `db_${code}`,
  };
}
