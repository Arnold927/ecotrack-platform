/** --name value and --flag, nothing more. */
export function parseArgs(argv: string[]): { values: Record<string, string>; flags: Set<string> } {
  const values: Record<string, string> = {}; const flags = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]; if (!a.startsWith('--')) continue;
    const key = a.slice(2); const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) { values[key] = next; i++; } else flags.add(key);
  }
  return { values, flags };
}
