#!/usr/bin/env node
// Turns an accepted "New location" issue into a player report in data/locations.json.
// Run by .github/workflows/accept-location.yml when a maintainer labels an issue "accepted".
// The issue body is untrusted text: it arrives in an environment variable, is parsed field by
// field, validated and length-capped, and only ever written as JSON.
//   ISSUE_NUMBER=12 ISSUE_URL=https://github.com/... ISSUE_BODY="$(cat body.md)" node tools/accept-issue.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { slugify } from '../js/places.js';
import { parseState } from '../js/state.js';

const LIMIT = 16384; // the game world, in metres, on each axis

/** Reads a GitHub issue-form body ("### Label" then the answer) into { label: answer }. */
export function readForm(body) {
  const out = {};
  for (const part of String(body || '').replace(/\r\n/g, '\n').split(/^### /m).slice(1)) {
    const nl = part.indexOf('\n');
    const label = part.slice(0, nl < 0 ? undefined : nl).trim(), value = nl < 0 ? '' : part.slice(nl + 1).trim();
    out[label] = value === '_No response_' ? '' : value;
  }
  return out;
}

/** Builds a validated player report from an issue, or throws an Error explaining what to fix. */
export function reportFromIssue(body, { number, url, today, categories }) {
  const f = readForm(body);
  const pick = re => Object.entries(f).find(([k]) => re.test(k))?.[1] || '';
  const title = pick(/^what is it/i).replace(/\s+/g, ' ').slice(0, 80);
  if (!title) throw new Error('The "What is it?" answer is empty.');
  const catName = pick(/^category/i).trim().toLowerCase();
  const cat = categories.find(c => c.name.toLowerCase() === catName || c.id === catName);
  if (!cat) throw new Error(`Unknown category "${catName}".`);
  // Coordinates from the form, else from a pin in the pasted map link.
  let x, y;
  const m = pick(/^game coordinates/i).match(/(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)/);
  if (m) [x, y] = [Number(m[1]), Number(m[2])];
  else {
    const link = pick(/^map link/i), hash = link.includes('#') ? link.slice(link.indexOf('#') + 1) : '';
    const st = parseState(hash);
    if (st.pins[0]) ({ x, y } = st.pins[0]);
    else if (st.view) ({ x, y } = st.view);
  }
  if (![x, y].every(Number.isFinite) || Math.abs(x) > LIMIT || Math.abs(y) > LIMIT) throw new Error('No usable game coordinates (x,y in metres).');
  const note = pick(/^details/i).replace(/\s+/g, ' ').slice(0, 280);
  return {
    id: `player:${slugify(title).slice(0, 48)}-${Number(number)}`, title, category: cat.id, x: Math.round(x), y: Math.round(y),
    region: '', note, tags: ['Player report'], verification: 'player_report', source: url, lastChecked: today,
  };
}

/** Adds or replaces (same issue number) a report; returns the new list. */
export function mergeReport(list, report) {
  const n = report.id.match(/-(\d+)$/)[1];
  return [...list.filter(l => !(l.id.startsWith('player:') && l.id.endsWith('-' + n))), report];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
  const read = p => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
  try {
    const report = reportFromIssue(process.env.ISSUE_BODY, { number: process.env.ISSUE_NUMBER, url: process.env.ISSUE_URL, today: new Date().toISOString().slice(0, 10), categories: read('data/categories.json') });
    writeFileSync(join(ROOT, 'data/locations.json'), JSON.stringify(mergeReport(read('data/locations.json'), report), null, 2) + '\n');
    console.log(JSON.stringify(report));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
