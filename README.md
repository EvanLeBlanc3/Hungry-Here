# Hungry, Here 🍽️

A dark, arcade-themed, portrait-only iPhone web app that finds restaurants near you, or near any address you type.

## Features
- Gets your location as soon as the app opens
- Distance choices: .25, .5, .75, 1, 1.5, 2, 3 and 5 miles
- 20 food categories (pizza, tacos, sushi, coffee, dessert, bars and more)
- Search around any address, city or landmark. Tap 📍 to go back to your own location.
- Tap a restaurant's address to open it in your phone's Maps app
- Shows call, website and opening hours when the restaurant has them listed
- Only the restaurant list scrolls. The header and controls stay in place.
- Tap RANGE or SELECT FOOD CLASS to collapse that row and give the list more room. Collapsed rows show your current pick.
- Remembers your distance, category, sort and theme choices

## Themes (🎨 button)
Neon Arcade · Brick Oven · Under the Stars · Retro Diner. Your choice is saved.

## Ratings
Each card has a ⭐ Ratings link that opens a Google search showing that restaurant's live star ratings and reviews.

## Data (free, no key, no login)
- **Overpass API (OpenStreetMap)** gives full details: cuisine, hours, phone and website. Badge: `OSM·FULL`.
- **Photon (komoot)** is a fast backup if Overpass is busy or blocked. It returns fewer details and up to about 50 places per food type. Badge: `QUICK SCAN`.
- Both are searched at the same time. Whichever answers first is shown, and Overpass replaces it when its results arrive.
- If both fail, the error screen shows the error code from each server.

## Put it on GitHub Pages
1. Create a new repository, for example `hungry-here`.
2. Upload everything in this folder to the root of the repo, including the `icons` folder, `version.json` and `.nojekyll`.
3. Go to **Settings → Pages**, set Source to **Deploy from a branch**, choose `main` and `/ (root)`, then click Save.
4. On your iPhone, open `https://<your-username>.github.io/hungry-here/` in Safari.
5. Tap **Share → Add to Home Screen**.
6. Open the app and tap **Allow** when it asks for your location.

## Publishing an update (auto-update)
Each time the app opens or comes back on screen, it checks `version.json` on GitHub.
When you publish changes:
1. Change `APP_VERSION` near the top of `app.js`, for example from "7" to "8".
2. Put the same number in `version.json`.
3. In `index.html`, change the `?v=7` on the file links to the new number.
Phones that open the app will clear the old cached files, reload, and show "Updated to version 8".
