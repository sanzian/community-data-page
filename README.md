# Community Data Page (proof of concept)

A free pipeline: **Google Form → Google Sheet → GitHub Action → GitHub Pages → Squarespace**.

```
People fill in the Google Form
        │ (answers land automatically)
        ▼
Google Sheet ── "Public" tab, published to the web as CSV
        │ (GitHub Action, every 30 min or on demand)
        ▼
scripts/build-data.mjs → data/data.json          (all approved entries)
                         data/categories.json    (unique categories, A-Z)
                         data/neighborhoods.json (unique neighborhoods, A-Z)
        │ (committed to the repo)
        ▼
GitHub Pages serves index.html + data/*.json
        │
        ▼
Squarespace page embeds it (iframe, or Code Block that reads data.json)
```

Everything here is free: Google Forms/Sheets, a public GitHub repo, GitHub Actions minutes for public repos, GitHub Pages.

## Files

| File | What it does |
|---|---|
| `index.html` | The page. Browse links for each category and neighborhood, search, and two dropdowns that combine (e.g. neighborhood, then category). Settings at the top of the script. |
| `scripts/build-data.mjs` | Downloads the sheet's CSV, drops private columns, keeps only approved rows, writes `data/data.json` plus `data/categories.json` and `data/neighborhoods.json`. No dependencies (Node 18+). |
| `.github/workflows/build-data.yml` | Runs the script every 30 minutes (and on demand), commits `data/` when it changed, publishes the site to GitHub Pages. |
| `data/*.json` | The published data (built from `sample/sample.csv` for now). |
| `sample/sample.csv` | Example sheet export for local testing. |

---

## 1. Build the Google Form

1. Go to <https://forms.google.com> → **Blank form**. Give it a title (e.g. "Community Directory submission").
2. Add the questions. **The question text becomes the column header and the label on the page**, so keep it short:
   - **Name** (Short answer, required) – shown as the card title
   - **Category** (Dropdown, required) – a browse link, a filter and a tag on each card
   - **Neighborhood** (Dropdown, required) – same as Category
   - Use **Dropdown** (or Multiple choice) for these two, not Short answer: every different spelling ("Old Town", "old town ", "Oldtown") would become its own link. One answer per entry; Checkboxes (several answers) are not supported.
   - **Description** (Paragraph)
   - **Website** (Short answer; Response validation → Text → URL)
3. **Settings → Responses**: "Collect email addresses" is optional. If you turn it on, the email is **not** published (it is dropped by the build script and should stay out of the public tab, see step 2).
4. Click **Send** to get the link to share, or the `<>` embed code if you want the form itself on Squarespace too.

## 2. Build the Google Sheet

1. In the form: **Responses** tab → **Link to Sheets** → *Create a new spreadsheet*. Google creates a sheet with a tab named **Form Responses 1** (columns: Timestamp, then one per question).
2. **Add a moderation column** (recommended for anything public): in *Form Responses 1*, in the first empty column to the right, type the header **Approved**. Select that whole column below the header and choose **Insert → Checkbox**. Tick the box to publish an entry; unticked rows are never published.
   - Don't want moderation? Skip this column; then every response is published.
3. **Make a public tab** so private data can never leak. Publishing a sheet tab makes **everything in that tab** readable by anyone with the link, so publish a tab that only has the public columns:
   - Add a tab (`+` at the bottom), name it **Public**.
   - In cell **A1** of *Public*, paste (adjust the column letters to your sheet – here C=Name … G=Website, H=Approved):
     ```
     =QUERY('Form Responses 1'!A:H, "select C, D, E, F, G where H = TRUE", 1)
     ```
     This copies only approved (ticked) rows and only the public columns, with their headers, and updates by itself.
     Without the Approved column, use `"select C, D, E, F, G where C is not null"` instead.
4. **Publish the Public tab as CSV**: **File → Share → Publish to web** → under *Link*, choose the tab **Public** (not "Entire document") and the format **Comma-separated values (.csv)** → **Publish** → copy the link. It looks like
   `https://docs.google.com/spreadsheets/d/e/2PACX-…/pub?gid=123456789&single=true&output=csv`
   Open it in a private browser window: you should see plain CSV text.
5. Keep the spreadsheet itself **not shared** (Share → Restricted). Only the published CSV of the Public tab is visible.

Note: Google's published CSV can lag a few minutes behind new responses.

## 3. Set up GitHub

1. Create a new **public** repository (e.g. `community-data-page`). Public is needed for free GitHub Pages; the data in it is the same data the page shows anyway.
2. Upload the contents of this folder (keep the folder structure, including `.github/workflows/build-data.yml`):
   ```bash
   cd community-data-page
   git init -b main
   git add .
   git commit -m "Community data page"
   git remote add origin https://github.com/YOUR-USER/community-data-page.git
   git push -u origin main
   ```
3. **Add the sheet link as a secret**: repo **Settings → Secrets and variables → Actions → New repository secret**
   - Name: `SHEET_CSV_URL`
   - Value: the CSV link from step 2.4
