# FrameScript Studio

## Local compiler server

Prerequisites: Node.js 20+, npm, and Git.

Run `npm install` once in the project root, then start the compiler API with `npm run server`. On startup, it checks `./compilers/neutrino` and `./compilers/positron`, cloning a missing repository and installing its dependencies in that repository only. Both compiler checkouts and generated jobs are ignored by Git.

`POST http://localhost:4000/api/compile` accepts multipart fields `compiler` (`neutrino` or `positron`), `scene` (scene module), `subtitles` (SRT), and `voiceover` (audio file). It creates a unique `./workspaces/<jobId>/`, runs only the selected compiler with that directory as its working directory, and returns the HTML preview URL and aspect ratio. Job files are served under `/workspaces/<jobId>/`.

Copy `.env.example` to `.env.local` and set `VITE_API_URL` to change the frontend's default API base. The upload panel also accepts `?api=https%3A%2F%2Fyour-api-tunnel.example` or a backend URL directly. For a frontend served from a different HTTPS tunnel origin, add that exact origin to the comma-separated `CORS_ORIGINS` setting in `.env.local`.

The compiler CLIs have different native formats. The service preserves the uploaded `scene.mjs`, loads its default exported scene object, then writes a JSON input for Neutrino or a compact MJS input for Positron. Neutrino uses `node compile-lsv.mjs <scene.json> [subtitles.srt] [--out ./]`; Positron uses `node compile-lsv.mjs <scene-or-handoff.mjs|json> [subtitles.srt] [--out ...] [--html ...]`.

## Publish and deploy

The app can run as one Node web service. `npm run build` creates the React frontend in `dist/`; `server.mjs` serves it alongside the API and generated job files. The server listens on `PORT` (default `4000`) and `HOST` (default `0.0.0.0`). `GET /healthz` is the health check. Set `WORKSPACE_ROOT` to a writable persistent disk path on your host so previews and rendered MP4s survive restarts.

### Push to GitHub

Create an empty GitHub repository, then from the project folder. If you are starting from a copy without Git metadata, initialize it first:

```sh
git init -b main
git status --short
git add .
git commit -m "Prepare FrameScript Studio for deployment"
git remote add origin https://github.com/YOUR_NAME/YOUR_REPO.git
git push -u origin main
```

Before committing, confirm `.env.local`, API keys, `node_modules/`, `dist/`, `compilers/`, and `workspaces/` are not staged. The `.gitignore` excludes them. Do not commit uploaded audio or generated job output.

### Make it live

Connect the GitHub repo to a Node web service with Node 20 or newer. Set the build command to `npm ci && npm run build`, the start command to `npm start`, and health check path to `/healthz`. On startup, the backend clones and installs the two isolated compiler repositories, so the host needs outbound access to GitHub/npm and enough startup time, memory, and CPU for compilation and video renders.

Attach persistent storage and set `WORKSPACE_ROOT` to its writable mount path (for example `/var/data/workspaces`). The API returns URLs to files in job workspaces; without persistent storage those files disappear when an instance is replaced or restarted. Keep one backend instance because job locks and generated outputs are local to that instance. Confirm the chosen host supports the browser/runtime requirements of `npx hyperframes render` by performing an actual render after deployment.

For a separate frontend host, set `VITE_API_URL` to the public backend URL at build time and set backend `CORS_ORIGINS` to the exact frontend origin. For a single service, leave `VITE_API_URL` unset so the UI uses the current site origin. Never put secrets in `VITE_*` variables; Vite embeds those values in public frontend files.
