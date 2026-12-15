#!/usr/bin/env bun
import { watch } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const root = import.meta.dir;
const pkg = JSON.parse(await readFile(`${root}/package.json`, 'utf8'));

async function build() {
    const started = performance.now();
    const result = await Bun.build({
        entrypoints: [`${root}/src/main.ts`],
        target: 'browser',
        format: 'iife',
        minify: false,
        define: { SERAPHIM_VERSION: JSON.stringify(pkg.version) },
    });

    if (!result.success) {
        for (const message of result.logs) {
            console.error(message);
        }
        return false;
    }

    const header = (await readFile(`${root}/src/header.txt`, 'utf8')).replace('[[VERSION]]', pkg.version);
    const code = await result.outputs[0].text();

    await mkdir(`${root}/dist`, { recursive: true });
    await writeFile(`${root}/dist/seraphim-xcloud.user.js`, `${header}\n${code}`);
    await writeFile(`${root}/dist/seraphim-xcloud.meta.js`, header);

    console.log(`built dist/seraphim-xcloud.user.js v${pkg.version} (${(code.length / 1024).toFixed(1)} KB) in ${Math.round(performance.now() - started)} ms`);
    return true;
}

const ok = await build();

if (process.argv.includes('--watch')) {
    let pending: Timer | undefined;
    watch(`${root}/src`, { recursive: true }, () => {
        clearTimeout(pending);
        pending = setTimeout(build, 100);
    });
    console.log('watching src/ ...');
} else if (!ok) {
    process.exit(1);
}
