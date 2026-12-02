# Packaging and running a local release

The release contains the complete source tree, the prebuilt browser client, the AIR3 avatar assets, and the embedded avatar creator with its vendored assets. It is a source distribution with a ready-built client. Node dependencies must still be installed before the server can run; `node_modules` is intentionally excluded.

## Create the release ZIP

Use Node.js 24 or later from the project root:

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run package:release -- --check
npm run package:release
```

The check command validates required release inputs and prints the inventory size without writing an archive. Packaging does not run a build or tests implicitly. Finish all edits before packaging, and package only after the checks above pass.

For version `0.1.0`, the outputs are:

```text
artifacts/VEIL_v0.1.0_Source.zip
artifacts/VEIL_v0.1.0_Source.zip.sha256
```

The ZIP has exactly one top-level directory, `veil/`. Inside it, `RELEASE_MANIFEST.json` records the relative path, uncompressed size and SHA-256 checksum of each source/build input. The manifest excludes its own checksum. The adjacent `.sha256` file covers the complete ZIP, including the manifest. These are integrity checks, not a publisher signature.

The writer uses only Node built-ins; Python, a ZIP executable and additional npm dependencies are not required. It streams compression and hashing, so the large avatar files do not need to fit in memory together. This implementation supports fewer than 65,535 entries and a ZIP smaller than 4 GiB; it fails rather than silently truncating a larger release.

### What is included

| Included | Excluded |
| --- | --- |
| `apps/`, including the full `apps/client/public/` tree | All `node_modules/` and `.git/` trees |
| `packages/`, `docs/`, `scripts/`, `packaging/`, `licenses/` and provenance | Root `data/`, containing local profiles, tokens, uploads and memories |
| Prebuilt `dist/client/` | Other root build or scratch directories |
| Root package files, lockfile, TypeScript configuration | Real environment files such as `.env`, `.env.local` and `production.env` |
| `.env.example`, `.nvmrc`, `.gitignore` | Cache, temporary, coverage and test-output directories |
| README, licenses, notices, Docker and Compose files | Logs, editor swap files and symbolic links |

The exclusion of runtime data applies to the **root** `data/` directory. Asset paths such as `apps/client/public/assets/air3/textures/data/` remain included. Symbolic links cause a clear packaging error; they are not followed into an unrelated location. Third-party source and asset notices travel with the distribution.

### Reproducibility

File order, ZIP permissions and timestamps are normalized. The default timestamp is `2000-01-01T00:00:00Z`; set `SOURCE_DATE_EPOCH` to integer Unix seconds to choose another timestamp between 1980 and 2107. With identical input bytes, the same epoch, and the same Node/zlib versions, repeated packaging produces the same ZIP bytes. The manifest contains no current clock time or absolute machine paths. Archive permissions are normalized to regular files readable by all users; invoke scripts through `node` or `npm` rather than relying on an executable bit.

The client build and npm dependency installation are separate operations. A newly generated build can change release bytes. The lockfile pins dependency resolution; archive reproducibility does not imply that different Node versions, operating systems, build tools or container base images produce identical builds.

On Linux, verify the downloaded ZIP before extracting:

```sh
cd artifacts
sha256sum -c VEIL_v0.1.0_Source.zip.sha256
```

On macOS, use `shasum -a 256 -c VEIL_v0.1.0_Source.zip.sha256`. On PowerShell, `Get-FileHash .\VEIL_v0.1.0_Source.zip -Algorithm SHA256` prints the digest for comparison with the sidecar.

## Run the extracted release with Node

Extract the ZIP and open a terminal in the resulting `veil/` directory:

```sh
cp .env.example .env
npm ci
npm start
```

PowerShell users can replace the first command with `Copy-Item .env.example .env`. No API key is required for the local AI fallback. The server serves `dist/client/` and falls back to `apps/client/public/` for the avatar assets and creator. Open `http://localhost:8787` unless you changed the configured port. Use two separate browser profiles to test two separate local player accounts.

Do not use `npm ci --omit=dev` for this source distribution: the server executes TypeScript through `tsx`, which is a development dependency in the root package. The prebuilt client means a rebuild is optional for a recipient who has not changed the source.

Profiles, friendships, imported avatars and Cortex memories are created under `data/` by default. Keep that directory outside redistribution. The ZIP is not a backup of an existing installation. To back up an installation, stop its server cleanly and copy its complete data directory separately. See [SERVER.md](SERVER.md) for storage, protocol and alpha limitations.

## Run locally with Docker Compose

Docker and the Compose plugin provide an alternative to installing Node on the host:

```sh
cp .env.example .env
docker compose up --build -d
docker compose logs -f veil
```

The image installs dependencies and builds the browser client from the included source. The final container serves both the built client and the public assets. It runs as the unprivileged `node` user, binds port `8787` inside the container, and stores writable application state in a named volume mounted at `/app/data`. The Compose file publishes the service on **127.0.0.1:8787** on the host by default.

The runtime receives `.env` through Compose. Environment files and player data are excluded from the Docker build context; keys are not supplied as build arguments. Container values for `HOST`, `PORT` and `VEIL_DATA_DIR` deliberately override host-oriented values in `.env`.

If an optional model service runs on the host, use a base URL reachable from the container: `127.0.0.1` inside the container addresses the container itself. Leave model settings unset to use the local fallback without that connection.

The first build needs network access to pull the Node image and npm packages. The `node:24-bookworm-slim` tag receives upstream updates; pin an approved image digest if byte-identical container rebuilding is required. No external service is deployed by these files.

Useful local commands:

```sh
docker compose ps
docker compose stop
docker compose start
docker compose down
```

`docker compose down` retains the named data volume. Adding `--volumes` deletes that persisted local state. For a different local port, set `VEIL_HTTP_PORT` before starting Compose; `VEIL_BIND_HOST` controls the host binding and defaults to loopback. Opening the service to another network requires deliberate access, HTTPS and media configuration appropriate to that environment. The supplied Compose setup is for local operation, and does not add production authentication, TURN, moderation staffing or deployment services.

## Release smoke check

After extracting a release into a clean directory, install its dependencies and start it. Confirm that the room opens, a second browser profile can join, a message crosses between them, an avatar renders with its textures, and the embedded avatar creator opens. For a retained local installation, confirm persistence after a graceful stop/start. The automated server tests cover the protocol and persistence, while this smoke check catches missing browser assets in a particular release.
