import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));

// Visual Studio ships these tools outside PATH on a default Windows install.
if (process.platform === 'win32') {
  const env = process.env;
  const vs = join(env['ProgramFiles(x86)'], 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  const paths = [join(env.LOCALAPPDATA, 'Programs', 'Blood', 'bin')];
  if (existsSync(vs)) {
    const root = execFileSync(vs, ['-latest', '-products', '*', '-requires',
      'Microsoft.VisualStudio.Component.VC.Llvm.Clang', '-property', 'installationPath'],
    { encoding: 'utf8' }).trim();
    if (root) paths.push(join(root, 'VC', 'Tools', 'Llvm', 'x64', 'bin'));
  }
  env.PATH = [env.PATH, ...paths].join(delimiter);
}

function blood(...args) {
  execFileSync('blood', args, { stdio: 'inherit' });
}
if (process.argv.includes('--test')) {
  blood('check');
  blood('lint');
  blood('test');
}

blood('build', '--target', 'wasm32-unknown-unknown', '--emit', 'cdylib', '-o', 'web/engine.wasm');

// Bundle the static site as one portable HTML file. No server, CDN or package install.
const read = file => readFileSync('web/' + file, 'utf8');
const data = (file, mime) => 'data:' + mime + ';base64,' + readFileSync('web/' + file).toString('base64');
const app = read('app.js').replace(/from '\.\/([\w-]+\.js)'/g, (_, file) =>
  "from '" + data(file, 'text/javascript') + "'");
const html = read('index.html')
  .replaceAll('mark.svg', data('mark.svg', 'image/svg+xml'))
  .replace('<link rel="stylesheet" href="style.css">', () => '<style>' + read('style.css') + '</style>')
  .replace('<script type="module" src="app.js"></script>', () =>
    '<script type="module">\nconst bundledWasm = "' + data('engine.wasm', 'application/wasm') +
    '";\n' + app + '\n</script>');
mkdirSync('dist', { recursive: true });
writeFileSync('dist/BloodChart.html', html);
console.log('Built dist/BloodChart.html and web/engine.wasm');
