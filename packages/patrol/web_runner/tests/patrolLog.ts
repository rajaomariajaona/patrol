type PatrolLogEntry =
  | { type: "error"; message: string }
  | { type: "test"; name: string; status: "failure" | "start"; error?: string }

/** Prints an entry that patrol_cli reads, as PatrolLogWriter does in Dart. */
export function writePatrolLog(entry: PatrolLogEntry) {
  // eslint-disable-next-line no-console
  console.log(`PATROL_LOG ${JSON.stringify({ timestamp: new Date().toISOString(), ...entry })}`)
}
