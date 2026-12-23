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
//   LOCAL_CSV         (optional) read a local CSV file instead of the URL (for testing)

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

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

  // Keep the old file (and its "updated" time) when nothing changed, so the workflow makes no empty commits.
  try {
    const old = JSON.parse(await readFile(OUT, 'utf8'));
    if (JSON.stringify(old.rows) === JSON.stringify(rows) &&
        JSON.stringify(old.fields) === JSON.stringify(fields.map(({ key, label }) => ({ key, label })))) {
      console.log(`No changes (${rows.length} rows); ${OUT} left as is`);
      return;
    }
  } catch { /* no previous file */ }

  const out = {
    updated: new Date().toISOString(),
    count: rows.length,
    fields: fields.map(({ key, label }) => ({ key, label })),
    rows,
  };
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(out, null, 2) + '\n');
  console.log(`Wrote ${OUT}: ${rows.length} rows, ${fields.length} fields` +
    (approvalIdx >= 0 ? ` (only rows marked in "${headers[approvalIdx]}")` : ''));
}

main().catch((e) => { console.error('build-data failed:', e.message); process.exit(1); });
