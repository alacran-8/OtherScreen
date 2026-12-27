# OtherScreen

A light, open source dashboard for your second monitor on Windows. Built with Tauri v2, Rust and plain HTML, CSS and JavaScript.

[Türkçe](README.tr.md)

![OtherScreen with sample data: adding a task, starting a focus session, dragging a card and switching themes](docs/demo-en.webp)

[Full size screenshot](docs/screenshot.png)

## Download

[Download OtherScreen for Windows](https://github.com/alacran-8/OtherScreen/releases/latest/download/otherscreen-windows-x64.exe) (about 4 MB, 64-bit)

It is a single file with no installer: run it, then pick the monitor, theme, city and units in Settings. You need Windows 10 or 11 with the WebView2 runtime.

The file is not code signed yet, so Windows SmartScreen may warn about an unknown publisher. If you want to go on, choose **More info**, then **Run anyway**. You can compare the file with `SHA256SUMS.txt` on the [releases page](https://github.com/alacran-8/OtherScreen/releases/latest) first:

```powershell
Get-FileHash .\otherscreen-windows-x64.exe
```

## Features

- **Bring Discord into the panel**: one button fits the real Discord window into a slot inside the panel, launching it if needed. It follows the panel when you move it and goes back to its old place when you are done. Chats and calls stay in Discord itself, and any other window can be docked the same way.
- **Messages card**: Windows notifications from Discord and other apps in one list, with a Discord-only filter. A message shows up here only if its app sends a Windows notification. They stay in memory, and your Discord account and token are never touched.
- **Quick search (Ctrl+K)**: open apps, dock an open window, do maths, add a task (`tomorrow 10:00 dentist`, `task buy milk`), start a focus session (`focus 40`, `break 5`), run panel commands (mute, next track, `theme`) or search Google.
- **Night mode**: during the hours you pick (23:00-07:00 at first), after 5 minutes without a touch, only the clock and the current track stay on, dimmed on black, and the other cards stop. A click, a key or a due task wakes the panel. The moon button dims it right away. Can be turned off in Settings.
- **Game mode**: when an app goes full screen the panel drops its CPU and GPU priority, turns the music glow off, polls half as often and caps itself at 60 fps. If the app covers the panel, the panel stops completely. When you quit you get the session length, average CPU and GPU load and the number of new messages. Can be turned off in Settings.
- **Ctrl+Alt+F7**: hide or show the panel without leaving the game.
- **Claude limits and sessions**: how much of the 5-hour and weekly limit is left, when it resets, whether it runs out early at the current pace, what each running Claude Code session is doing, and which one just finished. The dock tells you when a job longer than a minute ends or when Claude is waiting for you.
- **Volume and microphone**: volume slider plus speaker and mic mute.
- **App volumes**: the sliders button on the media card sets the game, Discord and music volume separately. Apps playing sound come first; the list is read only while it is open.
- **Timed tasks**: type `18:30 meeting` and the task stands out and chimes at that time. Start with a day if you like: `tomorrow 10:00 dentist`, `January 5 rent`, `Friday 15:00 exam`. `in 10 min tea` counts down; `every day 09:00 vitamins` and `every Monday 10:00 class` repeat and move to the next date when ticked. For monthly ones type `every month on the 5th rent`. Click a task to edit it; a deleted task can be undone for 6 seconds. A task without a time is highlighted on its day, silently.
- **Focus timer that fills with water**: pick 15, 25 or 50 minutes and the clock card slowly fills up. A stray tap won't end it: hold the cross to stop. Drag the card and the water sloshes. When time is up it offers a break, and the water drains while you rest. The calendar shades each day by how long you focused.
- **Glass that reacts to music**: card edges glow in the album cover's colour with the sound level. Nothing is recorded, only the level is read, and you can turn it off.
- **App dock**: pin up to 10 apps to the bottom dock and open them with one click.
- **Your own photo** as the wallpaper behind the glass. Text stays readable on bright photos.
- **English and Turkish**: follows the Windows language, can be changed in Settings.
- **Widgets**: Clock & Open-Meteo weather (Celsius or Fahrenheit, rain warning, hourly and daily forecast on click, month calendar behind the date, raindrops or frost on the glass to match the sky), system telemetry (CPU, GPU, memory and disk gauges, sparkline, network speed, the apps using the most), local Claude Code token usage (`~/.claude/projects/**/*.jsonl` with `mtime` caching and 7-day breakdown), Windows SMTC media controls with album art and seeking, local tasks & notes, and an optional Discord server summary.
- **Backup**: save tasks, note, settings, shortcuts and focus history to one file from Settings, and restore them later.
- **Look**: Liquid glass (refraction, light, merging edges) drawn in a single WebGL pass, only while something moves (hovering does not redraw it); six themes. The wallpaper light follows sunrise and sunset in your city. Cards line up in one row on strip displays (such as 1920x480) and in two columns on portrait screens. Hold and drag a card to rearrange the panel, or focus it and press Alt + Left/Right.
- **Performance**: No frontend framework, no bundler, no Node/PowerShell runtime, no `backdrop-filter`, no continuous `requestAnimationFrame` loop; all polling and animations pause automatically while hidden to the system tray.

## Build

You need Windows 10 or 11 with the WebView2 runtime, [Rust](https://rustup.rs/) and the MSVC build tools. `tauri-cli` and Node.js are not needed.

```powershell
cd src-tauri
cargo test
cargo build --release
```

The result is a single file: `src-tauri/target/release/otherscreen.exe`. Run it, then pick the monitor, theme, city and units in Settings.

The interface tests need Node.js 22 or newer: `node --test tests/modules.test.mjs`

## Privacy

There is no telemetry and no tracking. This is everything the app reads, and where it goes:

| Data | Goes to | Notes |
| --- | --- | --- |
| CPU, GPU, memory, disk, network | Stays local | |
| Current track and album cover | Stays local | Read from Windows media controls. |
| Track name, artist and length | `lrclib.net` | Only while the lyrics button is on. It is off at first. |
| Claude Code usage and sessions | Stays local | Read from `~/.claude/projects` and `~/.claude/sessions`. |
| Claude limits | Claude Code itself | Runs `claude -p /usage` on your computer. Your login key is not read. |
| Tasks, notes, settings, wallpaper photo | Stays local | |
| Sound level | Stays local | Only the level and the names of apps using sound are read. Nothing is recorded. |
| Notifications | Stays local | Read with your permission and kept in memory only. |
| Open window titles | Stays local | Used by quick search to pick a window. |
| City name | `geocoding-api.open-meteo.com`, `api.open-meteo.com` | Used to get the weather. |
| Discord server ID | `discord.com` | Only if you enter one. Reads the public `widget.json`. |
| Search text | Your browser | Only when you choose the Google search option. |

The content security policy limits requests from the interface to the Open-Meteo, LRCLIB and Discord addresses above.

## Contributing

Ideas, bug reports and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
