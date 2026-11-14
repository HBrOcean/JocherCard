// BlockForge frontend build: bundles src/main.js + blockly into dist/
import * as esbuild from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';

const watch = process.argv.includes('--watch');

const options = {
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: false,
  sourcemap: true,
  outfile: 'dist/app.js',
  logLevel: 'info',
};

mkdirSync('dist', { recursive: true });

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
} else {
  await esbuild.build(options);
  copyFileSync('src/index.html', 'dist/index.html');
  copyFileSync('src/style.css', 'dist/style.css');
}
