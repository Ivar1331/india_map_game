# Discover India with Tolo 🌻

A drag-and-drop map game for kids in **English, हिन्दी and ଓଡ଼ିଆ**, made for **KiddyMaitri**.

Tolo the Sunflower helps children place cards on a sharp, zoomable map of India's 28 states, across 11 levels:

| # | Level | Cards | Photos |
|---|---|---|---|
| 1 | States | 28 | — |
| 2 | Capitals | 28 | ✓ |
| 3 | Wonders | 28 | ✓ |
| 4 | Temples | 25 | ✓ |
| 5 | Languages | 28 | ✓ |
| 6 | Dances | 28 | ✓ |
| 7 | Freedom Fighters | 24 | ✓ |
| 8 | Chief Ministers *(updated July 2026)* | 28 | ✓ |
| 9 | Governors *(updated July 2026)* | 28 | ✓ |
| 10 | Tourist Places | 28 | ✓ |
| 11 | Handloom | 24 | ✓ |

This is a plain website with no build step. It is HTML, CSS and JavaScript, so you can edit it in VS Code, push it to GitHub, and publish it.

---

## Step 1 — Open the project in VS Code

1. Unzip `discover-india.zip`. You get a folder called `discover-india`.
2. Open VS Code, then choose **File → Open Folder…** and pick `discover-india`.
3. VS Code may suggest the **Live Server** extension (the project recommends it). Click **Install**. If it doesn't ask, open the Extensions panel (`Ctrl+Shift+X`), search for **Live Server** by Ritwick Dey, and install it.
4. Right-click `index.html` and choose **Open with Live Server**. The game opens at `http://127.0.0.1:5500`.

> Don't double-click `index.html` to test. Browsers block fonts on files opened that way, so the Hindi and Odia letters fall back to plain system fonts. Live Server, or any real website, works correctly.

**Try it on your phone:** connect the phone to the same Wi-Fi and open `http://YOUR-COMPUTER-IP:5500`. You can find your computer's IP with `ipconfig` on Windows or `ifconfig` on Mac.

---

## Step 2 — (Recommended) Save the photos into the project

Out of the box, the game fetches free-licence photos live from Wikipedia. For your website it's better to store them in the project, so they load faster and don't depend on Wikipedia:

1. Install **Node.js 18 or newer** from https://nodejs.org (choose the LTS version).
2. In VS Code open **Terminal → New Terminal** and run:
   ```bash
   node tools/fetch-images.mjs
   ```
3. This downloads about 250 photos into `assets/images/` and writes:
   - `assets/images/manifest.js` (the game uses these local photos automatically)
   - `CREDITS.md` (author and licence for every photo)
4. Refresh Live Server and play a photo level. Then tap **Photo credits** on the home screen; it now shows each author and licence.

If a card shows an emoji instead of a photo, Wikipedia had no free picture for it. You can change the Wikipedia title for that card (see Step 6) and run the command again. It only downloads what's missing.

> The photos are licensed CC BY-SA and similar. Keep `CREDITS.md` and the in-game **Photo credits** screen. That is how you give the authors the credit their licence requires.

---

## Step 3 — Push to GitHub

**Option A: GitHub Desktop (easiest)**
1. Install GitHub Desktop from https://desktop.github.com and sign in.
2. Choose **File → Add local repository…** and pick the `discover-india` folder. When it says the folder isn't a repository yet, click **create a repository**, then **Create repository**.
3. Click **Publish repository**. Untick **Keep this code private** if you want free GitHub Pages hosting. Then click **Publish**.

**Option B: VS Code's built-in Git**
1. Click the **Source Control** icon on the left, then **Initialize Repository**.
2. Type a message such as `First version of Discover India` and click **Commit** (choose *Yes* to stage all files).
3. Click **Publish Branch → Publish to GitHub public repository**.

**Option C: terminal**
```bash
git init
git add .
git commit -m "First version of Discover India"
git branch -M main
git remote add origin https://github.com/YOUR-NAME/discover-india.git
git push -u origin main
```
(Create the empty `discover-india` repository on github.com first.)

---

## Step 4 — Turn on GitHub Pages (free hosting)

1. On github.com, open your repository and go to **Settings → Pages**.
2. Under **Build and deployment**, choose **Source: Deploy from a branch**, then **Branch: `main`**, folder **`/ (root)`**, and click **Save**.
3. Wait about a minute and refresh. Your game is live at
   `https://YOUR-NAME.github.io/discover-india/`

Every time you push a change, the site updates by itself within a minute or two.

---

## Step 5 — Add it to kiddymaitri

Pick the option that matches how your website is built.

**A. A subdomain such as `games.kiddymaitri.com`** (cleanest)
1. In GitHub **Settings → Pages → Custom domain**, type `games.kiddymaitri.com` and click **Save**. Then tick **Enforce HTTPS** once it becomes available.
2. Where you manage kiddymaitri's DNS (GoDaddy, Hostinger, Cloudflare and so on), add a record:
   **Type** `CNAME` · **Name** `games` · **Value** `YOUR-NAME.github.io`
3. After the DNS updates (from a few minutes up to a day), the game is at `https://games.kiddymaitri.com`.

