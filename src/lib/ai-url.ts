/** True when the address is this computer or a private network, so data stays inside. */
export function isPrivateUrl(url: string) {
  try {
    const h = new URL(url).hostname.replace(/^\[|\]$/g, "");
    return h === "localhost" || h === "::1" || /^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h) || /\.local$/i.test(h) || !h.includes(".");
  } catch {
    return false;
  }
}

