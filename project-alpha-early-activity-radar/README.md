# Project Alpha Early Activity Radar

A mobile-friendly Solana research scanner. It discovers recently profiled Solana tokens from DexScreener and separates fresh market activity from risk checks so you can investigate new pairs without confusing momentum for safety.

## Important risk note

This app is a **research and alerting tool, not financial advice or an automated trading system**. A high score only means that public market metrics meet your chosen rules. New meme coins are exceptionally risky; scores cannot detect all manipulation, scams, or liquidity removal.

## What works in this MVP

- Fetches the latest DexScreener token profiles and filters to Solana.
- Uses the public DexScreener token-pair endpoint for market cap/FDV, liquidity, 5-minute volume, 1-hour volume, pair age, and link-out.
- Ranks early activity using five-minute buy/sell counts, trade count, volume pace versus the prior hour, five-minute volume, and age.
- Shows a separate Risk Gauge based on liquidity depth, market-cap-to-liquidity ratio, very rapid price moves, buy/sell balance, and observed liquidity changes between scans.
- Refreshes every minute while the page is open; browser notifications flag new pairs only when both activity and the provisional risk threshold are strong.
- Can be installed to a phone home screen after deployment as a PWA.

## Deliberate limitations

DexScreener’s public endpoints do **not** supply reliable holder distribution, creator-wallet behavior, or smart-wallet profitability signals. The Risk Gauge is therefore **provisional** until you run the live holder check; the `*` label means concentration has not been checked. It does not label any wallet as “smart money.”

Browser notifications only run while the web app is open. True background alerts require a backend scheduler plus a push service (for example, Firebase Cloud Messaging or OneSignal).

## Run locally

1. Install a current Node.js LTS release.
2. From this folder run `npm start`.
3. Open `http://localhost:3000` in a browser.

No API key is required for the DexScreener-only MVP. Keep refresh at one minute: the discovery endpoint is rate-limited by DexScreener, and this project batches its pair requests.

## Deploy to your phone

### Fastest: Netlify Drop

1. Go to [Netlify Drop](https://app.netlify.com/drop), sign in, and drag this project folder onto the page.
2. Open the provided HTTPS URL on your phone.
3. In Safari: Share → **Add to Home Screen**. In Chrome: menu → **Install app** / **Add to Home screen**.

The drag-and-drop route deploys the scanner interface. To use the secure live **Check holders** feature, deploy this updated project through a GitHub-connected Netlify project (below), because it includes a server-side Netlify Function.

### GitHub + Vercel

1. Create a private GitHub repository and push this folder.
2. In Vercel, choose **Add New → Project**, import the repository, and deploy. No build command is required; this is a static site.
3. Open the deployed URL on your phone and install it from the browser menu.

## Connect live holder checks

The app now includes an on-demand **Check holders** button. It uses a Netlify Function to retrieve the largest Solana token accounts through Helius, groups the accounts by wallet where possible, and shows the top-account and top-10 concentration. It deliberately does not call those wallets “smart money”: an address alone does not establish quality or profitability.

1. In Helius, copy your API key.
2. In Netlify, open your site: **Project configuration → Environment variables → Add a variable**.
3. Add `HELIUS_API_KEY` as the key and paste the value. Save it.
4. Trigger a new deploy from Netlify’s **Deploys** page.
5. On the app, tap **Check holders** on any token card.

The key is used only by `netlify/functions/holders.mjs` on the server. Never place it in `app.js`, the browser, or a public GitHub repository.

## Momentum Watch

Momentum Watch ranks newly profiled pairs using recent five-minute buy/sell activity, volume pace relative to the prior hour, five-minute turnover relative to liquidity, price movement, and age. A `WATCH` label indicates that these public signals are currently active; it is not a price forecast and may reverse immediately. The separate Safety score remains the filter for your market-cap, liquidity, volume, and age limits.

## Data source

The app uses DexScreener’s documented `token-profiles/latest/v1` and `tokens/v1/{chainId}/{tokenAddresses}` endpoints. Review their current API reference and rate limits before increasing frequency: <https://docs.dexscreener.com/api/reference>.