**B. A page or button on your existing site** (WordPress, Wix, Squarespace, Google Sites, plain HTML)
Add a big button that links to the game. This is the best experience on phones:
```html
<a href="https://games.kiddymaitri.com" style="display:inline-block;padding:16px 28px;border-radius:999px;background:#1F5A40;color:#fff;font-weight:800;text-decoration:none">🌻 Play Discover India</a>
```
Or embed the game inside a page:
```html
<iframe src="https://games.kiddymaitri.com"
        style="width:100%;height:85vh;min-height:620px;border:0;border-radius:24px"
        allow="autoplay; fullscreen" title="Discover India with Tolo"></iframe>
```
- WordPress: add a **Custom HTML** block.
- Wix: **Add → Embed Code → Embed HTML**.
- Google Sites: **Insert → Embed → Embed code**.

**C. Inside kiddymaitri's own hosting** (if you upload files to your server)
Upload the whole `discover-india` folder into your site, for example into `public_html/discover-india/`, using your host's File Manager or FTP. Then visit `https://kiddymaitri.com/discover-india/`.

---

## Updating the Netlify site

If you deployed by dragging the folder onto Netlify: open your site on app.netlify.com → **Deploys**, and drag the new `discover-india` folder onto the drop area. If Netlify is connected to your GitHub repository, just commit and push; it redeploys by itself.

The included `netlify.toml` tells phones to always fetch the newest game files, so nobody gets stuck on an old version.

---

## Step 6 — Changing content later

All words are in plain files. You don't need to know JavaScript, just keep the quotes and commas.

| To change… | Edit |
|---|---|
| Buttons, Tolo's messages, rules | `js/i18n.js` |
| One level's cards and facts | `js/levels/NN-name.js` |
| Colours | top of `css/style.css` (`:root`) |
| Drop tolerance, hint distances, zoom limit | top of `js/game.js` |

Each card row looks like this:
```js
["OD", "Konark Sun Temple", "कोणार्क सूर्य मंदिर", "କୋଣାର୍କ ସୂର୍ଯ୍ୟ ମନ୍ଦିର",
 "English fact", "Hindi fact", "Odia fact", "Konark Sun Temple"],
```
- The first item is the **state code** (AP, AR, AS, BR, CG, GA, GJ, HR, HP, JH, KA, KL, MP, MH, MN, ML, MZ, NL, OD, PB, RJ, SK, TN, TG, TR, UP, UK, WB).
- Use a list such as `["KL", "TN"]` when one card fits two states.
- The last item is the **Wikipedia article title** used for the photo.

**After every edit:**
```bash
node tools/check-levels.js
```
This checks that every level still has three languages, valid state codes, and can be finished. Then commit and push.

**⚠ Keep leaders current.** Chief Ministers and Governors change after elections and appointments. When that happens:
1. Edit the row in `js/levels/08-chief-ministers.js` or `09-governors.js`.
2. Update `asOf: "…"` at the top of that file.
3. Delete the old photo from `assets/images/` and run `node tools/fetch-images.mjs`.

**Adding a new level:** copy any file in `js/levels/` and give it a new `key`, colour and emoji. Then add a `<script src="js/levels/…">` line for it in `index.html` (the order of those lines is the order in the game).

---

## How to play (for the KiddyMaitri page)

- Drag a card onto its state, or **tap a card and then tap the state**.
- While dragging, the hint says **Cold → Warm → Hot → On fire!**, and gentle ticks speed up as you get close.
- On phones, a bold ring marks your fingertip and a **magnifier** above it shows the map under your finger, enlarged, with the state name and the Hot/Cold hint. The card lands exactly where your finger is.
- **Zoom:** pinch with two fingers, use the mouse wheel, double-click, or press **+ / − / ⤢** on the map.
- 10 points per right card, +5 bonus from 3 in a row. Fewer mistakes earn more stars.
- **Keys:** `1–9` choose a level · `L` language · `R` restart · `H` hints · `M` sound · `?` rules · `+`/`-`/`0` zoom · `Esc` home
- **Teacher mode:** press `U` on the home screen to unlock every level.

---

## Project files

```
discover-india/
├── index.html              the page
├── css/style.css           all styling
├── js/
│   ├── i18n.js             shared words in 3 languages
│   ├── levels/             one file per level (11 files)
│   ├── map-data.js         India map shapes (generated)
│   └── game.js             the game engine
├── assets/
│   ├── fonts/              Baloo 2 + Baloo Bhaina 2 (self-hosted)
│   └── images/             photos + manifest.js (from tools/fetch-images.mjs)
├── tools/
│   ├── check-levels.js     checks all levels
│   ├── fetch-images.mjs    downloads photos + writes CREDITS.md
│   ├── build-map.js        rebuilds the map (needs: npm install)
│   └── data/india.json     map source data
├── CREDITS.md              photo, font and map credits
└── README.md
```

## Credits
- Fonts: **Baloo 2** and **Baloo Bhaina 2** by Ek Type (SIL Open Font License 1.1).
- Map boundaries: [udit-001/india-maps-data](https://github.com/udit-001/india-maps-data), following India's official boundaries.
- Photos: Wikipedia / Wikimedia Commons contributors (see `CREDITS.md` and the in-game **Photo credits** screen).
- Translations: please have a native Hindi and a native Odia speaker review `js/i18n.js` and `js/levels/` before launch.
