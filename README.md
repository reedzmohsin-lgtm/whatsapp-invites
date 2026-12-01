# WhatsApp Event Invites

A static web app (no server, no accounts) for sending personal WhatsApp event invites.

- **index.html**: the organizer page. Create the event, add guests (pick from Contacts on Android Chrome, upload a CSV or vCard file, or type them in), preview the message and send.
- **invite.html**: the guest page linked from each message. It shows the event and has buttons for the .ics calendar file (Apple/Outlook), Google Calendar, the map, and Yes/Maybe/No RSVP. An RSVP opens WhatsApp with a reply to the host already written.

All event data is stored in the invite link itself, so nothing is kept on a server.

## Invite options

- **Message style**: Classic, Formal, Casual, Festive, Wedding or Birthday. Each fills in the greeting, message and closing (all editable), the emojis and a matching card theme.
- **Layout**: *Clean* has one link and the details in a highlighted block. *Detailed* adds separate map and Google Calendar links.
- **Send as**: *Text message* opens the guest's chat directly. *Card + text* makes a designed invitation image (5 themes or your own photo, optionally with the guest's name on it). On a phone it opens the Share menu, where you choose WhatsApp and then the guest. On a computer it downloads the card and opens the chat.
- **Link preview**: WhatsApp shows a "You're Invited" preview card for the invite link (`og-image.jpg`).

## Run locally

```bash
python3 -m http.server 8765 --directory whatsapp-invites
```

Then open http://localhost:8765.

## Put it online (needed for the guest page)

Guests can only open `invite.html` if the app is on a public address. Free options:

- **Netlify Drop**: drag the `whatsapp-invites` folder onto https://app.netlify.com/drop
- **GitHub Pages**: push the folder to a repository and turn on Pages

Enter the public address in **Public site address** on the organizer page.

## Importing contacts

- **Mac Contacts**: select the contacts, then choose File → Export → Export vCard, and upload the `.vcf` file.
- **iPhone**: share the contacts as a vCard, or export them from iCloud.com.
- **Google Contacts**: Export → Google CSV.
- **Any CSV** with a `Name` column and a `Phone`/`Mobile` column. See `sample-contacts.csv`.

Local numbers use the default country calling code (673 Brunei, 60 Malaysia, 65 Singapore). International numbers can start with `+` or `00`. Valid numbers are displayed in international form before sending. Numbering-plan validation does not check whether a number has a WhatsApp account. Import summaries show duplicates and invalid entries; invalid entries remain editable but cannot be sent to.

## Validation and sending status (version 9)

- Correct event validation errors before copying, exporting or sending. An end must follow the start; overnight events need the next day's end date. Leaving the end time blank creates a two-hour calendar entry. Incomplete or invalid guest links show an error instead of broken calendar controls.
- Opening WhatsApp records **Opened**, and completing the Share menu records **Shared**. Neither confirms delivery. After sending to the intended recipient in WhatsApp, select **Mark sent**. **Undo** returns the guest to the queue. Pending manual attachments are shown until confirmation.
- Old automatic Sent flags migrate to Opened, because the previous version did not confirm delivery.
- Phone metadata is bundled locally from libphonenumber-js 1.13.17 (MIT; license in `vendor/`). No external phone lookup is performed.

## Tests

Run `node --test tests/*.test.cjs` for date, payload and phone validation checks.
For simulated DOM checks, install jsdom (`npm install --no-save jsdom`) and run `node tests/dom.cjs`.
For browser checks, install Playwright (`npm install --no-save playwright` and `npx playwright install chromium`), then run `node tests/browser.cjs`. An existing browser can be selected with `CHROMIUM_PATH`. The browser tests mock WhatsApp handoff; check actual sharing on iPhone/Android before release.

## Limits of WhatsApp links

WhatsApp click-to-chat links only carry text, so you tap **Send** for each guest, and the calendar file and map go in as links.
To attach the real `.ics` file, use **Download .ics** and send it in the same chat. Fully automatic sending with file attachments,
a location pin and RSVP buttons needs the WhatsApp Business Cloud API.
