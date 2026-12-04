#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const opts = { report: null, count: null, baseline: '.ci/test-count-baseline.txt' };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--report' && argv[i + 1]) {
      opts.report = argv[++i];
    } else if (argv[i] === '--count' && argv[i + 1]) {
      opts.count = Number(argv[++i]);
    } else if (argv[i] === '--baseline' && argv[i + 1]) {
      opts.baseline = argv[++i];
    }
  }
  return opts;
}

function readVitestCount(reportPath) {
  const raw = fs.readFileSync(reportPath, 'utf8');
  const data = JSON.parse(raw);
  if (typeof data.numTotalTests === 'number') {
    return data.numTotalTests;
  }
  if (typeof data.numPassedTests === 'number') {
    return data.numPassedTests;
  }
  throw new Error(`Could not determine test count from ${reportPath}`);
}

function main() {
  if (process.env.SKIP_TEST_COUNT_CHECK === 'true') {
    console.log('Test-count guard skipped via SKIP_TEST_COUNT_CHECK=true.');
    return;
  }

  const opts = parseArgs(process.argv.slice(2));
  const baselinePath = path.resolve(opts.baseline);
  const baseline = Number(fs.readFileSync(baselinePath, 'utf8').trim());
  if (!Number.isFinite(baseline) || baseline < 0) {
    throw new Error(`Invalid baseline value in ${baselinePath}`);
  }

  let current = opts.count;
  if (current === null && opts.report) {
    current = readVitestCount(path.resolve(opts.report));
  }
  if (!Number.isFinite(current) || current < 0) {
    throw new Error('Provide --report <vitest-json> or --count <number>.');
  }

  if (current < baseline) {
    console.error(
      `ERROR: Test count decreased from baseline ${baseline} to ${current}. ` +
        'Add tests or apply the `skip-test-count-check` PR label if removal was intentional.'
    );
    process.exit(1);
  }

  console.log(`Test-count guard passed: ${current} tests (baseline: ${baseline}).`);
  if (current > baseline) {
    console.log(
      `NOTE: Test count grew (+${current - baseline}). Consider ratcheting .ci/test-count-baseline.txt to ${current}.`
    );
  }
}

main();
