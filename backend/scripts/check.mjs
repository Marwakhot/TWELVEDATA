// Run every feature check from the terminal: node scripts/check.mjs [baseUrl] [symbol]
import { runChecks } from '../public/checks.js';

const base = process.argv[2] || 'http://localhost:8080';
const symbol = process.argv[3] || 'BTC/USD';
const mark = { pass: 'PASS', warn: 'WARN', fail: 'FAIL', skip: 'SKIP' };
let group = '';
const results = await runChecks(base, (r) => {
  if (r.group !== group) {
    group = r.group;
    console.log(`\n## ${group}`);
  }
  console.log(`[${mark[r.status]}] ${r.feature} (${r.ms} ms)\n       ${r.detail}`);
}, { symbol });
const t = (s) => results.filter((r) => r.status === s).length;
console.log(`\n${t('pass')} working, ${t('warn')} partly working, ${t('fail')} not working, ${t('skip')} skipped`);
process.exit(t('fail') ? 1 : 0);
