// Regenerates the `categories` block inside worker.js from categories.json,
// so the RSS feed list can't drift between update-news.js (local) and
// worker.js (live). Run after editing categories.json:
//
//   npm run build:worker
//
// worker.js stays a single self-contained file — after running this, copy
// its contents into the Cloudflare Worker "Quick Edit" dashboard as usual.

const fs   = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

const categoriesConfig = JSON.parse(fs.readFileSync(path.join(ROOT, 'categories.json'), 'utf8'));

function buildCategoriesBlock() {
    const catEntries = Object.entries(categoriesConfig);
    const lines = ['const categories = {'];

    catEntries.forEach(([key, cfg], i) => {
        const nameWidth = Math.max(...cfg.feeds.map(f => f.name.length));
        lines.push(`    "${key}": [`);
        for (const feed of cfg.feeds) {
            const namePadded = `"${feed.name}",`.padEnd(nameWidth + 3);
            lines.push(`        { name: ${namePadded} url: "${feed.url}" },`);
        }
        lines.push(i === catEntries.length - 1 ? '    ]' : '    ],');
    });

    lines.push('};');
    return lines.join('\n');
}

const workerPath = path.join(ROOT, 'worker.js');
let worker = fs.readFileSync(workerPath, 'utf8');

const startIdx = worker.indexOf('const categories = {');
if (startIdx === -1) throw new Error('worker.js: could not find "const categories = {"');

const endIdx = worker.indexOf('\n};', startIdx);
if (endIdx === -1) throw new Error('worker.js: could not find end of categories block');

worker = worker.slice(0, startIdx) + buildCategoriesBlock() + worker.slice(endIdx + 3);

// js/strikes.js is an ES module shared with the site; the Quick Edit worker is one
// plain file, so its code is pasted in between the markers with `export` removed.
const BEGIN = '// BEGIN strikes.js';
const END   = '// END strikes.js';
const from = worker.indexOf(BEGIN);
const to   = worker.indexOf(END);
if (from === -1 || to === -1 || to < from) throw new Error('worker.js: strikes.js markers not found');
const strikesSrc = fs.readFileSync(path.join(ROOT, 'js', 'strikes.js'), 'utf8')
    .replace(/^export (?=const |function |async function )/gm, '')
    .trim();
if (/^\s*(?:import|export)\b/m.test(strikesSrc)) throw new Error('js/strikes.js: imports/exports left that the worker cannot inline');
worker = worker.slice(0, from) + BEGIN + '\n' + strikesSrc + '\n' + worker.slice(to);

fs.writeFileSync(workerPath, worker, 'utf8');
console.log('built: worker.js (categories from categories.json, strikes parser from js/strikes.js)');
