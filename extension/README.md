# Receipts login extension

Passes a Lidl Plus or Allegro login from Chrome to your own receipts server
through MetaMCP. Passwords are typed only on the shops' own pages.

## Install

1. Open `chrome://extensions`, turn on Developer mode, press **Load unpacked**
   and pick this folder.
2. In the settings, enter the MetaMCP endpoint that serves the receipts tools
   (`https://<host>/metamcp/<endpoint>/mcp`) and a MetaMCP API key.
3. Click the extension's icon and press Connect next to a shop.

## What it does

- **Lidl Plus**: starts the login on the server, opens Lidl's page and reads the
  code from the final redirect to `com.lidlplus.app://callback`. For a login
  started from MetaMCP's Connect form it shows the code with a copy button.
- **Allegro**: sends the `QXLSESSID` and `wdctx` cookies, then sends them again
  when the session changes and every six hours.

The code, the cookies and the API key go only to the address in the settings.
The key is kept in this browser's extension storage.

## Test

```bash
NODE_PATH=$(npm root -g) node extension/test/e2e.mjs
```

Needs Playwright with Chromium; uses local stand-ins, no real accounts.
