# Putting the site online for free (Vercel + Turso + Vercel Blob)

The live site runs on three free services. None of them needs a bank card.

| What | Where | Free amount |
|---|---|---|
| The site itself (pages + Python backend + the AI girls) | **Vercel**, Hobby plan | plenty for a club |
| The database (accounts, events, rehearsals, tasks, attendance, history…) | **Turso**, a hosted SQLite database | 5 GB |
| Photos, member pictures, formation files | **Vercel Blob** | 1 GB stored, 10 GB of downloads a month |

Vercel's disk is wiped all the time, which is why the data lives in Turso and the files in Blob.
On your own computer nothing changes: `cd backend && uvicorn app:app --reload` still uses `data/club.db`
and `data/uploads/`.

**Differences on the live site**
* A file can be up to **4 MB** (Vercel accepts at most 4.5 MB per upload). Photos are shrunk in the browser,
  so they always fit. **Videos go on YouTube** (Public or Unlisted) and are added with *YouTube link*.
  **Songs go on Spotify** and are added as links. A file that is too big gets a message saying exactly this.
* The AI girls use **BM25** keyword search instead of the dense embedding model: PyTorch (about 1 GB) is too big
  for Vercel. The site does this by itself; nothing to set.

---

## 1. Turso: the database (about 3 minutes)

1. Go to **turso.tech**, choose *Sign up* and sign in with GitHub. No card is asked.
2. Create a database: name it `bakersdozen`. For the location, choose **Frankfurt** (closest to Kazakhstan;
   step 2.4 puts the Vercel side there too).
3. Open the database and copy its **URL**. It looks like `libsql://bakersdozen-yourname.aws-eu-central-1.turso.io`.
4. Create a **token** for it (*Create Token*, with read and write access) and copy it. It's shown once.

Keep both somewhere safe for a few minutes. The token is a password: never put it in GitHub.

## 2. Vercel: the site (about 5 minutes)

1. Go to **vercel.com**, *Sign up*, choose **Hobby**, and continue with GitHub.
   The GitHub account must be able to see the `bakersdozen` repository.
2. *Add New → Project*, pick `bakersdozen`, *Import*.
   * Framework Preset: **FastAPI** (Vercel finds it by itself). Root Directory: leave it as `./`.
   * Open **Environment Variables** and add:

     | Name | Value |
     |---|---|
     | `TURSO_DATABASE_URL` | the URL from step 1.3 |
     | `TURSO_AUTH_TOKEN` | the token from step 1.4 |
     | `LLM_API_KEY` | your Groq key (same as in `backend/.env`) |
     | `LLM_BASE_URL` | `https://api.groq.com/openai/v1` |
     | `LLM_MODEL` | `llama-3.3-70b-versatile` |
     | `SPOTIFY_CLIENT_ID` | from `backend/.env` |
     | `SPOTIFY_CLIENT_SECRET` | from `backend/.env` |

   * *Deploy*. After a minute or two you get an address like `bakersdozen.vercel.app`.
3. Add the file storage: in the project, open **Storage → Create → Blob**, name it `bakersdozen-files`,
   choose **Public** access, and connect it to the project (all environments).
   Then open *Settings → Environment Variables* and check that **`BLOB_READ_WRITE_TOKEN`** is now in the list.
   If it isn't, copy the token from the Blob store's page and add it yourself with that name.
4. *Settings → Functions → Function Region*: choose **Frankfurt (fra1)**, the same place as the database.
   It makes every page faster.
5. *Deployments* → the newest one → **⋯ → Redeploy**, so the site picks up the Blob store and the region.

**Check it:** open `https://<your-address>.vercel.app/api/status`. It should show
`"database": "turso"`, `"files": "vercel-blob"` and `"llm": true`. Then open the site itself.

The production branch: Vercel deploys the repository's main branch. Until this work is merged into `main`,
set *Settings → Git → Production Branch* to `vercel-deploy`.

## 3. Move the club's existing data (only if you already have real data locally)

Do this **before** the club starts using the live site. It copies `backend/data/club.db` and
`backend/data/uploads/` from the computer that has them. The local data is only read, never changed.

1. Make a file `backend/.env.vercel` (git ignores it) with:

   ```
   TURSO_DATABASE_URL=libsql://...
   TURSO_AUTH_TOKEN=...
   BLOB_READ_WRITE_TOKEN=vercel_blob_rw_...
   ```

2. In `backend/`, with the usual virtual environment active and `pip install vercel-blob` done once:

   ```bash
   python migrate_to_vercel.py         # shows what it will copy, changes nothing
   python migrate_to_vercel.py --go    # copies it
   ```

   It refuses to copy into a database that already holds real members, so it can't wipe the live site.
   If the live site only has the four starter accounts, it replaces them by itself.
3. Big videos and songs in `data/uploads/` count against Blob's 1 GB. The script warns above 900 MB:
   put those videos on YouTube first.

## 4. First login

* With migrated data: log in with your usual accounts.
* Without: the starter accounts from the README (`head` / `head123` …) are created on the first visit.
  **Change their passwords right away** (🔑 button): the README is public.

## Updating the site

Push to the production branch: Vercel builds and publishes it in a minute or two. The data stays,
because it is in Turso and Blob and not in the code.

## Limits and what happens at them

* **Vercel Blob (Hobby):** 1 GB stored, 10 GB downloaded per month, about 2,000 uploads per month.
  If one runs out, nothing is charged: files stop loading until the month resets. Vercel emails before that.
* **Turso (Free):** 5 GB and 500 million row reads a month, far more than the club needs.
* **Vercel Hobby** is for non-commercial projects, which a student club is.

## Backups

Turso's free plan can put the database back to any moment of the last 24 hours (*Point-in-time restore*
in the database's page). For a copy of your own, the Turso dashboard can export the database, or with the
Turso command-line tool: `turso db shell bakersdozen .dump > club-backup.sql`.
