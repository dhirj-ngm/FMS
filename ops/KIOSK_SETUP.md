# The TV in the owner's cabin

How the wall display actually gets driven, what to buy, and what to tell the
client. This is the answer to the open question in `PROJECT_BRIEF.md` §18.

## The thing to get right first

**The TV is not fed by the operator's terminal.** It is a separate client that
talks to the *server*.

When the operator completes a build, their terminal sends that to the server; the
server writes it to the database and pushes a new snapshot to every connected
screen over a WebSocket. The TV redraws because **the data changed**, not because
anything travelled from the operator's desk to the cabin.

This matters because "run a cable from the operator's desk to the TV" describes a
different product. An HDMI-over-Cat6 extender would put a copy of the operator's
screen on the owner's wall — the operator's terminal, with its Start and Complete
buttons, not the dashboard. The original brief was explicit that the TV is *not*
a mirror, and the dashboard was built as its own view for exactly that reason.

So the cable from the floor to the cabin is **network cable**, and it carries
data, not video.

## What to buy

| Item | Approx. cost | Why |
|---|---|---|
| Mini PC (N100-class, 8GB) | ₹8,000–15,000 | Sits behind the TV and drives it |
| Short HDMI cable | ₹300 | Mini PC → TV, about a metre |
| Network switch (5- or 8-port) | ₹800–1,500 | Server, terminal and TV all need a wired port |
| Cat6 run, floor → cabin | per site | The run the client already asked for |

**The mini PC is not optional and the switch is not optional.** If the client
pictured a screen extender, they have budgeted for neither — raise it before
quoting, not after.

### Why not the alternatives

- **Owner's laptop over HDMI.** Works, and it is fine for the demo. Not for daily
  use: the laptop must stay open, awake, plugged in and in the cabin all day. The
  moment the owner takes it to a meeting the wall goes blank. A wall display
  should not depend on someone's personal machine.
- **The smart TV's built-in browser.** Free, and worth trying before spending
  money — but TV browsers get killed by the TV's own memory management, will not
  reliably hold a WebSocket open for hours, and have no way to auto-open a page at
  power-on. Treat it as a fallback, not the plan.
- **Raspberry Pi.** Works and is cheaper, but slower to render and more to set up
  and support. A mini PC is the easier thing to hand over.

## Should the TV be clickable?

**No.** Don't buy a mouse for it.

It is a wall display read from across a room — it should show the whole floor at
a glance and need no interaction at all. When the owner wants detail (which items
a build consumed, the history on one belt), he opens the **same URL on his laptop
or phone**. Both screens are just web pages on the local network, so any device
in the building can open them:

- `http://<server-ip>/` — the terminal view
- `http://<server-ip>/dashboard.html` — the floor dashboard

That split is better than a mouse on a TV: ambient and glanceable on the wall,
interactive in his hand.

## Making the URL friendly

By default the server answers on port 3000, so the address is
`http://192.168.1.50:3000/dashboard.html` — awkward to type on a phone. Set
`API_PORT=80` in `.env` and it becomes `http://192.168.1.50/dashboard.html`.

Give the server a **static IP or a DHCP reservation** on the router. If its
address changes after a power cut, every bookmark in the building breaks.

## Kiosk setup on the mini PC

Once, at install. The goal is that pulling the power and putting it back leaves
the TV showing the dashboard with nobody touching anything.

1. Install a desktop Linux (Ubuntu LTS is fine) and enable **automatic login**
   for a dedicated user — no password prompt at boot.
2. Install Chromium.
3. Auto-start it in kiosk mode. Create
   `~/.config/autostart/fms-dashboard.desktop`:

   ```ini
   [Desktop Entry]
   Type=Application
   Name=FMS Dashboard
   Exec=chromium --kiosk --noerrdialogs --disable-infobars --incognito=false --app=http://192.168.1.50/dashboard.html
   X-GNOME-Autostart-enabled=true
   ```

   Substitute the server's real address.
4. Turn off screen blanking and sleep in the desktop's power settings, and set
   the TV itself to power on to the correct HDMI input.
5. Sign in once as the owner and let Chromium save the password.

### The morning sign-in

Sessions last 12 hours (`SESSION_TTL`), which the client has accepted: the
factory runs an 8–10 hour day, so one sign-in each morning is not a burden.

The practical consequence is that **the kiosk needs a keyboard within reach** —
or, better, the saved password from step 5, which reduces the morning routine to
clicking Sign in.

If that becomes annoying in practice, the fix is a longer session for the board
only (`BOARD_SESSION_TTL`), which the split-session work already makes possible.
Not built, because it is not needed yet.

## Checking it works, on site

1. Power-cycle the mini PC. It must come back to the dashboard on its own, with
   nobody logging into the desktop.
2. Start a build on the operator's terminal and watch the TV. It should update
   within a second — no refresh.
3. Unplug the network cable to the TV for thirty seconds and plug it back in. The
   dashboard should show "Reconnecting…" and then recover on its own with fresh
   data.
4. Unplug the **router's** internet (not the switch). Everything must keep
   working — that is the LAN-first design, and it is worth demonstrating to the
   client in person.
