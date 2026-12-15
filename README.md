# Lecture Buddy — website

Public site for the Lecture Buddy Chrome extension: project page, live demo, downloads and privacy policy.
Served by GitHub Pages at **https://sharveshsubhash.github.io/lecture-buddy-web/**.

The extension's source lives in a separate private repository. The files in `downloads/`,
`version.json`, `viz.js` and `demo/` are generated there by `npm run release -- --site <path-to-this-repo>`;
don't edit them by hand.

| Path | What |
|---|---|
| `index.html` | Project page. Set `STORE_URL` in it once the Chrome Web Store listing is live. |
| `privacy.html` | Privacy policy (linked from the Chrome Web Store listing). |
| `downloads/` | Ready-to-load extension zips; `lecture-buddy-latest.zip` always points at the newest. |
| `version.json` | Current version, date and size; the page reads it. |
| `viz.js`, `demo/` | Live WebGPU visuals and the playable demo panel. |
