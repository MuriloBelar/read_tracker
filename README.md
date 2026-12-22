# Study Tracker

A Chrome extension to save articles and pages to read later, track what you actually read, keep notes, and warn you when you reopen something. Data stays in Chrome on this computer.

## Install

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `extension` folder inside this project.
4. Click the puzzle icon in the toolbar and pin **Study Tracker**.

Keep the folder where it is: Chrome loads the extension from there. Removing the extension deletes its data, so export a JSON copy first (Library → Settings and export). If notifications don't appear on macOS, allow them for Google Chrome in System Settings → Notifications.

## Use

| Action | How |
| --- | --- |
| Save this page (or see its status) | Click the icon, or Alt+Shift+A |
| Choose several tabs to save | Click the icon → **Choose tabs to save…** |
| Save this page without opening the popup | Right-click the icon, or Alt+Shift+S |
| Mark this page as read | Right-click the icon, or Alt+Shift+R |
| Open the library | Click the icon → **Open library**, right-click the icon, or Alt+Shift+L |

On a Mac, Alt is the Option key. Change shortcuts at `chrome://extensions/shortcuts`.

- **Popup:** clicking the icon saves only the current page (leaving every tab open), shows its title, read/unread marker and editable topic (suggesting existing topics), and offers **Remove** to undo that save. The save completes even if you immediately close the popup. **Open library** stays visible at the top in light and dark mode. If the page is already saved, it shows its stage, topics and notes without changing anything or offering Remove. Chrome pages, new tabs and extension pages cannot be saved.
- **Choosing tabs:** **Choose tabs to save…** lists this window's saveable, unpinned tabs unchecked, with already-saved tabs marked. Use **Save N** to leave tabs open or **Save N and close tabs** to close only the checked tabs. After save-and-close, the library toast offers **Reopen tabs** to restore those pages without firing revisit notifications.
- **Topics** for multi-tab saves are named after what the checked tab titles have in common, or the date if they share nothing. Click the name in the library to rename it; renaming to an existing topic merges the two. Saving a set of tabs that mostly holds one existing topic adds to that topic. Topic headings show read progress (e.g. "12 of 53 read") and ask for confirmation before opening more than 10 tabs at once.
- **Library:** the current stage, topic, search, site, notes filter, sort, and selected article are preserved in the URL across reloads and when returning from Reading view. Empty filtered results report matches in other stages, bulk move and confirmed **Delete N** act on all articles matching the current view with one Undo, and **Shortcuts (?)** (or pressing `?`) opens the keyboard shortcuts dialog.
- **Pinned tabs** are excluded from the tab picker and never closed by Study Tracker. You can still save a pinned page individually by clicking the icon.
- **Marked read automatically:** an article turns Read once at least 80% of its text has been on screen and you spent at least a third of the usual reading time (230 words a minute) on it. Jumping to the end doesn't count, reference lists and comments are ignored, and progress adds up over several visits. PDFs, arXiv abstracts and pages under 300 words can't be judged that way, so they turn Read after the number of minutes in Settings.
- **Read marker:** every article shows a label in the top right corner (drag it anywhere; it stays there on every site): green "✓ Read on …" or orange "○ Not read yet", with a button to correct it. Saved pages always show it; unsaved pages show it if they look like an article. **×** hides it until you reload. Articles you read without saving are remembered, but aren't added to the library (or to exports).
- **Reading time** counts only while the tab is visible, Chrome is focused, and you used the mouse or keyboard in the last minute. It is checked every 30 seconds, so a page can turn Read up to 30 seconds late. Time spent before saving counts too.
- **Badge:** ✓ read, • saved, – skipped.
- **Reading view** downloads the page again, so it doesn't work for PDFs or for some sites that need JavaScript or block automated requests. arXiv papers use arXiv's HTML version when there is one.

## Develop

```
npm install
npm test            # core logic
npm run test:e2e    # drives installed Google Chrome with a temporary profile
npm run test:read   # the same, for automatic read tracking
```

`common.js` holds the core logic, `content.js` measures what was on screen and shows the read marker, `background.js` is the only writer of the data, and `popup.*`, `library.*` and `reader.*` are the pages. `vendor/Readability.js` is Mozilla's Readability (Apache 2.0).
