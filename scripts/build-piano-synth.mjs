import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
const root = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(root, 'src/piano-synth');
const worklet = await build({ entryPoints: [path.join(source, 'worklet.js')], bundle: true, format: 'iife', target: ['es2020'], write: false, minify: true, legalComments: 'none' });
await writeFile(path.join(source, 'generated-worklet.js'), `// Generated from the in-project DSP source. Do not edit.\nexport const WORKLET_SOURCE = ${JSON.stringify(worklet.outputFiles[0].text)};\n`);
await build({ entryPoints: [path.join(source, 'client.js')], bundle: true, format: 'esm', target: ['es2020'], outfile: path.join(root, 'src/piano-synth/bundle.js'), minify: true, legalComments: 'none' });
