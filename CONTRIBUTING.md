# Contributing

Thanks for having a look. Small fixes are welcome without asking first. For anything bigger, please open an issue so we can agree on it before you spend time.

## Where things are

- `src/`: the interface, in plain HTML, CSS and JavaScript. There is no bundler.
- `src-tauri/src/`: the Rust side, which talks to Windows.
- `tests/`: interface tests.

Code comments are in Turkish. English comments and pull requests are fine.

## Before you send a pull request

Run the interface tests with Node.js 22 or newer:

```powershell
node --test tests/modules.test.mjs
```

If you changed Rust code, run `cargo test` inside `src-tauri` too. The README lists what you need for building.

- Text on screen is written in Turkish and needs an English version in `src/modules/i18n.js`. A test checks this. If you don't speak Turkish, write the English and say so in the pull request.
- Please don't add hover effects made with CSS transitions. A single fade makes the whole panel redraw every frame.
- Don't rename the `yanpanel` storage keys. People would lose their tasks and settings.
- If you used AI, that's fine. Just say so, and make sure you tested the change.
