# Somewhere — a shared 3D world for friends

[![Live app](https://img.shields.io/badge/Open_live_app-2f6f59?style=for-the-badge)](https://somewhere-guest-world.somewhere-free.workers.dev/)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-f38020?style=flat-square&logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![License](https://img.shields.io/badge/license-source_available-blue?style=flat-square)](#license-and-assets)

**Meet friends inside a colorful 3D village.** Order tea at Rawh Cafe, listen to The Willow Trio in Willow Park, chat over live voice, or watch a movie together at Moonlight Cinema.

**Created and owned by [Priyanshu Ranjan](https://github.com/Priyanshu61).**

### [Launch Somewhere →](https://somewhere-guest-world.somewhere-free.workers.dev/)

No account or installation is required. Choose a nickname, create a room, send its private invitation to friends, approve them, and lock the room when everyone arrives.

## What you can do

- Explore the village on foot, mark destinations on the map, and jump with Space or the touch Jump button.
- Create private rooms for up to ten people with expiring invitations and host approval.
- Use encrypted room chat, animated avatars, live voice chat, and shared seating.
- Hear outdoor birds, distinct walking and running sounds for each surface, and landing sounds.
- Press **T** or open **Activities** and choose **Talk** in Rawh Cafe, Olive & Ember, or Willow Park. Ask Ari or Mira for a recommendation, or meet the members of the Willow Trio. The characters have five distinct voices and scripted replies. Players in the same venue can hear food orders and deliveries.
- Adjust volume or switch off **Spoken NPC dialogue** in **Settings → Game audio**. Captions stay visible when voices are muted. No microphone is needed to talk to the characters.
- Order food or drinks at Rawh Cafe and Olive & Ember. When the order arrives, go to your table and press **Q** or tap **Eat** or **Sip**. Friends in the room can see the animation.
- Play three in a row at Juniper Game House. Practice against the house or join the table with a friend from your room.
- In Willow Park, open **Activities → Listen to the band** to hear the original instrumentals. The music keeps playing with Activities closed and stops when you leave the park. Paste a YouTube or YouTube Music song or playlist link into the park menu to use the compact player. The selection is shared with the room. Friends in the park can press Play on their players. Expand or minimize the player without interrupting playback.
- Stream a local movie up to 10 GB to friends in the theater from a compatible host browser.
- Share supported audio or video files up to 50 MB temporarily between room members.
- Watch permitted videos on the in-world cinema screen with synchronized host controls.
- Run the complete project on Cloudflare's free tier without keeping a personal computer online.

If you enjoy the project, star the repository and share the [live app](https://somewhere-guest-world.somewhere-free.workers.dev/) with someone you want to meet there.

## Support Somewhere

Tap the heart box on the Rawh Cafe counter or choose **Support Somewhere** on the guest screen, in My room, in Settings, or on the café menu. Scan the QR, copy the UPI ID, or open a UPI app on your phone. Choose the amount and check the recipient in your payment app. Donations are optional. Somewhere does not collect payment credentials, track transfers, or unlock features for donations.

If you host your own copy, the donation box still points to the original creator. To change it, update the public UPI link in `#supportPay` in `public/index.html` and regenerate `public/assets/somewhere-upi.png` from the same URI. Decode the QR to confirm it matches the link before publishing.

## Explore beyond the village

- Mark **Sea Beach**, **Hell**, or **Heaven** using the map or destination menu. Walk to the gateway and press **E**. Hell and Heaven have separate skies, terrain, and maps. Each destination has a return portal.
- Find the open-top Aster R, Tide GT, Summit E, and Bullet-style motorcycle along the central road. Press **E** to drive or ride, use **WASD** or the arrow keys to steer and accelerate, and press **Space** to brake. While stopped in the same room, a friend can walk up and press **E** for the passenger seat.
- Brake near a gateway and press **E** to take your car or bike through. Your passenger comes with you. Use the return gateway to bring the ride back. Away from gates, **E** lets you get out after stopping. The vehicle returns to its village parking spot when the driver exits.
- Engine sounds respond to throttle and distance. The convertible and motorcycle have different engine notes and exhaust effects. Adjust sound under **Settings → Game audio**.
- Collect the jetpack at **Sunset River**. Hold **Space** to climb, use **WASD** to fly, and hold **Shift** to descend. On touch screens, use **Rise** and **Descend**.

Open **Settings → Character** and drag the preview to turn your character. Switch between **Face** and **Full outfit** to see your changes up close. Choose a model, build, skin tone, hairstyle, and hair color. Under **Wardrobe**, pick a varsity jacket, hoodie, or blazer, then match the color, pants, and shoes. **Classic** keeps the original simplified character. Your choices save to your guest profile and update for friends in the room.

## Media sharing

Inside Moonlight Cinema, the host opens **Activities → Browse video files** and chooses a movie up to 10 GB (10,000,000,000 bytes), such as MP4 with H.264 or WebM. Friends enter the same cinema and choose **Activities → Watch in original quality**. The player starts after buffering a few seconds and keeps loading during playback. Guests get the original picture and audio, and the host controls play, pause, and seeking.

Keep the host tab open in the cinema. The host encrypts the movie in 256 KiB blocks. A Cloudflare WebSocket relay lets viewers at the same point in the film share the host’s upload. It keeps up to 16 MiB of recent encrypted blocks in memory across rooms and saves no movie files to disk. Different playback positions, seeks and cache misses can require additional uploads. If the relay stalls or drops out, the player tries a direct WebRTC connection while keeping the data already buffered. On a direct connection, playback commands also travel straight to the viewer. As with voice chat, direct connections can reveal network addresses to the other participant.

**Watch live** adapts to bandwidth and device load, up to 1080p on supported devices. It uses a direct WebRTC connection per viewer and requires a compatible host browser such as Chrome or Edge. The player can switch to this mode automatically if the original movie takes too long to load or keeps running out of data. Uncheck **Switch to Watch live if needed** in Activities to stay at original quality. Slow uploads, network restrictions, device performance and [Cloudflare usage limits](https://developers.cloudflare.com/durable-objects/platform/pricing/) can still interrupt playback.

To wait for the whole movie, the host can enable **Allow approved room members to buffer a full copy** after choosing a local movie. A guest in the cinema then selects **Buffer full movie** and waits for it to finish. The original file goes directly from the host to the guest's browser storage. The guest keeps the local playback quality and follows the host's play, pause, and seek commands.

The initial transfer needs a direct connection, enough free storage for the movie, and both tabs open. The host sends one full copy at a time and can pause at the start while friends buffer. The guest can cancel a transfer or remove the completed copy from Activities.

**Already have the same movie file?** Transferring a large movie can take a while. If you both have an identical copy of a movie over 50 MiB and up to 10 GB, the host chooses it in **Activities → Browse video files**. The guest then selects **Choose my copy of the movie** and picks their copy. Each browser plays its own file at the original quality without network buffering, and the host's play, pause, and seek controls keep everyone in sync.

Inside Rawh Cafe, open **Activities → Music** to play the café’s ambient track or browse your audio files. Guests can receive files up to 50 MB (50 MiB) in the corresponding venue. Playback pauses when you leave. If the host leaves, they can resume playback after returning. Playback stays at 1×, and each listener controls their own audio volume.

Guests choose a nickname and enter without a password or email. Social sign-in is deferred.

The 3D world, animation, camera, media decoding, and encryption run in each person's browser. A small **Cloudflare Worker + SQLite Durable Object** handles invitations, guest sessions, host approval, and encrypted message delivery. Your laptop does not need to stay on after deployment. This is not a fully serverless peer-to-peer messenger: internet rooms still need shared infrastructure.

## Cost

Use **Workers Free**, the included `workers.dev` address, and the included SQLite-backed Durable Object. No paid plan, paid domain, Railway server, R2 bucket, or database subscription is required by this configuration. Free hosting has usage limits. If limits are exhausted, requests can fail; it is not a promise of unlimited free operation or uninterrupted availability. Keep the account on Free and check the dashboard before upgrading anything.

Cloudflare currently includes 100,000 Durable Object requests/day (incoming WebSocket messages are counted at a discount) and 13,000 GB-seconds/day. Static-asset requests are free. These quotas are shared across your account. Movement is capped at five network updates/second and unchanged states are suppressed to reduce usage. A busy public app can exceed the allowances.

Sources checked 17 November 2026: [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/), [static assets billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/).

## Publish once — then turn your computer off

Only the owner needs a Cloudflare account. Visitors do not.

1. Create a Cloudflare account and keep Workers on the **Free** plan.
2. Extract this package. Install a current Node.js version (22 or newer).
3. Open a terminal inside `somewhere-free` and run `npm ci` (Windows PowerShell: `npm.cmd ci`).
4. Run `npx wrangler login` (`npx.cmd wrangler login` on PowerShell). Sign in through Cloudflare's own browser window. Do not paste account tokens into chat.
5. Run `npm run deploy` (`npm.cmd run deploy` on PowerShell).
6. Wrangler creates the room service and publishes the assets. Open the HTTPS `workers.dev` URL it prints. Share this site URL with friends, then share a **private room invitation** with the people you want to admit.

The Cloudflare account may ask you to choose its `workers.dev` subdomain on first deployment. If the application name is already used in your account, change `name` in `wrangler.jsonc`. No custom domain or manually configured secret is needed.

The current public deployment is https://somewhere-guest-world.somewhere-free.workers.dev/. A GitHub copy does not automatically control that deployment; publish updates with `npm run deploy` after signing in to the intended Cloudflare account.

For local development only, run `npm run dev`. The server listens at `http://localhost:8787` or the address Wrangler prints. Use HTTPS for real visitors; browser encryption only allows insecure HTTP on loopback. Uploading just `public/` to a static host will not run private rooms.

## How private rooms work

1. Choose a nickname. You receive a random guest identity and an HttpOnly browser session cookie.
2. Create a room. Copy its complete private invitation, which includes a random admission secret and a browser-generated encryption key.
3. Friends enter as guests and ask to join. Check each person's **guest code**, not just their nickname, through a trusted conversation before approving them. Names are not verified.
4. Approve up to nine friends (ten people including you). Invitations expire after ten minutes. **Build & lock room** ends new joining immediately, including pending requests. Approved guests can reconnect from the same browser.
5. Use **F** or **Activities** inside a venue to see its menu. At Moonlight Cinema and Rawh Cafe, the host selects shared media and each listener controls their own volume.

There is no short trial or paid time allowance. Browser guest credentials expire after seven days as a security measure. Ending a guest session, clearing cookies, or changing devices loses that identity. A replacement guest needs a new approval while joining is open; old locked rooms do not admit the replacement. Rooms inactive for seven days with nobody connected are cleaned up. Active rooms are not subject to that cleanup timer.

Keys and invitation copies live in `sessionStorage` for the current browser session. Save the full invitation privately if you want to reload/reconnect later with the same guest cookie. Opening it in another browser does not bypass host approval. Ending a guest session clears the app's stored room keys in that tab.

## What “secured” means here

- AES-256-GCM encryption happens in participants' browsers before sending chat, motion, gestures, and media controls. The relay receives ciphertext.
- Random invitation secrets, server-enforced approval/capacity/expiry/locking, origin checks, HttpOnly/SameSite cookies, HTTPS, message limits, and persistent API rate limits are implemented.
- No passwords or email addresses are collected. Third-party fonts were removed from this edition.
- Guest names, appearance profiles, room names/membership, network metadata and IP addresses are not end-to-end encrypted. Cloudflare operates the infrastructure.
- The room encrypts playback commands and small-file transfers. The cinema relay receives encrypted blocks, their indices, movie identifiers and traffic timing. The host distributes a separate movie key over the encrypted room connection. Direct peer connections use WebRTC, and direct links load from their original servers.
- **Not independently audited; no absolute-security promise.** There is no forward secrecy or key rotation, and web clients must trust the JavaScript served by the hosting account. Anyone given the room key could decrypt captured room packets; locking stops new server admissions but does not revoke a disclosed key. Close the room and create a new one if the invitation leaks. Approved participants can record or share content.
- Guest approval protects admission, not real-world identity. There is no recovery service, MFA, moderation service, participant removal/rekey, or anti-cheat system in this release.

Permitted direct videos play on the 3D screen; the bundled film is a ten-second licensed preview. The original ambient soundtrack works in the app. See `public/CREDITS.md`.

## License and assets

The repository is currently published as source available with no general reuse license granted. Third-party and bundled asset credits are listed in `public/CREDITS.md`. Open an issue before redistributing the project or its assets.

## Validation and files

`worker.js` is the Cloudflare backend; `public/` is the browser app; `wrangler.jsonc` configures deployment. Do not upload `node_modules`, `.wrangler`, local test data, or account tokens.

Start the local server on `127.0.0.1:8787`, then run `npm test`. API tests cover guest entry, cross-origin rejection, invalid invitation rejection, pending approval, host-only approval, ten-person capacity, locking, approved reconnection, logout, room closure, and encryption tamper/replay rejection. Browser testing uses three separate guest sessions for chat, avatars, shared cinema playback, chair exits, and mobile framing. See `VALIDATION.md` for deployment limits.

Live voice chat: open Voice chat, Join voice, and allow the microphone. Mute mic and Voice volume are independent of movie audio. Leaving voice or disconnecting stops microphone capture. Audio uses direct encrypted WebRTC connections with STUN; no recording or paid relay is configured. Some mobile/carrier/corporate networks will require TURN, which is not included. Peers can learn each other's network addresses through direct connections.

Media update: Activities now places the file chooser at the top in every venue. The host selects audio/video up to 50 MB; guests choose Receive. Common file extensions are recognized when the device omits its media type. Music controls also includes Choose audio / video. Streaming-provider placeholders have been removed. Expanded cinema chat uses a separate side panel on desktop and a lower panel on phones; closing chat restores the full movie view.

File picker: use Browse audio / video files or drop a file onto the media panel. The native file input remains available as a fallback. Guests receive a visible host-only explanation instead of a silently disabled picker.

Playback speed is fixed at 1x for music and movies. Synchronization no longer speeds up or slows down audio, and no longer adds a delay derived from differences between device clocks.

Video speed: normal speed is also reset explicitly on source selection, metadata load and seeking. The main script URL is versioned so refreshing loads the updated player.
