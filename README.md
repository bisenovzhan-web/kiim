# TABYS

A second-hand clothes marketplace for Kazakhstan, in English and Russian. It works in the browser and can be added to a phone's home screen.

People can register, list clothes, accessories and books with up to 5 photos, search and filter, save favourites, follow sellers, chat, offer a price, order with delivery, confirm or report a problem, and rate the seller. Admins handle reported listings and disputed orders.

## Run it

Needs Node.js 22.13 or newer. There is nothing else to install.

```bash
npm run demo
```

Opens a version with sample items at http://localhost:3000. Log in as a sample seller with `dana@demo.tabys` and the password `tabys-demo`. Its data is kept apart, in `data-demo`.

```bash
npm start
```

Runs the real, empty marketplace. Data and photos are kept in `data`: back this folder up.

```bash
npm run admin -- person@example.com
```

Makes a registered person an admin.

```bash
npm test
```

Runs the automated tests.

## Put it online

Use any host that runs Docker or Node.js and has a permanent disk. Run one copy of the app only.

- `DATA_DIR`: folder on the permanent disk (`/data` in the Docker image)
- `PORT`: port to listen on, 3000 by default
- `TRUST_PROXY=1`: set this when the host puts its own HTTPS proxy in front of the app. The proxy must pass on `Host`, `X-Forwarded-For` and `X-Forwarded-Proto`.

## What TABYS earns

`BUYER_PCT` and `SELLER_PCT` in `public/shared.js` set the fee on each sale, 5% from each side. For a 10 000 ₸ item the buyer pays 10 500 ₸ plus delivery, the seller gets 9 500 ₸ and TABYS keeps 1 000 ₸, before the payment company's own fee. Orders keep the fee they were made with. Admins see the total on the Moderation page.

## Seller balance

When a buyer confirms an order, the seller's share goes to their TABYS balance. They withdraw it to a card from My page. This is in test mode too: a withdrawal is only marked as sent.

For real money, a licensed payment partner must hold the funds and make the payouts. Card numbers must be typed on the partner's page, never in this app, which keeps only the last 4 digits.

## Before real customers

- **Payments are in test mode.** Orders are marked as paid without charging anyone. A payment provider that can hold and release money must be connected in `server.js`, where orders are created, confirmed, cancelled and refunded.
- **Delivery is not connected to a courier.** Sellers ship by themselves. Prices are samples in `public/shared.js`.
- Emails are not verified, and there is no "forgot password" yet. Both need an email service.
- Terms of use and a privacy policy are needed, because the app stores names, phones and addresses.
