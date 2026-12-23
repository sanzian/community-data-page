#!/usr/bin/env node
// Fetches the published Google Sheet (CSV), cleans it up and writes data/data.json.
// No dependencies: Node 18+ (built-in fetch).
//
// Environment variables:
//   SHEET_CSV_URL     (required) the "Publish to web" CSV link of the sheet tab to publish
//   EXCLUDE_COLUMNS   (optional) comma-separated column headers to drop
//                     default: "Timestamp,Email Address,Email,Approved"
//   APPROVAL_COLUMN   (optional) header of a moderation column; when that column exists, only rows
//                     whose value is yes / true / approved / x are published. default: "Approved"
//   OUT_FILE          (optional) default: data/data.json
//   GROUP_COLUMNS     (optional) columns to make browse lists for, as "Header:file" pairs.
//                     default: "Category:categories,Neighborhood:neighborhoods"
//                     -> data/categories.json and data/neighborhoods.json (unique values, A-Z, with counts).
//                     A listed column that isn't in the sheet is skipped with a warning.
//   LOCAL_CSV         (optional) read a local CSV file instead of the URL (for testing)

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const URL_ = process.env.SHEET_CSV_URL;
const LOCAL = process.env.LOCAL_CSV;
const OUT = process.env.OUT_FILE || 'data/data.json';
const APPROVAL = (process.env.APPROVAL_COLUMN ?? 'Approved').trim();
const EXCLUDE = new Set(
  (process.env.EXCLUDE_COLUMNS ?? 'Timestamp,Email Address,Email,Approved')
    .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
);

// RFC 4180 CSV parser: quoted fields, "" escapes, commas and newlines inside quotes.
function parseCSV(text) {
  const rows = [];
  let row = [], field = '', i = 0, q = false;
  text = text.replace(/^﻿/, '');
  while (i < text.length) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        q = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"') { q = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; i++; continue; }
    if (c === '\r') { i++; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += c; i++;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// "What's your neighborhood?" -> "whats_your_neighborhood"
function keyOf(label, used) {
  let k = label.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'field';
  let n = k, i = 2;
  while (used.has(n)) n = `${k}_${i++}`;
  used.add(n);
  return n;
}

const GROUPS = (process.env.GROUP_COLUMNS ?? 'Category:categories,Neighborhood:neighborhoods')
  .split(',').map((s) => s.trim()).filter(Boolean)
  .map((s) => { const [label, file] = s.split(':').map((x) => x.trim()); return { label, file: file || label.toLowerCase() }; });

// "Old Town" -> "old-town" (used in page links like #neighborhood=old-town)
function slugOf(name, used) {
  let k = name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
  let n = k, i = 2;
  while (used.has(n)) n = `${k}-${i++}`;
  used.add(n);
  return n;
}

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

// Write a JSON file only when its content (ignoring "updated") changed, so the workflow makes no empty commits.
async function writeIfChanged(file, body) {
  try {
    const { updated, ...old } = JSON.parse(await readFile(file, 'utf8'));
    if (JSON.stringify(old) === JSON.stringify(body)) { console.log(`No changes: ${file}`); return; }
  } catch { /* no previous file */ }
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ updated: new Date().toISOString(), ...body }, null, 2) + '\n');
  console.log(`Wrote ${file}`);
}

const isApproved = (v) => /^(y|yes|true|approved|x|1)$/i.test(String(v).trim());

async function main() {
  let csv;
  if (LOCAL) csv = await readFile(LOCAL, 'utf8');
  else {
    if (!URL_) throw new Error('SHEET_CSV_URL is not set');
    const res = await fetch(URL_, { redirect: 'follow' });
    if (!res.ok) throw new Error(`Sheet download failed: HTTP ${res.status}`);
    csv = await res.text();
    if (/^\s*<!doctype html|<html/i.test(csv)) throw new Error('Got an HTML page, not CSV: is the sheet published to the web as CSV?');
  }

  const table = parseCSV(csv).filter((r) => r.some((c) => c.trim() !== ''));
  if (!table.length) throw new Error('The sheet is empty');
  const headers = table[0].map((h) => h.trim());
  const approvalIdx = headers.findIndex((h) => h.toLowerCase() === APPROVAL.toLowerCase());

  const used = new Set();
  const fields = [];
  headers.forEach((label, idx) => {
    if (!label || EXCLUDE.has(label.toLowerCase())) return;
    fields.push({ key: keyOf(label, used), label, idx });
  });

  const rows = [];
  for (const r of table.slice(1)) {
    if (approvalIdx >= 0 && !isApproved(r[approvalIdx] ?? '')) continue;
    const o = {};
    for (const f of fields) o[f.key] = (r[f.idx] ?? '').trim();
    if (Object.values(o).some((v) => v !== '')) rows.push(o);
  }

  const outFields = fields.map(({ key, label }) => ({ key, label }));
  await writeIfChanged(OUT, { count: rows.length, fields: outFields, rows });
  console.log(`  ${rows.length} rows, ${fields.length} fields` +
    (approvalIdx >= 0 ? ` (only rows marked in "${headers[approvalIdx]}")` : ''));

  // Browse lists: unique values of each group column, sorted A-Z, with how many entries have each.
  for (const g of GROUPS) {
    const f = fields.find((x) => x.label.toLowerCase() === g.label.toLowerCase());
    if (!f) { console.warn(`  warning: no "${g.label}" column, ${g.file}.json not written`); continue; }
    const counts = new Map();
    for (const r of rows) if (r[f.key]) counts.set(r[f.key], (counts.get(r[f.key]) || 0) + 1);
    const used = new Set();
    const items = [...counts.keys()].sort(collator.compare)
      .map((name) => ({ name, slug: slugOf(name, used), count: counts.get(name) }));
    await writeIfChanged(join(dirname(OUT), `${g.file}.json`), { field: f.label, key: f.key, count: items.length, items });
    console.log(`  ${g.file}: ${items.map((i) => i.name).join(', ') || '(none)'}`);
  }
}

main().catch((e) => { console.error('build-data failed:', e.message); process.exit(1); });
