# finvis

financial visualizations

## Try online

The application is hosted on GitHub Pages at
https://amitsai.com/finvis/.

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
## Architecture

finvis is a React + TypeScript app built with Vite. The whole model lives in one immutable **document** (`src/core/document.ts`), which holds:

- the model's nodes and hand-drawn arrows
- node positions
- notes and canvas text

Every edit is a pure function in `src/core/actions.ts` that takes a document and returns a new one. A small Zustand store (`src/core/store.ts`) holds the current document along with its undo/redo history (`history.ts`), and autosaves it to the browser (`autosave.ts`). Nothing that can be calculated is stored:

- **Formulas** are stored as text, e.g. `=[[orders]] * [[aov]]`.
  - `src/core/formula/parse.ts` parses them into a syntax tree (`ast.ts`) of numbers, `[[node]]` references, operators and `IF`/`MIN`/`MAX`, using Excel's precedence rules.
  - `evaluate.ts` walks that tree to compute a value, or the first error it hits (divide by zero, a missing input, and so on).
  - `units.ts` walks the same tree to decide whether the result is shown as dollars, a percentage or a plain number.
  - `engine.ts` orders the formula nodes by their dependencies (flagging circular references) and evaluates each one once.
- `graph.ts` derives the formula arrows from the formulas themselves.
- `ripple.ts` compares two documents to animate how a change spreads.

These derived results are cached by document identity, so moving things around never triggers a recalculation. The canvas is React Flow, used purely as a view: `src/canvas/toFlow.ts` turns the document into React Flow nodes and edges, and canvas events go back through the store. The components for nodes, notes, arrows and Obsidian-style `[[links]]` live in `src/nodes/`, `src/edges/` and `src/links/`. Everything in `src/core/` is plain TypeScript with no React, so it's tested directly with Vitest.