4. Optional **variables** (same page, *Variables* tab):
   - `EXCLUDE_COLUMNS` – comma-separated headers to drop. Default: `Timestamp,Email Address,Email,Approved`
   - `APPROVAL_COLUMN` – header of the moderation column. Default: `Approved` (only used if that column exists in the published CSV; with the QUERY tab from step 2.3 it doesn't, because the formula already filters)
   - `GROUP_COLUMNS` – which columns get browse lists, as `Header:file` pairs. Default: `Category:categories,Neighborhood:neighborhoods` (makes `data/categories.json` and `data/neighborhoods.json`). Change it if your questions are named differently.
5. **Turn on GitHub Pages**: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
6. **Allow the workflow to commit**: **Settings → Actions → General → Workflow permissions → Read and write permissions** → Save.
7. Run it once: **Actions** tab → *Build community data* → **Run workflow**. When it's green, the page is at
   `https://YOUR-USER.github.io/community-data-page/`
   and the data at `https://YOUR-USER.github.io/community-data-page/data/data.json` (plus `categories.json`, `neighborhoods.json`).

From then on it runs every 30 minutes by itself (edit the `cron:` line to change that; GitHub may delay or skip scheduled runs a little, and pauses schedules in repos with no activity for 60 days – a commit or a manual run re-enables them). After you approve an entry in the sheet, use **Run workflow** to publish it right away.

## 4. Put it on Squarespace

**Option A – iframe (simplest, works on every plan that has Code Blocks):**
Edit the page → **Add Block → Code** → paste:
```html
<iframe src="https://YOUR-USER.github.io/community-data-page/" style="width:100%;height:900px;border:0" title="Community Directory" loading="lazy"></iframe>
```

**Option B – inline (looks native, no scrollbar inside the page):**
1. In `index.html`, set `dataFolder` to the full URL: `https://YOUR-USER.github.io/community-data-page/data/`
2. Copy everything from `<style>` to `</script>` (the style block, the `<div id="cdp">…</div>` and the script) and paste it into a Squarespace **Code Block**.
   GitHub Pages allows cross-site reads, so the Squarespace page can load the JSON directly. All CSS is scoped to `#cdp`, so it won't change the rest of your site.

Note: Code Blocks that run JavaScript need a Squarespace plan that allows custom code (check your plan's features). If yours doesn't, use Option A with an **Embed Block** instead.

## 5. How browsing and filtering work

- **Browse by category / Browse by neighborhood**: one link per value, A–Z, with the number of entries. A link shows **only** that value (other filters are cleared). The tags on each card are the same links.
- **Dropdowns**: they combine. Pick a neighborhood, and the category dropdown then counts only entries in that neighborhood (values with 0 are greyed out), so you can narrow step by step. Search works on top of both.
- **Shareable links**: the current filter is in the address, e.g. `…/#neighborhood=old-town&category=gardening`. You can put these links in Squarespace menus or buttons. With the iframe (Option A), use the GitHub Pages address plus the `#…` part as the iframe `src`, to make a page that is already filtered.
- The lists come from `data/categories.json` and `data/neighborhoods.json`, for example:
  ```json
  { "updated": "…", "field": "Neighborhood", "key": "neighborhood", "count": 3,
    "items": [ { "name": "Hillcrest", "slug": "hillcrest", "count": 2 },
               { "name": "Old Town",  "slug": "old-town",  "count": 2 } ] }
  ```
  `slug` is the name used in links. If a list file is missing, the page still works without that group.

## 6. Customize the page

At the top of the `<script>` in `index.html`:

```js
var CONFIG = {
  dataFolder: 'data/',           // full URL of the data folder when used on Squarespace (Option B)
  title: 'Community Directory',
  subtitle: 'Submitted by our community.',
  titleField: 'Name',            // question shown as the card heading
  groups: [                      // browse lists + dropdowns; "file" matches GROUP_COLUMNS
    { file: 'categories', param: 'category', heading: 'Browse by category' },
    { file: 'neighborhoods', param: 'neighborhood', heading: 'Browse by neighborhood' }
  ],
  hideFields: []                 // questions to hide on the page
};
```

To add a third group (e.g. "Age group"), add `Age group:age-groups` to `GROUP_COLUMNS` and `{ file: 'age-groups', param: 'age', heading: 'Browse by age group' }` to `groups`.

The page adapts to whatever columns the sheet has: change the form questions and the cards follow. Colors are the `--cdp-…` variables at the top of the `<style>`.

## Test locally

```bash
LOCAL_CSV=sample/sample.csv node scripts/build-data.mjs        # build from the sample
SHEET_CSV_URL='https://docs.google.com/…output=csv' node scripts/build-data.mjs   # build from your real sheet
python3 -m http.server 8000                                     # then open http://localhost:8000
```
(Opening `index.html` straight from disk won't load the JSON – browsers block that; use the little server.)

## Privacy checklist

- Publish only the **Public** tab (step 2.4), never the whole document.
- Keep email/phone/address questions out of the Public tab; the script also drops `Timestamp`/`Email` columns by default.
- Moderate with the **Approved** column; the build script and the QUERY both skip unapproved rows.
- Everything that ends up in `data/*.json` is public (it's in a public repo and on the web). Treat it as such.
