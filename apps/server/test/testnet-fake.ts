import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** a stand-in repo whose run.sh writes a log, waits a little, then records a green run (the real script's outputs) */
export function fakeRepo(): string {
  const root = mkdtempSync(join(tmpdir(), 'alpha-testnet-'));
  mkdirSync(join(root, 'tools', 'testnet-nightly'), { recursive: true });
  const script = join(root, 'tools', 'testnet-nightly', 'run.sh');
  writeFileSync(script, `#!/bin/bash
cd "$(dirname "$0")/../.."
mkdir -p data/testnet/nightly
L=data/testnet/nightly/2026-12-06T18-00-00.log
echo "log: $L"
echo "Tests  5 passed (5)" > "$L"
sleep 0.3
echo '{"date":"2026-12-06","ts":"2026-12-06T11:00:09Z","green":true,"exit":0,"passed":5,"failed":0,"panicMs":1300,"secs":9,"commit":"abc1234","log":"'$L'"}' >> data/testnet/nights.jsonl
`);
  chmodSync(script, 0o755);
  return root;
}
