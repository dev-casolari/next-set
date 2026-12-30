# NextSet

**Discover your next DJ set.**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-NextSet-111111?style=for-the-badge)](https://next-set-ulrc.onrender.com/)

![Python](https://img.shields.io/badge/Python-3.12+-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-Vanilla-F7DF1E?logo=javascript&logoColor=black)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

NextSet is a lightweight music discovery web app for exploring DJ sets through a curated, filterable catalog. Instead of searching for what to play next, select your preferences and let NextSet pick a set for you.

Powered by Google Sheets and the official YouTube player, NextSet requires no application accounts, database, or frontend build pipeline.

**[Launch NextSet](https://next-set-ulrc.onrender.com/)**

## Features

- **Random discovery** — find a new DJ set with a single click.
- **Flexible filters** — narrow the catalog by genre, duration and year.
- **Curated mode** — switch between the full catalog and a handpicked selection.
- **Integrated playback** — watch and listen using the official YouTube player.
- **Live catalog** — manage the music collection directly in Google Sheets.
- **WebMCP support** — compatible browsers can expose tools for reading the current selection and choosing sets using filters.
- **Minimal architecture** — no database, application login or JavaScript framework.

## How it works

1. Open NextSet and optionally enable **Only curated sets**.
2. Select your preferred genre, duration and year.
3. Press **NEXT SET** to discover another matching performance.
4. Press Play in the embedded YouTube player.

Filters are combined, and the random selection excludes the current video whenever another eligible set exists. Playback is manual; NextSet does not autoplay or automatically advance when a video ends.

## Architecture

```mermaid
flowchart LR
    A[Google Sheets] -->|Sheets API| B[FastAPI backend]
    B -->|Normalized JSON catalog| C[Browser frontend]
    C -->|Selected video ID| D[YouTube IFrame Player]
```

| Layer | Technology |
| --- | --- |
| Backend | Python 3.12+, FastAPI, Uvicorn |
| Frontend | HTML, CSS, vanilla JavaScript |
| Catalog | Google Sheets API |
| Playback | YouTube IFrame Player API |
| Dependency management | uv |
| Testing | pytest, Node.js, Playwright |
| Deployment | Docker / Render |

The backend validates and normalizes spreadsheet data before exposing it to the frontend. Filtering and random selection run in the browser, while Google API credentials remain on the server.

## Getting started

### Prerequisites

- Python 3.12 or later
- [uv](https://docs.astral.sh/uv/getting-started/installation/)
- A Google Sheets API key and a readable spreadsheet

### Local installation

```bash
git clone https://github.com/dev-casolari/next-set.git
cd next-set
uv sync --frozen
cp .env.example .env
```

Configure `.env` as described below, then start the application:

```bash
uv run python -m app
```

Open <http://localhost:8000>.

For development with automatic reload:

```bash
uv run uvicorn app.main:app --env-file .env --reload
```

## Configuration

Enable the Google Sheets API in Google Cloud, create an API key restricted to that API, and make the spreadsheet readable without signing in. The application reads spreadsheet data but never modifies it.

Create two worksheets with matching required headers:

| Worksheet | Purpose |
| --- | --- |
| `AllSets` | Complete catalog (default) |
| `Sets` | Curated selection |

Use the spreadsheet ID from its URL and configure the following environment variables:

| Variable | Description | Required |
| --- | --- | --- |
| `GOOGLE_SHEETS_ID` | Spreadsheet ID | Yes |
| `GOOGLE_SHEETS_RANGE` | A1 range including headers, e.g. `AllSets!A1:Z` | Yes |
| `GOOGLE_SHEETS_API_KEY` | Server-side Google API key | Yes |
| `SHEET_COLUMN_MAP` | JSON mapping of logical fields to sheet headers | Yes |
| `LOG_LEVEL` | Logging level (default: `INFO`) | No |
| `PORT` | HTTP port (default: `8000`) | No |

Example column mapping:

```json
{
  "youtube_url": "LinkYoutube",
  "title": "Artist",
  "genres": "CustomGenres",
  "duration_minutes": "Duration",
  "year": "Year"
}
```

### Catalog schema

| Default column | Description |
| --- | --- |
| `LinkYoutube` | Supported YouTube video URL |
| `Artist` | Artist name |
| `CustomGenres` | Genres separated by commas or semicolons |
| `Duration` | Positive numeric duration in minutes |
| `Year` | Four-digit performance year |
| `DurationApprox` | Optional duration filter label |
| `EventName` | Optional event name |
| `Country` | Optional country used for the flag |
| `EventType` | Optional event category |
| `Active` | Optional visibility flag: when present, only rows set to `true` are shown |

Invalid entries and duplicate video IDs are skipped. Required headers must be present in both worksheets. The application switches the worksheet prefix of the configured range when curated mode changes, and widens the range to column `Z` when it ends earlier, so optional columns appended after the configured range (such as `Active`) are still read. In a worksheet with an `Active` column, a row is shown only when the cell is the boolean `TRUE` or the text `true` (case-insensitive); `false`, blank and any other value hide the row. A worksheet without an `Active` column shows every valid row.

Use [`examples/sets.csv`](examples/sets.csv) as a starting point for your own spreadsheet. Import it into `Sets` and create `AllSets` with the same headers.

> Never commit `.env` or API credentials. Restrict the key to the Google Sheets API and, where supported, your server's outbound IP. Do not use browser-referrer restrictions for a backend key.

## API reference

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/` | Web application |
| GET | `/api/catalog` | Complete normalized catalog |
| GET | `/api/catalog?curated=true` | Curated catalog |
| GET | `/healthz` | Process health check |

Catalog responses contain a UTC `fetched_at` timestamp and an `items` array. The backend returns structured errors for unavailable, invalid, rate-limited or timed-out catalogs.

The catalog is fetched on page load and when switching curated mode. Filter changes use the data already loaded in the browser. Catalog responses are not cached, and `/healthz` does not verify Google Sheets connectivity.

## Docker and deployment

The public instance is hosted on Render:

**[next-set-ulrc.onrender.com](https://next-set-ulrc.onrender.com/)**

To run your own container:

```bash
docker build -t nextset .
docker run --rm --env-file .env -p 8000:8000 nextset
```

For a hosted deployment, configure the required environment variables as secrets, use `/healthz` as the process health check, and serve the frontend and API on the same HTTPS origin. The container runs as an unprivileged user.

The application includes security headers and a Content Security Policy. Preserve its referrer policy to avoid YouTube embed errors.

## Static preview

Try the frontend without Google credentials using the bundled catalog snapshot:

```bash
python scripts/build_preview.py --catalog scripts/catalog-snapshot.json
python -m http.server 8000 --directory dist
```

Open <http://localhost:8000>. The preview contains a fixed catalog, disables catalog switching and does not synchronize with Google Sheets. It is not a production fallback.

## Testing

```bash
uv sync --frozen
uv run pytest -q
npm test
```

Run browser tests separately:

```bash
uv run playwright install chromium
RUN_BROWSER_TESTS=1 uv run pytest tests/test_browser.py -q -s
```

Node.js 20+ is required only for JavaScript tests. The test suite uses mocked Google and YouTube integrations; real video availability and embedding permissions should also be checked on the deployed instance.

See [TESTING.md](TESTING.md) for additional verification details.

## Project structure

```text
next-set/
├── app/
│   ├── main.py        # HTTP routes and application lifecycle
│   ├── config.py      # Environment configuration
│   ├── catalog.py     # Google Sheets access and normalization
│   ├── models.py      # API response models
│   └── static/        # Frontend, filters and player
├── examples/          # Sample catalog
├── scripts/           # Static preview and packaging utilities
├── tests/             # Backend, JavaScript and browser tests
├── Dockerfile
├── .env.example
├── uv.lock
└── LICENSE
```

## Current limitations

- Playback depends on YouTube video availability and embedding permissions.
- The live catalog depends on Google Sheets availability and API quotas.
- Listening history, favorites and filter selections are not persisted.
- Random selection avoids immediate repetition, not all previously played sets.
- Changing filters may restart the current video.

## Contributing

Issues and pull requests are welcome. For changes, keep the architecture lightweight, avoid introducing unnecessary dependencies, and run the relevant tests before submitting a pull request.

## License

NextSet is released under the [MIT License](LICENSE).

Music, videos, artwork and other third-party content remain the property of their respective rights holders. The software license does not grant rights to that content.

---

**Less searching. More listening.**

[Discover your next set](https://next-set-ulrc.onrender.com/)
