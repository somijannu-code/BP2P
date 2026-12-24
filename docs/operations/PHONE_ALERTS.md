# Phone alerts (web push)

Borrowers and lenders can switch on a short alert on their phone or computer. It says only "You have a new update on
Bankscart" and opens their notifications page. It never carries a name, an amount or a loan number.

**It is off until you set it up.** Until then the switch in Settings says "Phone alerts are not set up yet".

## Set it up
1. Apply migration 081.
2. Make a key pair on your own computer, with an address the push services can write to if something goes wrong:
   `npx tsx scripts/ops/web-push-keys.ts mailto:alerts@your-domain.com`
3. Put the three printed lines in `.env.local` (`WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, `WEB_PUSH_CONTACT`) and restart.
   The private key is a secret: never commit it or send it to anyone.
4. Sign in as a test customer, open Settings, then Notifications, and switch on **Phone alerts**.

The site must be on https (or localhost). On an iPhone the customer must first add Bankscart to the home screen.

## Good to know
- Once the keys are set, alerts go to the browser makers' push services (Google, Mozilla, Apple, Microsoft). The message is encrypted
  so that they cannot read it, but they can see that one was sent, and when. Name them in the Privacy notice before launch.
- An alert is sent whenever a new in-app notification is written, so it follows the customer's own choices.
- It stops when the customer switches it off, signs out, or is signed out by staff or a password change; when someone else signs in
  on that browser; or when the push service says the browser is gone.
- Changing the keys switches the alerts off everywhere: customers have to switch them on again.
