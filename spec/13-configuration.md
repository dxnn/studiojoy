## 13. Configuration

| variable | default | notes |
|---|---|---|
| `DEEPSEEK_API_KEY` | — | required; the server fails fast at boot without it |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com/v1` | the host also answers without the `/v1` prefix |
| `PORT` | `8100` | studio listener; 8090 is left free for `new-y`, which both defaults to and is expected to run alongside this |
| `GAMES_PORT` | `8101` | games listener |
| `GAMES_URL` | unset | overrides play/preview links; unset derives them from each request's `Host` on `GAMES_PORT` |
| `DB_PATH` | `gamestudio.db` | |
| `GAMES_DIR` | `games` | |
| `MEDIA_DIR` | `media` | the **media store** (§4). Read by `npm run backup` so far; galleries will be the studio's first reader |
| `DAILY_TOKEN_BUDGET` | `5000000` | |
| `TRUST_PROXY` | unset | set to `1` behind a reverse proxy so the login lockouts and the sign-up limiter see real client addresses instead of the proxy's |
| `VAPID_PUBLIC_KEY` | unset | web push (§6). All three or none: with any missing, the push routes are 404 and only a live tab is told anything |
| `VAPID_PRIVATE_KEY` | unset | ⚠️ a signing key. `npm run pushkeys -- mailto:you@example.com` makes the pair, **once** — a new pair silently stops every browser already subscribed from hearing anything |
| `VAPID_SUBJECT` | unset | `mailto:` or `https:`, who a push service contacts if this studio misbehaves |
| `VOICE_ICE_SERVERS` | unset | ⚠️ voice in multiplayer games (§4, §7), **on unless this says `off`**. Unset, it is on with no server named: two players who talk find each other on one network only, and nobody outside the studio is told anything. A JSON list of WebRTC ICE servers, handed to every player in a room — `[{"urls":"stun:stun.example.org:3478"}]` — is what lets two networks find each other. Anything else is said at boot and read as `off`. Two players who talk learn each other's network address, and so does each server named |

The scripts in `bin/` take `DB_PATH`, `GAMES_DIR` and `MEDIA_DIR` from the
environment, then from the studio's env file (`$STUDIO_ENV`, or
`~/apps/studio.env`, the one pm2 hands the studio), then the defaults above,
and name the file when it was the one that answered (`bin/env.js`). Only those
three names are read from it. All but `adduser` refuse a database that does not exist rather than make
an empty one.

`node:sqlite` is experimental in Node 25, so the start script passes
`--disable-warning=ExperimentalWarning`.

⚠️ Web push needs a **secure origin**. Over plain http a browser refuses to
subscribe, which looks exactly like the switch not working; `localhost`
counts as secure, so development is fine and a bare-IP deployment is not.
