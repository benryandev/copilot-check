// Third-party projects on Builders' Row, added by hand after Ben approves a submission from
// /submit/ (vetting checklist: docs/ECOSYSTEM-PLAN.md in the Strike repo). Each entry:
//   key      short unique id, lower case (also the logo's file name)
//   name     as the project writes it (the shop sign), at most 40 characters
//   summary  one or two sentences in our words, checked against the live product
//   points   up to three short facts (how it uses Strike, who runs it)
//   site     its https home page; github / x optional (x is a handle without @)
//   shape    optional: the building's model (a SHAPES / MODELS name in build.js); defaults to the generic shop
//   logo     optional: true when img/projects/<key>.png exists (square, 256 px, fetched and checked by hand)
// No APR, yield or "recommended" claims, same as every other sheet.
export const PROJECTS = [
  {
    key: "tamtam",
    name: "Strike tam-tam",
    summary: "Send a short message to any Strike trader as a Cardano NFT. Find them by Strike nickname, ADA Handle or wallet address, write up to 256 characters and your wallet mints it straight into theirs.",
    points: [
      "It looks traders up through Strike's public API. The message itself is minted on Cardano, wallet to wallet, with no server holding it.",
      "Messages can be encrypted on-chain. The Strike version costs about the network fee and minimum ADA, around 1.6 ADA a message.",
      "By Mato, the maker of matotam.io. Submitted 31 Oct 2026 and checked against the live app.",
    ],
    site: "https://strike.matotam.io/",
    x: "matotam_ada",
    shape: "shoptamtam",
    logo: true,
  },
  {
    key: "hizz",
    name: "Hizz",
    summary: "A multi-chain crypto terminal for token discovery, market signals, smart-wallet tracking and swaps on Cardano, with a Perps tab that trades Strike perpetuals from the Hizz screen.",
    points: [
      "Connect a Cardano wallet and sign once to authorise Strike trading. The Perps tab is marked Powered by Strike and shows Strike's chart, mark price and funding.",
      "Its signals and token pages cover Cardano first, and the Strike token page links Strike's site and @strikeperps.",
      "Built by the Hizz team, who entered Strike's first hackathon in October 2026. Submitted 3 Nov 2026 and checked against the live app.",
    ],
    site: "https://www.hizz.io/",
    x: "hizz_io",
    shape: "shophizz",
    logo: true,
  },
  {
    key: "crowdtime",
    name: "CrowdTime",
    summary: "A visual explorer for trades on Strike. Each trade drops into a block as a ball sized by its value, with a green border for a long and a red border for a short, and every market shares one view.",
    points: [
      "Pick a window of 5 minutes, 15 minutes, 30 minutes or 1 hour, refreshed every minute. Filter by trade size or by token, and tap a market to open its trading page on Strike.",
      "It reads Strike's public market data API and shows totals for longs and shorts with a table of the latest trades. The explorer works without connecting a wallet, while other parts of the CrowdTime site such as swaps do ask for one.",
      "By CrowdTrendz Ltd. Submitted 14 Nov 2026 and checked against the live app.",
    ],
    site: "https://crowdtime.io/",
    x: "crowdtrendz",
    shape: "shopcrowdtime",
    logo: true,
  },
  {
    key: "snoozehigh",
    name: "Snooze High",
    summary: "A trading school and research lab. Work through the Academy, test strategy ideas on Strike's own price history in the Research Lab, practise with paper trading and read The First Bell, a daily market paper priced from Strike's marks.",
    points: [
      "Backtests run on Strike markets with mark price signals, fees and funding, and show the exact test dates before they start. Approved members can then let its bot trade a reviewed strategy on their own Strike account, with a budget and limits they set.",
      "Sign in with a Cardano, Solana or EVM wallet by signing one message. No transaction or trading key is asked for at sign in. It is in beta, and some rooms are open only to holders of its Eternals NFTs.",
      "Built by a long-time member of Strike's Discord. Submitted 1 Dec 2026 and checked against the live app.",
    ],
    site: "https://www.snoozehigh.com/",
    x: "SnoozeHighRH",
    shape: "shopsnoozehigh",
    logo: true,
  },
];
