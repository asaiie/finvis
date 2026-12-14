# finvis

financial visualizations

## Running locally

### Requirements

- [Node.js](https://nodejs.org) 22.12+ (`node -v` to check)
- npm, which comes with Node

### Setup

Clone the repo and install dependencies.

```sh
git clone <repo-url>
cd finvis
npm install
```

### Running the dev server

```sh
npm run dev
```

Then open **http://localhost:5173/** in your browser.

### Running the tests

```sh
npm test
```

## Deploying

Every push to `main` builds the site and publishes it to GitHub Pages
(`.github/workflows/deploy.yml`), at https://asaiie.github.io/finvis/.

One-time setup: on GitHub, go to **Settings → Pages** and set **Source** to **GitHub Actions**.

To check a production build locally under the same subpath:

```sh
BASE_PATH=/finvis/ npm run build
npx vite preview --base /finvis/
```
