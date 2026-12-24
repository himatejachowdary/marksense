# Working on Marksense

During the assessment this is an individual project, so I do not accept code from others. Reports and ideas are welcome as issues. These are the steps I follow myself.

1. `npm install`, then `npm run dev`. The sample college is created at the first start.
2. Make a branch and change one thing at a time.
3. Add or change a test when a rule changes. Each file in `tests/` starts the real API with a database of its own.
4. Before a push: `npm run format`, `npm run lint`, `npm test`.
5. Open a pull request. GitHub runs the same checks and the build.

Where things are and why: [docs/DESIGN.md](docs/DESIGN.md).

## Style

- Comments say why, not what.
- SQL is written by hand, with a parameter for every value.
- A rule about who may see something belongs in `server/schema.js` or `server/http.js`, never only in a page.
- Text on the pages is short and plain. An error says what to do next.
