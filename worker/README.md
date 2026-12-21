# ixOS Flash Stats Worker

Minimal, cookieless, aggregate-only counter backend using **Cloudflare Worker + KV**.

- Stores **no** cookies, IP addresses, user agents, device serials, or Wi-Fi data.
- `POST /event` accepts `{ event, target?, version? }` from allowlisted origins (`https://flash.ixtech.xyz`).
- `GET /stats?days=30` returns aggregate JSON behind `Authorization: Bearer <STATS_TOKEN>`.

## Deploy

1. Install/login to Wrangler (`npm i -g wrangler && wrangler login`).
2. Create a KV namespace:
   ```sh
   cd worker
   wrangler kv namespace create STATS_KV
   ```
   Copy the returned `id` into `worker/wrangler.toml`.
3. Set your private read token:
   ```sh
   wrangler secret put STATS_TOKEN
   ```
4. Deploy:
   ```sh
   wrangler deploy
   ```
   *(Optional)* Uncomment `routes` in `worker/wrangler.toml` to bind `https://flash-stats.ixtech.xyz`.

5. Configure the flasher build with the Worker URL:
   - Set `VITE_STATS_ENDPOINT=https://flash-stats.ixtech.xyz` (or your `*.workers.dev` URL) in your GitHub Actions deploy workflow / `.env.production`.

## Read stats

```sh
curl -H "Authorization: Bearer <STATS_TOKEN>" "https://flash-stats.ixtech.xyz/stats?days=30"
```

## Free-tier note

Each event does 1 KV read + 1 KV write against the UTC day bucket (`day:YYYY-MM-DD`). Cloudflare's free KV tier includes **1,000 writes/day**. If usage ever approaches ~800 events/day, switch storage to Cloudflare Workers Analytics Engine or a Durable Object.
