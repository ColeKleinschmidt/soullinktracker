# Browser file reading test

This is an earlier experiment, kept for reference. The tracker website needs the
player's browser to keep reading `snapshot.json` while they play, usually with the tab out of sight. This
page measures whether it can. It uploads nothing.

## Run it

From the project folder:

```
py -m http.server 8780 --bind 127.0.0.1 --directory browser_test
```

Open <http://127.0.0.1:8780/> in desktop **Chrome or Edge**. Start DeSmuME, load
your save and run `lua/platinum_reader.lua`. The tracker server is not needed.

Click **Choose the runtime folder** and pick the folder holding the
`platinum_reader.lua` you are running, where `snapshot.json` is written.

## What to try

1. **Visible:** leave the page beside the game for 2 minutes.
2. **Hidden:** switch to another tab or minimize the browser, then play normally
   for at least **30 minutes**. A longer session is better. Leave game speed at
   normal, since fast-forwarding causes skipped snapshots.
3. Come back, check the result and click **Copy report**.
4. **Reload:** reload the page and click **Reconnect to the last folder**. Note
   whether the browser asks for permission.
5. **Restart:** close the browser completely, reopen the page and reconnect.

Reloading starts a new measurement, so copy the report first. The last one is
also shown at the bottom of the page after a reload.

Test with your usual browser settings, including Edge's sleeping tabs or
Chrome's Memory Saver, because your players are likely to have them on. If your
computer goes to sleep, restart the test: sleep looks like a long pause.

## Reading the result

It passes after 30 hidden minutes if reading never paused for more than 10
seconds, 95% of new snapshots were noticed within 5 seconds, folder access was
not lost and new snapshots arrived while hidden. These limits are a starting
point, chosen for a tracker that does not need instant updates.

A few "file busy or missing" errors are expected, because the Lua script
replaces the file each time it writes.

This test runs from your own computer. Folder permissions should be checked
again once the site is hosted at its real HTTPS address.
