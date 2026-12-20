// Build the Rust compositor from native/compositor and install it into
// node_modules/@remotion/compositor-<platform> so Remotion uses the new binary.
import {execFileSync} from 'node:child_process';
import {copyFileSync, existsSync, mkdirSync, statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const compositorDir = path.join(root, 'native', 'compositor');

const getTarget = () => {
  if (process.platform === 'darwin' && process.arch === 'arm64') {
    return 'aarch64-apple-darwin';
  }
  if (process.platform === 'darwin' && process.arch === 'x64') {
    return 'x86_64-apple-darwin';
  }
  if (process.platform === 'linux' && process.arch === 'x64') {
    return 'x86_64-unknown-linux-gnu';
  }
  if (process.platform === 'linux' && process.arch === 'arm64') {
    return 'aarch64-unknown-linux-gnu';
  }
  throw new Error(`Chưa hỗ trợ nền tảng: ${process.platform} ${process.arch}`);
};

const pkgByTarget = {
  'aarch64-apple-darwin': '@remotion/compositor-darwin-arm64',
  'x86_64-apple-darwin': '@remotion/compositor-darwin-x64',
  'x86_64-unknown-linux-gnu': '@remotion/compositor-linux-x64-gnu',
  'aarch64-unknown-linux-gnu': '@remotion/compositor-linux-arm64-gnu',
};

const target = getTarget();

if (!existsSync(path.join(compositorDir, 'ffmpeg', 'sys', 'zips', `${target}.gz`))) {
  console.log(`Đang tải FFmpeg cho ${target}...`);
  execFileSync(process.execPath, ['ffmpeg/download.mjs', 'archives', target], {
    cwd: compositorDir,
    stdio: 'inherit',
  });
}

const rustflags = target.includes('darwin')
  ? '-C link-args=-Wl,-headerpad_max_install_names'
  : '';

console.log(`Đang build Rust compositor (${target})...`);
execFileSync('cargo', ['build', '--release', '--locked'], {
  cwd: compositorDir,
  stdio: 'inherit',
  env: {...process.env, RUSTFLAGS: rustflags},
});

const built = path.join(compositorDir, 'target', 'release', 'remotion');
if (!existsSync(built)) {
  throw new Error(`Không thấy binary: ${built}`);
}

const pkgName = pkgByTarget[target];
const destDir = path.join(root, 'node_modules', pkgName);
if (!existsSync(destDir)) {
  mkdirSync(destDir, {recursive: true});
}
const dest = path.join(destDir, 'remotion');
copyFileSync(built, dest);

const size = (statSync(dest).size / 1024 / 1024).toFixed(2);
console.log(`Đã chép binary mới vào ${path.relative(root, dest)} (${size} MB).`);
console.log('Khởi động lại server (npm run dashboard) để dùng binary mới.');
