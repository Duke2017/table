# How to run the project (to see the table)

## Prerequisites (install once)

1. **Node.js** (LTS version, 18 or newer) — download from [nodejs.org](https://nodejs.org) and install like a regular program (Next → Next → Finish). npm is installed automatically together with Node.js.
2. **Visual Studio Code** — download from [code.visualstudio.com](https://code.visualstudio.com) and install.
3. An **internet connection** is required on first run (the UI5 framework files are downloaded automatically).

## Steps

1. **Unzip the project archive** into any folder, e.g. `C:\Projects\poc-annotation-table` (or on macOS, into `Documents`).

2. **Open the folder in VS Code**:
   - Launch VS Code.
   - `File → Open Folder…` → select the unzipped project folder.

3. **Open the built-in terminal** in VS Code:
   - Menu `Terminal → New Terminal`.
   - A command line will open at the bottom of the editor, already pointed at the project folder.

4. **Install the project's dependencies** — in the terminal that just opened, type and press Enter:
   ```
   npm install
   ```
   This takes 1–3 minutes (it downloads the required libraries). Wait until the command fully finishes and the prompt appears again.

5. **Start the project**:
   ```
   npm start
   ```
   On the very first run, this also downloads the UI5 framework files themselves — that can take a couple of extra minutes.

6. **Wait for the browser to open automatically**, at an address like `http://localhost:8080/index.html`. If it doesn't open by itself, open that address manually in a browser.

7. **Result** — the page will show a filter bar and the Products table (demo data; which columns are shown and their labels are driven by configuration, not by code).

## How to stop it

Go back to the VS Code terminal and press `Ctrl + C`, then confirm with `Y` and Enter if prompted.

## Troubleshooting

- **`npm` is not recognized as an internal or external command** — Node.js isn't installed, or VS Code/the computer needs to be restarted after installing it.
- **Port 8080 is already in use** — close other running projects/servers, or restart the computer, then run `npm start` again.
- **The page opens blank / shows an error** — check that `npm install` finished without red errors; if needed, run `npm install` again, then `npm start`.