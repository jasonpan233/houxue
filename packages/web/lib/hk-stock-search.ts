export function isCanonicalHongKongStockCode(value: string) {
  return /^\d{5}$/.test(value.trim());
}

export function shouldSearchHongKongStocks(query: string) {
  if (!query) {
    return false;
  }

  if (/^\d+$/.test(query)) {
    return true;
  }

  return query.length >= 2;
}
