import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

export const version = '7.14.0';
const checksums = {
  darwin_arm64: 'b52aed7d3aa89804d2622d4c1d2ea64e74fdb8c6bf99e0cbab85ee810fc2d153',
  darwin_x64: '2ddb2375df1ba07249ee17069e95467969d6fcd9bf677ea69e7849ffddd8ce2f',
  linux_x64: 'cc08761d3094fe8de338d8afb8825d444ff4a39668a6c1e97b58ed944431d6c0',
  linux_arm64: 'a0a057fb911f4fcdd6de0c80e327cf91cc5581cb6d266766d70cb7106af3f895',
};

export function verifyBinary(bytes, platform, arch) {
  const expected = checksums[`${platform}_${arch}`];
  if (!expected) throw new Error(`Unsupported ASC CLI platform: ${platform}/${arch}`);
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw new Error('ASC CLI checksum mismatch');
}

export async function install() {
  const { platform, arch } = process;
  if (!checksums[`${platform}_${arch}`]) throw new Error(`Unsupported ASC CLI platform: ${platform}/${arch}`);
  const binary = fileURLToPath(new URL(`../../.scratch/asc-cli/${version}/asc`, import.meta.url));
  if (!existsSync(binary)) {
    const os = platform === 'darwin' ? 'macOS' : 'linux';
    const cpu = arch === 'x64' ? 'amd64' : 'arm64';
    const response = await fetch(`https://github.com/rorkai/App-Store-Connect-CLI/releases/download/${version}/asc_${version}_${os}_${cpu}`);
    if (!response.ok) throw new Error(`ASC CLI download failed: HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    verifyBinary(bytes, platform, arch);
    mkdirSync(dirname(binary), { recursive: true });
    writeFileSync(`${binary}.next`, bytes, { mode: 0o700 });
    renameSync(`${binary}.next`, binary);
  }
  verifyBinary(readFileSync(binary), platform, arch);
  chmodSync(binary, 0o700);
  return binary;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const binary = await install();
  if (process.argv[2] === '--install') {
    console.log(binary);
  } else {
    const result = spawnSync(binary, process.argv.slice(2), {
      stdio: 'inherit', env: { ...process.env, DO_NOT_TRACK: '1' },
    });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  }
}
