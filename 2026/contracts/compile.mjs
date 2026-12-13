import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import solc from 'solc';

const require = createRequire(import.meta.url);

/** Compiles one contract of this folder. Neither has an immutable value, so every deployment has the same code and the same hash. */
async function compile(name) {
  const file = `${name}.sol`;
  const input = {
    language: 'Solidity',
    sources: { [file]: { content: await readFile(new URL(file, import.meta.url), 'utf8') } },
    settings: {
      evmVersion: 'cancun',
      optimizer: { enabled: true, runs: 200 },
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object', 'evm.deployedBytecode.immutableReferences', 'evm.methodIdentifiers'] } },
    },
  };
  const result = JSON.parse(solc.compile(JSON.stringify(input), {
    import(path) {
      if (!path.startsWith('@openzeppelin/contracts/')) return { error: 'Unexpected Solidity import.' };
      return { contents: readFileSync(require.resolve(path), 'utf8') };
    },
  }));
  const errors = result.errors?.filter(error => error.severity === 'error') ?? [];
  if (errors.length) throw new Error(errors.map(error => error.formattedMessage).join('\n'));
  const { abi, evm } = result.contracts[file][name];
  if (Object.keys(evm.deployedBytecode.immutableReferences ?? {}).length) throw new Error(`${name} has immutable values, so its published hash would not match.`);
  const manifest = {
    compiler: solc.version(),
    runtimeSha256: createHash('sha256').update(Buffer.from(evm.deployedBytecode.object, 'hex')).digest('hex'),
    selectors: evm.methodIdentifiers,
  };
  return { abi, bytecode: `0x${evm.bytecode.object}`, manifest };
}

export const compileContract = () => compile('InkWrapped2026');
/** Carries the mint fees from Ink to St. Jude on Ethereum. */
export const compileBridge = () => compile('InkDonationBridge');

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await mkdir(new URL('build/', import.meta.url), { recursive: true });
  for (const [name, built, file] of [['InkWrapped2026', await compileContract(), 'manifest.json'], ['InkDonationBridge', await compileBridge(), 'bridge-manifest.json']]) {
    const { manifest, ...artifact } = built;
    await writeFile(new URL(`build/${name}.json`, import.meta.url), JSON.stringify(artifact, null, 2) + '\n');
    await writeFile(new URL(file, import.meta.url), JSON.stringify(manifest, null, 2) + '\n');
    console.log(`${name} · runtime SHA-256 ${manifest.runtimeSha256}`);
  }
}
