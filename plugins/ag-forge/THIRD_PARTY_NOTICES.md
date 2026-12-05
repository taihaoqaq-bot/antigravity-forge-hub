# Third-Party Notices & Open Source Attribution

`ag-forge` (`plugins/ag-forge/`) is distributed under the MIT License (see repository root `LICENSE`) and integrates the native workbench runtime engine, CDP bridge, and UI components derived from **Agy Powertools**, along with bundled third-party vendor attributions.

## 1. Agy Powertools (MIT License)

The native UI injection engine, CDP host bridge, quota/cost dashboard, account/proxy/sync/subagent modules, and localization packs under `plugins/ag-forge/lib/` and `plugins/ag-forge/scripts/` are adapted from [WhiteBr1ck/agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) under the MIT License:

```text
MIT License

Copyright (c) 2026 WhiteBr1ck and contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 2. Vendored Front-End Libraries (`lib/vendor/`)

The calendar picker bundle (`lib/calendar-vendor.js`) and localization attributions rely on the following MIT-licensed open-source packages whose license texts are preserved in `plugins/ag-forge/lib/vendor/`:

- **HextaUI DateRangeCalendar**: Copyright (c) 2026 Preet Suthar (MIT) — see `lib/vendor/HextaUI-LICENSE.txt` and `lib/vendor/NOTICE.txt`
- **react-day-picker**: MIT License — see `lib/vendor/DAY-PICKER-LICENSE.txt`
- **date-fns**: MIT License — see `lib/vendor/DATE-FNS-LICENSE.txt`
- **date-fns-tz**: MIT License — see `lib/vendor/DATE-FNS-TZ-LICENSE.txt`
- **Brazilian Portuguese dictionary portions**: Copyright (c) 2026 qqxpee (MIT) — see `lib/vendor/NOTICE.txt`

## 3. agy-fast (MIT License)

The built-in batched MCP accelerator and fast SessionStart workspace snapshot bundles under `plugins/ag-forge/fast/` (`mcp-server.mjs`, `session-start.mjs`) are integrated from [INK-Q/agy-fast](https://github.com/INK-Q/agy-fast) (`v0.3.4`) under the MIT License (full license also preserved in `plugins/ag-forge/fast/LICENSE`):

```text
MIT License

Copyright (c) 2026 agy-fast contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 4. Graph & Workflow Ecosystem Integrations

- **CodeGraph** ([`colbymchenry/codegraph`](https://github.com/colbymchenry/codegraph)) — MIT License (invoked locally via `%AG_TOOLS_ROOT%/codegraph/current/` or global PATH).
- **Graphify** ([`Graphify-Labs/graphify`](https://github.com/Graphify-Labs/graphify)) — Apache-2.0 License (invoked locally via `%AG_TOOLS_ROOT%/uv-tools/graphifyy/`).
