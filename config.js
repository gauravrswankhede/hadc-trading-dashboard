// Dashboard settings. To add a new market (stocks, forex, another strategy),
// publish its trade tab from the Google Sheet (File > Share > Publish to web)
// and add a line to TRADE_TABS with the tab's gid.
window.DASH_CONFIG = {
  title: "HADC paper trading",
  subtitle: "OfficialHADC v1.4 on Heikin Ashi · $1,000 per trade · $1 fees per round trip",

  // Published-to-web id of the Google Sheet (the part after /d/e/)
  publishedId: "2PACX-1vQ-_EidyzFL9LGAKMbmOqg2rSprrixfedVq8DSEKRerV96OR8mwZkeNHTCO-nSpSkgnWBv94ho1esqS",

  scoreboardGid: "777",
  decisionsGid: "374464774",

  // One entry per trades tab. tf = minutes.
  TRADE_TABS: [
    { name: "Trades 5m", gid: "203", tf: 5 },
    { name: "Trades 15m", gid: "204", tf: 15 },
    { name: "Trades 30m", gid: "0", tf: 30 },
    { name: "Trades 45m", gid: "45", tf: 45 },
    { name: "Trades 1h", gid: "60", tf: 60 }
  ],

  // Two strategies run side by side on the same HADC alerts:
  //   "Follow HADC"  = take each call as given
  //   "Reverse HADC" = take the opposite side of each call
  // The head-to-head panel counts trades opened at or after this time (IST, M/D/YYYY H:MM).
  compareFrom: "12/22/2026 23:00:00",

  tradeSize: 1000,
  feePerTrade: 1,
  refreshSeconds: 60,

  // Live prices for open trades (crypto only). Symbols are matched without the exchange prefix.
  livePriceUrl: "https://data-api.binance.vision/api/v3/ticker/price"
};
